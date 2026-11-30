import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import cors from "cors";
import express from "express";
import { z } from "zod";
import { Networks, StrKey } from "@stellar/stellar-sdk";
import { formatStroopsToUsdc, readAgentKeys, readAgentSummary } from "@kryptwarden/sdk";

import { createDatabase, type QueryExecutor } from "./db.js";
import { syncWalletEvents } from "./poller.js";
import { listLiveHoldsForWallet, reconcileWalletState } from "./reconcile.js";

/** Readable one-line error: Stellar RPC rejects with plain `{ code, message }` objects, not Errors. */
function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; message?: unknown };
    if (e.message !== undefined) return e.code !== undefined ? `RPC ${String(e.code)}: ${String(e.message)}` : String(e.message);
    try {
      return JSON.stringify(err).slice(0, 500);
    } catch {
      /* fall through */
    }
  }
  return String(err);
}

/**
 * CORS: in production set ALLOWED_ORIGINS (comma-separated) so only the dashboard's origins
 * can call this API from a browser. Unset = allow all, for local development.
 * Server-to-server callers (agents, the facilitator client) send no Origin and are unaffected.
 */
function corsOptions(): cors.CorsOptions | undefined {
  const origins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return origins.length ? { origin: origins } : undefined;
}


const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const PORT = Number(process.env.INDEXER_PORT || 4022);
const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const PASSPHRASE = process.env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET;
const USDC_SAC_ID =
  process.env.USDC_SAC_CONTRACT_ID ||
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

export interface IndexerAppBundle {
  app: express.Express;
  db: QueryExecutor;
  syncNow: (walletAddress: string) => Promise<void>;
  stopPolling: () => void;
}

