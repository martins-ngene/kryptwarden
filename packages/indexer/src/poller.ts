import {
  Address,
  StrKey,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  KwContractErrorCode,
  decodeKwSignatureFromEnvelopeXdr,
  readAgentSummary,
} from "@kryptwarden/sdk";

import type { QueryExecutor } from "./db.js";

function reasonFromCode(code: number): string {
  switch (code) {
    case KwContractErrorCode.SellerNotAllowed:
      return "Seller not allowed";
    case KwContractErrorCode.BudgetExceeded:
      return "Would exceed daily budget";
    case KwContractErrorCode.AgentNotActive:
      return "Agent paused or revoked";
    case KwContractErrorCode.AgentExpired:
      return "Agent past expiry";
    case KwContractErrorCode.HoldExpired:
      return "Approval timeout expired";
    case KwContractErrorCode.WalletPaused:
      return "Wallet emergency paused";
    default:
      return `Policy rejected (#${code})`;
  }
}

export interface IndexerSyncOptions {
  db: QueryExecutor;
  rpcUrl: string;
  networkPassphrase: string;
  usdcSacAddress: string;
}

export async function syncWalletEvents(
  walletAddress: string,
  opts: IndexerSyncOptions
): Promise<{ processed: number; latestLedger: number }> {
  const server = new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.rpcUrl.startsWith("http://"),
  });

  const health = await server.getHealth();
  const latest = await server.getLatestLedger();
  const oldestAvailable =
    "oldestLedger" in health && typeof health.oldestLedger === "number"
      ? health.oldestLedger
      : Math.max(1, latest.sequence - 10_000);

  const cursorRes = await opts.db.query<{ last_indexed_ledger: number }>(
    `SELECT last_indexed_ledger FROM tracked_wallets WHERE wallet_address = $1`,
    [walletAddress]
  );

  let startLedger =
    cursorRes.rows[0] && cursorRes.rows[0].last_indexed_ledger > 0
      ? Math.max(oldestAvailable, cursorRes.rows[0].last_indexed_ledger)
      : Math.max(oldestAvailable, latest.sequence - 2_500);

  await opts.db.query(
    `INSERT INTO tracked_wallets (wallet_address, last_indexed_ledger)
     VALUES ($1, $2)
     ON CONFLICT (wallet_address) DO NOTHING`,
    [walletAddress, startLedger]
  );

  if (startLedger > latest.sequence) {
    return { processed: 0, latestLedger: latest.sequence };
  }

  let processed = 0;

  // 1. Index SEP-41 USDC SAC `transfer` events where `from == walletAddress`
  const walletTopicXdr = Address.fromString(walletAddress).toScVal().toXDR("base64");
  const transferSymXdr = xdr.ScVal.scvSymbol("transfer").toXDR("base64");

  const transferEvents = await server.getEvents({
    startLedger,
    limit: 200,
    filters: [
      {
        type: "contract",
        contractIds: [opts.usdcSacAddress],
        topics: [[transferSymXdr, walletTopicXdr, "*", "*"]],
      },
      {
        type: "contract",
        contractIds: [opts.usdcSacAddress],
        topics: [[transferSymXdr, walletTopicXdr, "*"]],
      },
    ],
  });

  const txCache = new Map<string, Awaited<ReturnType<typeof server.getTransaction>>>();

  for (const ev of transferEvents.events) {
    try {
      const topics = ev.topic;
      if (topics.length < 3) continue;
      const toAddress = String(scValToNative(topics[2]!));
      const rawVal = scValToNative(ev.value);
      const amountStroops =
        typeof rawVal === "bigint" || typeof rawVal === "number"
          ? BigInt(rawVal)
          : BigInt(rawVal?.amount ?? 0);
      if (amountStroops <= 0n) continue;

      let txInfo = txCache.get(ev.txHash);
      if (!txInfo) {
        txInfo = await server.getTransaction(ev.txHash);
        txCache.set(ev.txHash, txInfo);
      }

      let agentPublicKey = "OWNER_WITHDRAW";
      let decision = "Settled";
      let reason = "Owner withdrawal";
      let holdId: number | null = null;
      let policyVersion = 1;

      if (txInfo.status === "SUCCESS" && txInfo.envelopeXdr) {
        const envelopeB64 = txInfo.envelopeXdr.toXDR("base64");
        const decodedSig = decodeKwSignatureFromEnvelopeXdr(
          envelopeB64,
          walletAddress,
          opts.networkPassphrase
        );
        if (decodedSig) {
          agentPublicKey = decodedSig.agentPublicKey;
          holdId = decodedSig.holdId;
          reason = holdId !== null ? "Owner approved" : "Auto-approved";
          try {
            const summary = await readAgentSummary(
              opts.rpcUrl,
              opts.networkPassphrase,
              walletAddress,
              agentPublicKey
            );
            policyVersion = summary.policyVersion;
          } catch {
            policyVersion = 1;
          }
        } else {
          // Owner withdrawal via `withdraw()` — exclude from agent spend ledger
          continue;
        }
      } else {
        continue;
      }

      const ledgerTs =
        ev.ledgerClosedAt ? Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000) : Math.floor(Date.now() / 1000);
      const rowId = `${ev.txHash}:${ev.id}`;

      await opts.db.query(
        `INSERT INTO spend_ledger (
          id, wallet_address, agent_public_key, seller_address, payment_method,
          amount_stroops, decision, reason, hold_id, policy_version,
          tx_hash, event_id, ledger_seq, ledger_timestamp
        ) VALUES ($1,$2,$3,$4,'x402',$5,$6,$7,$8,$9,$10,$11,$12,$13)
        ON CONFLICT (id) DO NOTHING`,
        [
          rowId,
          walletAddress,
          agentPublicKey,
          toAddress,
          amountStroops.toString(),
          decision,
          reason,
          holdId,
          policyVersion,
          ev.txHash,
          ev.id,
          ev.ledger,
          ledgerTs,
        ]
      );
      processed++;
    } catch {
      // Skip malformed event safely
    }
  }

  // 2. Index KryptWardenWallet `payment_rejected` audit events ("Event only" rows)
  const rejSymXdr = xdr.ScVal.scvSymbol("payment_rejected").toXDR("base64");
  const walletEvents = await server.getEvents({
    startLedger,
    limit: 200,
    filters: [
      {
        type: "contract",
        contractIds: [walletAddress],
        topics: [[rejSymXdr, "*"]],
      },
    ],
  });

  for (const ev of walletEvents.events) {
    try {
      const topics = ev.topic;
      if (topics.length < 2) continue;
      const agentKeyBytes = Buffer.from(scValToNative(topics[1]!) as Uint8Array);
      const agentPublicKey = StrKey.encodeEd25519PublicKey(agentKeyBytes);
      const data = scValToNative(ev.value) as Record<string, any>;
      const sellerAddress = String(data.seller);
      const amountStroops = BigInt(data.amount).toString();
      const reasonCode = Number(data.reason_code);
      const policyVersion = Number(data.policy_version ?? 1);
      const ledgerTs =
        ev.ledgerClosedAt ? Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000) : Math.floor(Date.now() / 1000);
      const rowId = `${ev.txHash}:${ev.id}`;

      await opts.db.query(
        `INSERT INTO spend_ledger (
          id, wallet_address, agent_public_key, seller_address, payment_method,
          amount_stroops, decision, reason, hold_id, policy_version,
          tx_hash, event_id, ledger_seq, ledger_timestamp
        ) VALUES ($1,$2,$3,$4,'x402',$5,'Rejected',$6,NULL,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO NOTHING`,
        [
          rowId,
          walletAddress,
          agentPublicKey,
          sellerAddress,
          amountStroops,
          reasonFromCode(reasonCode),
          policyVersion,
          ev.txHash,
          ev.id,
          ev.ledger,
          ledgerTs,
        ]
      );
      processed++;
    } catch {
      // Skip malformed event safely
    }
  }

  await opts.db.query(
    `UPDATE tracked_wallets SET last_indexed_ledger = $2 WHERE wallet_address = $1`,
    [walletAddress, latest.sequence]
  );

  return { processed, latestLedger: latest.sequence };
}
