import {
  formatStroopsToUsdc,
  readAgentKeys,
  readAgentSummary,
  readHold,
  readUnreservedBalance,
  readWalletOwner,
  readWalletPaused,
  readWalletUsdcBalance,
  type OnChainHoldRecord,
} from "@kryptwarden/sdk";

import type { QueryExecutor } from "./db.js";

export interface AgentReconciliationItem {
  agentPublicKey: string;
  onChainSpentTodayStroops: string;
  onChainSpentTodayUsdc: string;
  indexedSpentTodayStroops: string;
  indexedSpentTodayUsdc: string;
  matched: boolean;
  deltaStroops: string;
}

export interface WalletReconciliationReport {
  walletAddress: string;
  matched: boolean;
  checkedAt: string;
  walletBalanceUsdc: string;
  unreservedBalanceUsdc: string;
  paused: boolean;
  ownerAddress: string | null;
  agents: AgentReconciliationItem[];
}

export async function reconcileWalletState(
  walletAddress: string,
  opts: {
    db: QueryExecutor;
    rpcUrl: string;
    networkPassphrase: string;
    usdcSacAddress: string;
  }
): Promise<WalletReconciliationReport> {
  const [ownerAddress, paused, walletBalance, unreservedBalance, agentKeys] = await Promise.all([
    readWalletOwner(opts.rpcUrl, opts.networkPassphrase, walletAddress),
    readWalletPaused(opts.rpcUrl, opts.networkPassphrase, walletAddress),
    readWalletUsdcBalance(opts.rpcUrl, opts.networkPassphrase, opts.usdcSacAddress, walletAddress),
    readUnreservedBalance(opts.rpcUrl, opts.networkPassphrase, walletAddress),
    readAgentKeys(opts.rpcUrl, opts.networkPassphrase, walletAddress),
  ]);

  const nowSec = Math.floor(Date.now() / 1000);
  const utcDayStart = Math.floor(nowSec / 86_400) * 86_400;

  const ledgerAgg = await opts.db.query<{ agent_public_key: string; total_stroops: string }>(
    `SELECT agent_public_key, COALESCE(SUM(CAST(amount_stroops AS NUMERIC)), 0)::TEXT AS total_stroops
     FROM spend_ledger
     WHERE wallet_address = $1
       AND decision = 'Settled'
       AND ledger_timestamp >= $2
     GROUP BY agent_public_key`,
    [walletAddress, utcDayStart]
  );

  const indexedByAgent = new Map<string, bigint>();
  for (const row of ledgerAgg.rows) {
    indexedByAgent.set(row.agent_public_key, BigInt(row.total_stroops.split(".")[0] || "0"));
  }

  const agents: AgentReconciliationItem[] = [];
  let allMatched = true;

  for (const agentKey of agentKeys) {
    const summary = await readAgentSummary(
      opts.rpcUrl,
      opts.networkPassphrase,
      walletAddress,
      agentKey
    );
    const indexed = indexedByAgent.get(agentKey) ?? 0n;
    const onChain = summary.spentTodayStroops;
    const matched = onChain === indexed;
    if (!matched) allMatched = false;

    agents.push({
      agentPublicKey: agentKey,
      onChainSpentTodayStroops: onChain.toString(),
      onChainSpentTodayUsdc: formatStroopsToUsdc(onChain),
      indexedSpentTodayStroops: indexed.toString(),
      indexedSpentTodayUsdc: formatStroopsToUsdc(indexed),
      matched,
      deltaStroops: (onChain - indexed).toString(),
    });
  }

  return {
    walletAddress,
    matched: allMatched,
    checkedAt: new Date().toISOString(),
    walletBalanceUsdc: formatStroopsToUsdc(walletBalance),
    unreservedBalanceUsdc: formatStroopsToUsdc(unreservedBalance),
    paused,
    ownerAddress,
    agents,
  };
}

export async function listLiveHoldsForWallet(
  walletAddress: string,
  rpcUrl: string,
  networkPassphrase: string
): Promise<OnChainHoldRecord[]> {
  const holds: OnChainHoldRecord[] = [];
  // Scan sequential hold IDs 1..N until HoldNotFound
  for (let id = 1; id <= 100; id++) {
    try {
      const hold = await readHold(rpcUrl, networkPassphrase, walletAddress, id);
      holds.push(hold);
    } catch {
      break;
    }
  }
  return holds.sort((a, b) => b.id - a.id);
}
