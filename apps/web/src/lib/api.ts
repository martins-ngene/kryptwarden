export const INDEXER_API_URL =
  process.env.NEXT_PUBLIC_INDEXER_API_URL || "http://localhost:4022";

export interface DashboardAgent {
  agentPublicKey: string;
  agentKeyHex: string;
  name: string;
  purpose: string;
  status: "Active" | "Paused" | "Revoked" | "Expired";
  rawStatus: string;
  isExpired: boolean;
  policyVersion: number;
  dailyBudgetUsdc: string;
  dailyBudgetStroops: string;
  autoApproveLimitUsdc: string;
  autoApproveLimitStroops: string;
  spentTodayUsdc: string;
  spentTodayStroops: string;
  reservedHoldsUsdc: string;
  reservedHoldsStroops: string;
  remainingBudgetUsdc: string;
  remainingBudgetStroops: string;
  expiresAt: number;
  approvalTimeoutSecs: number;
  allowedSellers: Array<{ address: string; displayName: string }>;
}

export interface DashboardHold {
  id: number;
  agentPublicKey: string;
  agentName: string;
  sellerAddress: string;
  sellerDisplayName: string;
  amountStroops: string;
  amountUsdc: string;
  status: "Pending" | "Approved" | "Denied" | "Consumed" | "Expired" | "Cancelled";
  createdAt: number;
  expiresAt: number;
  secondsLeft: number;
  policyVersion: number;
}

export interface DashboardLedgerRow {
  id: string;
  agentPublicKey: string;
  agentName: string;
  sellerAddress: string;
  sellerDisplayName: string;
  paymentMethod: string;
  amountStroops: string;
  amountUsdc: string;
  decision: "Settled" | "Rejected";
  reason: string;
  holdId: number | null;
  policyVersion: number;
  txHash: string;
  explorerUrl: string;
  eventId: string;
  ledgerSeq: number;
  timestamp: number;
}

export interface WalletOverviewResponse {
  walletAddress: string;
  ownerAddress: string | null;
  paused: boolean;
  walletBalanceUsdc: string;
  unreservedBalanceUsdc: string;
  pendingApprovalsCount: number;
  reconciliation: {
    matched: boolean;
    checkedAt: string;
    agents: Array<{
      agentPublicKey: string;
      onChainSpentTodayUsdc: string;
      indexedSpentTodayUsdc: string;
      matched: boolean;
      deltaStroops: string;
    }>;
  };
  agents: DashboardAgent[];
  holds: DashboardHold[];
  recentPayments: DashboardLedgerRow[];
}

export async function fetchWalletOverview(walletAddress: string): Promise<WalletOverviewResponse> {
  const res = await fetch(`${INDEXER_API_URL}/wallets/${walletAddress}/overview`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to fetch wallet overview (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function trackWalletInIndexer(walletAddress: string): Promise<void> {
  await fetch(`${INDEXER_API_URL}/wallets/track`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletAddress }),
  }).catch(() => {});
}

export async function saveAgentMetadata(opts: {
  walletAddress: string;
  agentPublicKey: string;
  name: string;
  purpose: string;
  sellerAliases?: Record<string, string>;
}): Promise<void> {
  await fetch(
    `${INDEXER_API_URL}/wallets/${opts.walletAddress}/agents/${opts.agentPublicKey}/metadata`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: opts.name,
        purpose: opts.purpose,
        sellerAliases: opts.sellerAliases,
      }),
    }
  ).catch(() => {});
}

export async function fetchWalletLedger(
  walletAddress: string,
  filters: { agent?: string; seller?: string; status?: "Settled" | "Rejected" | "all" } = {}
): Promise<DashboardLedgerRow[]> {
  const qs = new URLSearchParams();
  if (filters.agent) qs.set("agent", filters.agent);
  if (filters.seller) qs.set("seller", filters.seller);
  if (filters.status && filters.status !== "all") qs.set("status", filters.status);
  const suffix = qs.toString() ? `?${qs}` : "";
  const res = await fetch(`${INDEXER_API_URL}/wallets/${walletAddress}/ledger${suffix}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch spend ledger (${res.status}): ${await res.text()}`);
  }
  const body = (await res.json()) as { items: DashboardLedgerRow[] };
  return body.items;
}
