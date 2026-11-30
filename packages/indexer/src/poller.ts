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

/** Ledgers covered by one getEvents call. Bounded so the RPC scans the whole range per request. */
const SCAN_WINDOW_LEDGERS = 2_000;
/** Events per page; a full page means there may be more in the same window. */
const PAGE_LIMIT = 500;

/** One sync per wallet at a time: the 4s poller and API-triggered syncs share the in-flight run. */
const inFlight = new Map<string, Promise<{ processed: number; latestLedger: number }>>();

export function syncWalletEvents(
  walletAddress: string,
  opts: IndexerSyncOptions
): Promise<{ processed: number; latestLedger: number }> {
  const running = inFlight.get(walletAddress);
  if (running) return running;
  const run = syncWalletEventsOnce(walletAddress, opts).finally(() => inFlight.delete(walletAddress));
  inFlight.set(walletAddress, run);
  return run;
}

/**
 * Fetch every event matching `filters` in [fromLedger, toLedgerExclusive), paging within the
 * range. Ranges are explicit (startLedger/endLedger) so nothing between pages is skipped.
 */
async function fetchEventsInRange(
  server: rpc.Server,
  filters: rpc.Api.EventFilter[],
  fromLedger: number,
  toLedgerExclusive: number
): Promise<rpc.Api.EventResponse[]> {
  const out: rpc.Api.EventResponse[] = [];
  const seen = new Set<string>();
  let start = fromLedger;
  while (start < toLedgerExclusive) {
    const page = await server.getEvents({
      startLedger: start,
      endLedger: toLedgerExclusive,
      limit: PAGE_LIMIT,
      filters,
    });
    for (const ev of page.events) {
      if (!seen.has(ev.id)) {
        seen.add(ev.id);
        out.push(ev);
      }
    }
    if (page.events.length < PAGE_LIMIT) break;
    // Full page: continue from the last returned ledger (duplicates are de-duplicated above)
    const lastLedger = page.events[page.events.length - 1]!.ledger;
    if (lastLedger <= start) {
      throw new Error(`More than ${PAGE_LIMIT} matching events in ledger ${start}; raise PAGE_LIMIT`);
    }
    start = lastLedger;
  }
  return out;
}

async function syncWalletEventsOnce(
  walletAddress: string,
  opts: IndexerSyncOptions
): Promise<{ processed: number; latestLedger: number }> {
  const server = new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.rpcUrl.startsWith("http://"),
  });

  // getHealth reports both ends of the retention window; fall back to getLatestLedger if needed
  const health = await server.getHealth();
  const latestSequence =
    "latestLedger" in health && typeof health.latestLedger === "number"
      ? health.latestLedger
      : (await server.getLatestLedger()).sequence;
  const oldestAvailable =
    "oldestLedger" in health && typeof health.oldestLedger === "number"
      ? health.oldestLedger
      : Math.max(1, latestSequence - 10_000);

  const cursorRes = await opts.db.query<{ last_indexed_ledger: number }>(
    `SELECT last_indexed_ledger FROM tracked_wallets WHERE wallet_address = $1`,
    [walletAddress]
  );

  // A wallet with no cursor yet is back-filled from the oldest ledger the RPC still retains,
  // so history made before the indexer started tracking it is not lost.
  const savedCursor = cursorRes.rows[0]?.last_indexed_ledger ?? 0;
  let nextLedger = savedCursor > 0 ? Math.max(oldestAvailable, savedCursor) : oldestAvailable;

  await opts.db.query(
    `INSERT INTO tracked_wallets (wallet_address, last_indexed_ledger)
     VALUES ($1, $2)
     ON CONFLICT (wallet_address) DO NOTHING`,
    [walletAddress, nextLedger]
  );

  const walletTopicXdr = Address.fromString(walletAddress).toScVal().toXDR("base64");
  const transferSymXdr = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
  const transferFilters: rpc.Api.EventFilter[] = [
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
  ];
  const rejSymXdr = xdr.ScVal.scvSymbol("payment_rejected").toXDR("base64");
  const rejectionFilters: rpc.Api.EventFilter[] = [
    {
      type: "contract",
      contractIds: [walletAddress],
      topics: [[rejSymXdr, "*"]],
    },
  ];

  const txCache = new Map<string, Awaited<ReturnType<typeof server.getTransaction>>>();
  let processed = 0;

  // Scan in bounded windows up to and including the latest ledger, saving progress after each
  // window so a long back-fill resumes where it stopped instead of skipping ahead.
  const endExclusive = latestSequence + 1;
  while (nextLedger < endExclusive) {
    const windowEnd = Math.min(nextLedger + SCAN_WINDOW_LEDGERS, endExclusive);

    // 1. SEP-41 USDC SAC `transfer` events where `from == walletAddress`
    const transferEvents = await fetchEventsInRange(server, transferFilters, nextLedger, windowEnd);

    for (const ev of transferEvents) {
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

    // 2. KryptWardenWallet `payment_rejected` audit events ("Event only" rows)
    const walletEvents = await fetchEventsInRange(server, rejectionFilters, nextLedger, windowEnd);
    for (const ev of walletEvents) {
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
      [walletAddress, windowEnd]
    );
    nextLedger = windowEnd;
  }

  return { processed, latestLedger: latestSequence };
}
