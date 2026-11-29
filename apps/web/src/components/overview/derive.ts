/* Pure transforms from indexer payloads → dashboard view models. No React, no I/O. */

import type { DashboardAgent, DashboardLedgerRow, WalletOverviewResponse } from "@/lib/api";

export type Range = "24h" | "7d" | "30d" | "all";

export const RANGES: { id: Range; label: string; short: string }[] = [
  { id: "24h", label: "Last 24 hours", short: "24h" },
  { id: "7d", label: "Last 7 days", short: "7 days" },
  { id: "30d", label: "Last 30 days", short: "30 days" },
  { id: "all", label: "All time", short: "All time" },
];

const HOUR = 3600;
const DAY = 86_400;

export const usdc = (s: string | number | undefined | null) => {
  const n = typeof s === "number" ? s : Number.parseFloat(s ?? "0");
  return Number.isFinite(n) ? n : 0;
};

export const fmtUsdc = (n: number, dp = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export const shortAddr = (a: string, head = 4, tail = 4) =>
  a.length > head + tail + 3 ? `${a.slice(0, head)}…${a.slice(-tail)}` : a;

export const nowSecs = () => Math.floor(Date.now() / 1000);

export function timeAgo(ts: number, now = nowSecs()) {
  const d = Math.max(0, now - ts);
  if (d < 45) return "Just now";
  if (d < HOUR) return `${Math.round(d / 60)} min ago`;
  if (d < DAY) return `${Math.round(d / HOUR)} h ago`;
  if (d < 7 * DAY) return `${Math.round(d / DAY)} d ago`;
  return new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function countdown(secondsLeft: number) {
  if (secondsLeft <= 0) return "Expired";
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Agent payments only (owner withdrawals are treasury moves, not agent spend). */
export const isAgentRow = (r: DashboardLedgerRow) => r.agentPublicKey !== "OWNER_WITHDRAW";

export function inRange(rows: DashboardLedgerRow[], range: Range, now = nowSecs()) {
  if (range === "all") return rows;
  const span = range === "24h" ? DAY : range === "7d" ? 7 * DAY : 30 * DAY;
  return rows.filter((r) => r.timestamp >= now - span);
}

/* ------------------------------------ KPIs ----------------------------------- */
export type Kpi = { id: string; label: string; value: number; decimals: number; unit?: string; sub: string; meter?: number; tone: "a" | "b" };

export function kpis(o: WalletOverviewResponse): Kpi[] {
  const spent = o.agents.reduce((s, a) => s + usdc(a.spentTodayUsdc), 0);
  const reserved = o.agents.reduce((s, a) => s + usdc(a.reservedHoldsUsdc), 0);
  const budget = o.agents
    .filter((a) => a.status === "Active" || a.status === "Paused")
    .reduce((s, a) => s + usdc(a.dailyBudgetUsdc), 0);
  const pendingUsdc = o.holds.filter((h) => h.status === "Pending").reduce((s, h) => s + usdc(h.amountUsdc), 0);
  const active = o.agents.filter((a) => a.status === "Active").length;
  const paused = o.agents.filter((a) => a.status === "Paused").length;
  const inactive = o.agents.length - active - paused;

  return [
    {
      id: "balance",
      label: "Wallet balance",
      value: usdc(o.walletBalanceUsdc),
      decimals: 2,
      unit: "USDC",
      sub: `${fmtUsdc(usdc(o.unreservedBalanceUsdc))} unreserved`,
      tone: "a",
    },
    {
      id: "spent",
      label: "Spent today",
      value: spent,
      decimals: 2,
      unit: "USDC",
      sub: budget > 0 ? `of ${fmtUsdc(budget)} daily budget` : "No active budgets",
      meter: budget > 0 ? Math.min(1, (spent + reserved) / budget) : 0,
      tone: "b",
    },
    {
      id: "pending",
      label: "Pending approvals",
      value: o.pendingApprovalsCount,
      decimals: 0,
      sub: pendingUsdc > 0 ? `${fmtUsdc(pendingUsdc)} USDC on hold` : "Inbox clear",
      tone: "a",
    },
    {
      id: "agents",
      label: "Active agents",
      value: active,
      decimals: 0,
      sub: [`${o.agents.length} registered`, paused && `${paused} paused`, inactive && `${inactive} off`].filter(Boolean).join(" · "),
      tone: "b",
    },
  ];
}

/* ------------------------------ spend over time ------------------------------ */
export type SpendPoint = { t: number; label: string; name: string; settled: number; rejected: number; settledN: number; rejectedN: number };

export function spendSeries(rows: DashboardLedgerRow[], range: Range, now = nowSecs()): SpendPoint[] {
  const agentRows = rows.filter(isAgentRow);
  const hourly = range === "24h";
  const step = hourly ? HOUR : DAY;
  let buckets: number;
  if (range === "24h") buckets = 24;
  else if (range === "7d") buckets = 7;
  else if (range === "30d") buckets = 30;
  else {
    const first = agentRows.reduce((m, r) => Math.min(m, r.timestamp), now);
    buckets = Math.min(90, Math.max(7, Math.ceil((now - first) / DAY) + 1));
  }

  const end = Math.floor(now / step) * step; // start of current bucket
  const start = end - (buckets - 1) * step;
  const pts: SpendPoint[] = Array.from({ length: buckets }, (_, i) => {
    const t = start + i * step;
    const d = new Date(t * 1000);
    return {
      t,
      label: hourly
        ? d.toLocaleTimeString("en-US", { hour: "numeric" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      name: hourly
        ? d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })
        : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
      settled: 0,
      rejected: 0,
      settledN: 0,
      rejectedN: 0,
    };
  });

  for (const r of agentRows) {
    const i = Math.floor((r.timestamp - start) / step);
    if (i < 0 || i >= buckets) continue;
    const amt = usdc(r.amountUsdc);
    if (r.decision === "Settled") (pts[i].settled += amt), pts[i].settledN++;
    else (pts[i].rejected += amt), pts[i].rejectedN++;
  }
  return pts.map((p) => ({ ...p, settled: round(p.settled), rejected: round(p.rejected) }));
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

/* ------------------------------- spend by seller ----------------------------- */
export type SellerRow = { seller: string; address: string; auto: number; approved: number; rejected: number; total: number; count: number };

export function bySeller(rows: DashboardLedgerRow[]): SellerRow[] {
  const map = new Map<string, SellerRow>();
  for (const r of rows.filter(isAgentRow)) {
    const s =
      map.get(r.sellerAddress) ??
      { seller: r.sellerDisplayName, address: r.sellerAddress, auto: 0, approved: 0, rejected: 0, total: 0, count: 0 };
    const amt = usdc(r.amountUsdc);
    if (r.decision === "Rejected") s.rejected += amt;
    else if (r.holdId !== null) s.approved += amt;
    else s.auto += amt;
    s.total += amt;
    s.count++;
    map.set(r.sellerAddress, s);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 6);
}

/* -------------------------------- agent budgets ------------------------------ */
export type AgentBudget = { key: string; name: string; status: DashboardAgent["status"]; spent: number; reserved: number; remaining: number; budget: number; color: string };

/** Fixed categorical order from the design; identity follows the agent, never its rank. */
export const AGENT_COLORS = ["#A0BCE8", "#6BE6D3", "PRIMARY", "#33D1FF", "#B899EB", "#71DD8C"];

export function agentColor(agents: DashboardAgent[], key: string) {
  const sorted = [...agents].map((a) => a.agentPublicKey).sort();
  const i = sorted.indexOf(key);
  return AGENT_COLORS[(i < 0 ? 0 : i) % AGENT_COLORS.length];
}

export function agentBudgets(agents: DashboardAgent[]): AgentBudget[] {
  return agents
    .filter((a) => a.status !== "Revoked")
    .map((a) => ({
      key: a.agentPublicKey,
      name: a.name,
      status: a.status,
      spent: usdc(a.spentTodayUsdc),
      reserved: usdc(a.reservedHoldsUsdc),
      remaining: usdc(a.remainingBudgetUsdc),
      budget: usdc(a.dailyBudgetUsdc),
      color: agentColor(agents, a.agentPublicKey),
    }));
}

/* ------------------------------- decision mix -------------------------------- */
export type Slice = { name: string; value: number; amount: number; color: string };

export function decisionMix(rows: DashboardLedgerRow[]): Slice[] {
  const agentRows = rows.filter(isAgentRow);
  const buckets: Record<string, { value: number; amount: number; color: string }> = {
    "Auto-approved": { value: 0, amount: 0, color: "PRIMARY" },
    "Owner approved": { value: 0, amount: 0, color: "#33D1FF" },
    "Seller blocked": { value: 0, amount: 0, color: "#B899EB" },
    "Over budget": { value: 0, amount: 0, color: "#A0BCE8" },
    "Other rejection": { value: 0, amount: 0, color: "#71DD8C" },
  };
  for (const r of agentRows) {
    let k: string;
    if (r.decision === "Settled") k = r.holdId !== null ? "Owner approved" : "Auto-approved";
    else if (/seller/i.test(r.reason)) k = "Seller blocked";
    else if (/budget/i.test(r.reason)) k = "Over budget";
    else k = "Other rejection";
    buckets[k].value++;
    buckets[k].amount += usdc(r.amountUsdc);
  }
  return Object.entries(buckets)
    .filter(([, v]) => v.value > 0)
    .map(([name, v]) => ({ name, ...v }));
}

/* ------------------------------ activity feed ------------------------------- */
export type Activity = { id: string; kind: "auto" | "approved" | "rejected" | "withdraw"; title: string; detail: string; ts: number; url: string };

export function activityFeed(rows: DashboardLedgerRow[], limit = 6): Activity[] {
  return rows.slice(0, limit).map((r) => {
    const amt = `${fmtUsdc(usdc(r.amountUsdc))} USDC`;
    if (!isAgentRow(r))
      return { id: r.id, kind: "withdraw", title: `${amt} withdrawn`, detail: "Owner · treasury", ts: r.timestamp, url: r.explorerUrl };
    if (r.decision === "Rejected")
      return { id: r.id, kind: "rejected", title: `${amt} blocked → ${r.sellerDisplayName}`, detail: `${r.agentName} · ${r.reason}`, ts: r.timestamp, url: r.explorerUrl };
    return {
      id: r.id,
      kind: r.holdId !== null ? "approved" : "auto",
      title: `${amt} → ${r.sellerDisplayName}`,
      detail: `${r.agentName} · ${r.holdId !== null ? `hold #${r.holdId}` : "auto"}`,
      ts: r.timestamp,
      url: r.explorerUrl,
    };
  });
}