export async function createIndexerBundle(opts: {
  databaseUrl?: string;
  pgliteDir?: string;
  enableBackgroundPoll?: boolean;
} = {}): Promise<IndexerAppBundle> {
  const db = await createDatabase({
    databaseUrl: opts.databaseUrl,
    pgliteDir: opts.pgliteDir ?? path.resolve(__dirname, "../../../.pglite/indexer"),
  });

  // Seed default seller display names & demo agent metadata if configured
  const defaultSellers: Array<[string | undefined, string]> = [
    [process.env.SELLER_SEARCH_PUBLIC_KEY, "search.demo"],
    [process.env.SELLER_LLM_PUBLIC_KEY, "llm.demo"],
    [process.env.SELLER_DATA_PUBLIC_KEY, "data.demo"],
    [process.env.SELLER_UNLISTED_SCRAPE_PUBLIC_KEY, "scrape.xyz"],
  ];
  for (const [addr, alias] of defaultSellers) {
    if (addr && StrKey.isValidEd25519PublicKey(addr)) {
      await db.query(
        `INSERT INTO seller_aliases (seller_address, display_name)
         VALUES ($1, $2)
         ON CONFLICT (seller_address) DO UPDATE SET display_name = EXCLUDED.display_name`,
        [addr, alias]
      );
    }
  }

  const demoWallet = process.env.KRYPTWARDEN_DEMO_WALLET_ID;
  const demoAgent = process.env.KW_AGENT_PUBLIC_KEY;
  if (demoWallet && StrKey.isValidContract(demoWallet)) {
    await db.query(
      `INSERT INTO tracked_wallets (wallet_address, last_indexed_ledger)
       VALUES ($1, 0)
       ON CONFLICT (wallet_address) DO NOTHING`,
      [demoWallet]
    );
    if (demoAgent && StrKey.isValidEd25519PublicKey(demoAgent)) {
      await db.query(
        `INSERT INTO agent_metadata (wallet_address, agent_public_key, name, purpose)
         VALUES ($1, $2, 'Research Agent', 'Web intelligence search, LLM synthesis, and market dataset acquisition')
         ON CONFLICT (wallet_address, agent_public_key) DO NOTHING`,
        [demoWallet, demoAgent]
      );
    }
  }

  async function syncNow(walletAddress: string) {
    await syncWalletEvents(walletAddress, {
      db,
      rpcUrl: RPC_URL,
      networkPassphrase: PASSPHRASE,
      usdcSacAddress: USDC_SAC_ID,
    });
  }

  let pollTimer: NodeJS.Timeout | null = null;
  if (opts.enableBackgroundPoll !== false) {
    let ticking = false;
    const tick = async () => {
      // A first back-fill can take longer than one interval; never run two passes at once
      if (ticking) return;
      ticking = true;
      try {
        const res = await db.query<{ wallet_address: string }>(
          `SELECT wallet_address FROM tracked_wallets`
        );
        for (const row of res.rows) {
          try {
            await syncNow(row.wallet_address);
          } catch (err) {
            // Keep polling the other wallets; this one is retried on the next tick
            console.warn(
              `[indexer] sync failed for ${row.wallet_address}: ${describeError(err)}`
            );
          }
        }
      } catch (err) {
        console.warn(`[indexer] poll failed: ${describeError(err)}`);
      } finally {
        ticking = false;
      }
    };
    void tick();
    pollTimer = setInterval(() => void tick(), 4_000);
  }

  const app = express();
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: "64kb" }));

  async function getSellerMap(): Promise<Map<string, string>> {
    const rows = await db.query<{ seller_address: string; display_name: string }>(
      `SELECT seller_address, display_name FROM seller_aliases`
    );
    return new Map(rows.rows.map((r) => [r.seller_address, r.display_name]));
  }

  async function getAgentMetaMap(
    walletAddress: string
  ): Promise<Map<string, { name: string; purpose: string }>> {
    const rows = await db.query<{ agent_public_key: string; name: string; purpose: string }>(
      `SELECT agent_public_key, name, purpose FROM agent_metadata WHERE wallet_address = $1`,
      [walletAddress]
    );
    return new Map(
      rows.rows.map((r) => [r.agent_public_key, { name: r.name, purpose: r.purpose }])
    );
  }

  app.get("/health", (_req, res) => {
    res.json({
      service: "kryptwarden-indexer-and-spend-api",
      status: "healthy",
      rpcUrl: RPC_URL,
      usdcSacAddress: USDC_SAC_ID,
    });
  });

  app.post("/wallets/track", async (req, res) => {
    const walletAddress = String(req.body?.walletAddress || "").trim();
    if (!StrKey.isValidContract(walletAddress)) {
      res.status(400).json({ error: "Invalid Soroban wallet C... address" });
      return;
    }
    await syncNow(walletAddress);
    res.status(201).json({ tracked: true, walletAddress });
  });

  app.put("/wallets/:walletAddress/agents/:agentPublicKey/metadata", async (req, res) => {
    const { walletAddress, agentPublicKey } = req.params;
    const schema = z.object({
      name: z.string().min(1).max(80),
      purpose: z.string().max(240).default(""),
      sellerAliases: z.record(z.string(), z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    await db.query(
      `INSERT INTO agent_metadata (wallet_address, agent_public_key, name, purpose, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (wallet_address, agent_public_key)
       DO UPDATE SET name = EXCLUDED.name, purpose = EXCLUDED.purpose, updated_at = NOW()`,
      [walletAddress, agentPublicKey, parsed.data.name, parsed.data.purpose]
    );

    if (parsed.data.sellerAliases) {
      for (const [sellerAddr, alias] of Object.entries(parsed.data.sellerAliases)) {
        if (StrKey.isValidEd25519PublicKey(sellerAddr) && alias.trim()) {
          await db.query(
            `INSERT INTO seller_aliases (seller_address, display_name, updated_at)
             VALUES ($1, $2, NOW())
             ON CONFLICT (seller_address) DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = NOW()`,
            [sellerAddr, alias.trim()]
          );
        }
      }
    }

    res.json({ updated: true });
  });

  app.get("/wallets/:walletAddress/overview", async (req, res) => {
    const { walletAddress } = req.params;
    if (!StrKey.isValidContract(walletAddress)) {
      res.status(400).json({ error: "Invalid wallet address" });
      return;
    }

    try {
      await syncNow(walletAddress);
      const [reconciliation, holds, sellerMap, metaMap, agentKeys] = await Promise.all([
        reconcileWalletState(walletAddress, {
          db,
          rpcUrl: RPC_URL,
          networkPassphrase: PASSPHRASE,
          usdcSacAddress: USDC_SAC_ID,
        }),
        listLiveHoldsForWallet(walletAddress, RPC_URL, PASSPHRASE),
        getSellerMap(),
        getAgentMetaMap(walletAddress),
        readAgentKeys(RPC_URL, PASSPHRASE, walletAddress),
      ]);

      const agents = await Promise.all(
        agentKeys.map(async (key) => {
          const s = await readAgentSummary(RPC_URL, PASSPHRASE, walletAddress, key);
          const meta = metaMap.get(key);
          return {
            agentPublicKey: s.agentPublicKey,
            agentKeyHex: s.agentKeyHex,
            name: meta?.name || `Agent ${s.agentPublicKey.slice(0, 6)}...`,
            purpose: meta?.purpose || "Autonomous x402 API buyer",
            status: s.isExpired && s.status === "Active" ? "Expired" : s.status,
            rawStatus: s.status,
            isExpired: s.isExpired,
            policyVersion: s.policyVersion,
            dailyBudgetUsdc: formatStroopsToUsdc(s.policy.dailyBudgetStroops),
            dailyBudgetStroops: s.policy.dailyBudgetStroops.toString(),
            autoApproveLimitUsdc: formatStroopsToUsdc(s.policy.autoApproveLimitStroops),
            autoApproveLimitStroops: s.policy.autoApproveLimitStroops.toString(),
            spentTodayUsdc: formatStroopsToUsdc(s.spentTodayStroops),
            spentTodayStroops: s.spentTodayStroops.toString(),
            reservedHoldsUsdc: formatStroopsToUsdc(s.reservedHoldsStroops),
            reservedHoldsStroops: s.reservedHoldsStroops.toString(),
            remainingBudgetUsdc: formatStroopsToUsdc(s.remainingBudgetStroops),
            remainingBudgetStroops: s.remainingBudgetStroops.toString(),
            expiresAt: s.policy.expiresAt,
            approvalTimeoutSecs: s.policy.approvalTimeoutSecs,
            allowedSellers: s.policy.allowedSellers.map((addr) => ({
              address: addr,
              displayName: sellerMap.get(addr) || `${addr.slice(0, 6)}...${addr.slice(-4)}`,
            })),
          };
        })
      );

      const enrichedHolds = holds.map((h) => {
        const meta = metaMap.get(h.agentPublicKey);
        return {
          id: h.id,
          agentPublicKey: h.agentPublicKey,
          agentName: meta?.name || `Agent ${h.agentPublicKey.slice(0, 6)}...`,
          sellerAddress: h.seller,
          sellerDisplayName:
            sellerMap.get(h.seller) || `${h.seller.slice(0, 6)}...${h.seller.slice(-4)}`,
          amountStroops: h.amountStroops.toString(),
          amountUsdc: formatStroopsToUsdc(h.amountStroops),
          status: h.status,
          createdAt: h.createdAt,
          expiresAt: h.expiresAt,
          secondsLeft: Math.max(0, h.expiresAt - Math.floor(Date.now() / 1000)),
          policyVersion: h.policyVersion,
        };
      });

      const recentRows = await db.query<{
        id: string;
        agent_public_key: string;
        seller_address: string;
        payment_method: string;
        amount_stroops: string;
        decision: string;
        reason: string;
        hold_id: number | null;
        policy_version: number;
        tx_hash: string;
        event_id: string;
        ledger_seq: number;
        ledger_timestamp: string | number;
      }>(
        `SELECT * FROM spend_ledger
         WHERE wallet_address = $1
         ORDER BY ledger_timestamp DESC, id DESC
         LIMIT 50`,
        [walletAddress]
      );

      const ledger = recentRows.rows.map((r) => ({
        id: r.id,
        agentPublicKey: r.agent_public_key,
        agentName:
          metaMap.get(r.agent_public_key)?.name || `Agent ${r.agent_public_key.slice(0, 6)}...`,
        sellerAddress: r.seller_address,
        sellerDisplayName:
          sellerMap.get(r.seller_address) ||
          `${r.seller_address.slice(0, 6)}...${r.seller_address.slice(-4)}`,
        paymentMethod: r.payment_method,
        amountStroops: r.amount_stroops,
        amountUsdc: formatStroopsToUsdc(r.amount_stroops),
        decision: r.decision,
        reason: r.reason,
        holdId: r.hold_id,
        policyVersion: r.policy_version,
        txHash: r.tx_hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${r.tx_hash}`,
        eventId: r.event_id,
        ledgerSeq: r.ledger_seq,
        timestamp: Number(r.ledger_timestamp),
      }));

      res.json({
        walletAddress,
        ownerAddress: reconciliation.ownerAddress,
        paused: reconciliation.paused,
        walletBalanceUsdc: reconciliation.walletBalanceUsdc,
        unreservedBalanceUsdc: reconciliation.unreservedBalanceUsdc,
        pendingApprovalsCount: enrichedHolds.filter((h) => h.status === "Pending").length,
        reconciliation,
        agents,
        holds: enrichedHolds,
        recentPayments: ledger,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/wallets/:walletAddress/ledger", async (req, res) => {
    const { walletAddress } = req.params;
    const { agent, seller, status } = req.query;
    await syncNow(walletAddress);
    const [sellerMap, metaMap] = await Promise.all([
      getSellerMap(),
      getAgentMetaMap(walletAddress),
    ]);

    const conditions: string[] = ["wallet_address = $1"];
    const params: unknown[] = [walletAddress];

    if (typeof agent === "string" && agent.trim()) {
      params.push(agent.trim());
      conditions.push(`agent_public_key = $${params.length}`);
    }
    if (typeof seller === "string" && seller.trim()) {
      params.push(seller.trim());
      conditions.push(`seller_address = $${params.length}`);
    }
    if (typeof status === "string" && status.trim() && status !== "all") {
      params.push(status.trim());
      conditions.push(`decision = $${params.length}`);
    }

    const rows = await db.query<any>(
      `SELECT * FROM spend_ledger
       WHERE ${conditions.join(" AND ")}
       ORDER BY ledger_timestamp DESC, id DESC
       LIMIT 200`,
      params
    );

    res.json({
      items: rows.rows.map((r) => ({
        id: r.id,
        agentPublicKey: r.agent_public_key,
        agentName:
          metaMap.get(r.agent_public_key)?.name || `Agent ${r.agent_public_key.slice(0, 6)}...`,
        sellerAddress: r.seller_address,
        sellerDisplayName:
          sellerMap.get(r.seller_address) ||
          `${r.seller_address.slice(0, 6)}...${r.seller_address.slice(-4)}`,
        paymentMethod: r.payment_method,
        amountStroops: r.amount_stroops,
        amountUsdc: formatStroopsToUsdc(r.amount_stroops),
        decision: r.decision,
        reason: r.reason,
        holdId: r.hold_id,
        policyVersion: r.policy_version,
        txHash: r.tx_hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${r.tx_hash}`,
        eventId: r.event_id,
        ledgerSeq: r.ledger_seq,
        timestamp: Number(r.ledger_timestamp),
      })),
    });
  });

  app.get("/wallets/:walletAddress/holds", async (req, res) => {
    const { walletAddress } = req.params;
    const [holds, sellerMap, metaMap] = await Promise.all([
      listLiveHoldsForWallet(walletAddress, RPC_URL, PASSPHRASE),
      getSellerMap(),
      getAgentMetaMap(walletAddress),
    ]);
    res.json({
      holds: holds.map((h) => ({
        id: h.id,
        agentPublicKey: h.agentPublicKey,
        agentName: metaMap.get(h.agentPublicKey)?.name || `Agent ${h.agentPublicKey.slice(0, 6)}...`,
        sellerAddress: h.seller,
        sellerDisplayName:
          sellerMap.get(h.seller) || `${h.seller.slice(0, 6)}...${h.seller.slice(-4)}`,
        amountStroops: h.amountStroops.toString(),
        amountUsdc: formatStroopsToUsdc(h.amountStroops),
        status: h.status,
        createdAt: h.createdAt,
        expiresAt: h.expiresAt,
        secondsLeft: Math.max(0, h.expiresAt - Math.floor(Date.now() / 1000)),
        policyVersion: h.policyVersion,
      })),
    });
  });

  app.get("/wallets/:walletAddress/reconcile", async (req, res) => {
    const { walletAddress } = req.params;
    await syncNow(walletAddress);
    const report = await reconcileWalletState(walletAddress, {
      db,
      rpcUrl: RPC_URL,
      networkPassphrase: PASSPHRASE,
      usdcSacAddress: USDC_SAC_ID,
    });
    res.json(report);
  });

  return {
    app,
    db,
    syncNow,
    stopPolling: () => {
      if (pollTimer) clearInterval(pollTimer);
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createIndexerBundle().then(({ app }) => {
    app.listen(PORT, () => {
      console.log(`[indexer] Spend API & Event Reconciler listening on http://localhost:${PORT}`);
    });
  });
}
