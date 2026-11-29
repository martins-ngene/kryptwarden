"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle, XCircle } from "@phosphor-icons/react";
import type { DashboardAgent, DashboardHold } from "@/lib/api";
import { agentColor, countdown, fmtUsdc, nowSecs, shortAddr, timeAgo, usdc } from "../derive";
import { useKW, useKwData } from "../KwContext";
import { ROUTES } from "../Sidebar";
import { resolveColor, useChart } from "../theme";
import { CopyButton, EmptyState, PageHead, Pill, Segmented } from "../ui";
import { StatusBanners } from "./StatusBanners";

type Filter = "pending" | "resolved" | "all";

export function ApprovalsView() {
  const { holds, agents, loading } = useKwData();
  const [filter, setFilter] = useState<Filter>("pending");
  const [now, setNow] = useState(nowSecs);

  const pending = holds.filter((h) => h.status === "Pending");
  const resolved = holds.filter((h) => h.status !== "Pending");
  const list = filter === "pending" ? pending : filter === "resolved" ? resolved : holds;
  const sorted = useMemo(() => [...list].sort((a, b) => (a.status === "Pending" ? a.expiresAt : -a.createdAt) - (b.status === "Pending" ? b.expiresAt : -b.createdAt)), [list]);

  useEffect(() => {
    if (!pending.length) return;
    const id = window.setInterval(() => setNow(nowSecs()), 1000);
    return () => window.clearInterval(id);
  }, [pending.length]);

  return (
    <>
      <StatusBanners />
      <PageHead
        title="Approvals"
        sub={
          <>
            Over-limit x402 requests reserve budget on-chain and wait for your wallet signature. <b>Silence means no</b> — unanswered holds expire and fail closed.
          </>
        }
      >
        <span className="bw-live" role="status">
          <span className="bw-status-dot" aria-hidden /> Live · every 3s
        </span>
      </PageHead>

      <div className="bw-toolbar" data-enter>
        <Segmented
          label="Filter holds"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "pending", label: "Pending", count: pending.length },
            { id: "resolved", label: "Resolved", count: resolved.length },
            { id: "all", label: "All", count: holds.length },
          ]}
        />
      </div>

      {sorted.length === 0 ? (
        <section className="bw-card" data-enter>
          <EmptyState
            title={loading ? "Loading holds…" : filter === "pending" ? "Inbox zero" : "No holds yet"}
            hint={loading ? undefined : "When an agent requests a payment above its auto-approve limit, it appears here in real time."}
          />
        </section>
      ) : (
        <ul className="bw-hold-grid">
          {sorted.map((h) => (
            <HoldCard key={h.id} hold={h} agent={agents.find((a) => a.agentPublicKey === h.agentPublicKey)} agents={agents} now={now} />
          ))}
        </ul>
      )}
    </>
  );
}

function HoldCard({ hold, agent, agents, now }: { hold: DashboardHold; agent?: DashboardAgent; agents: DashboardAgent[]; now: number }) {
  const kw = useKW();
  const t = useChart();
  const isPending = hold.status === "Pending";
  const left = Math.max(0, hold.expiresAt - now);
  const total = Math.max(1, agent?.approvalTimeoutSecs ?? hold.expiresAt - hold.createdAt);
  const frac = Math.min(1, left / total);
  const urgent = isPending && left < 120;

  const amt = usdc(hold.amountUsdc);
  const spent = usdc(agent?.spentTodayUsdc);
  const cap = usdc(agent?.dailyBudgetUsdc) || 1;
  const color = resolveColor(agentColor(agents, hold.agentPublicKey), t);
  const approving = kw.busy === `approve-${hold.id}`;
  const denying = kw.busy === `deny-${hold.id}`;

  const R = 22;
  const C = 2 * Math.PI * R;

  return (
    <li className="bw-card bw-holdcard" data-fx="glow" data-pending={isPending || undefined} data-urgent={urgent || undefined}>
      <div className="bw-holdcard-head">
        <span className="bw-holdcard-id">Hold #{hold.id}</span>
        <Pill status={hold.status} />
        {isPending && (
          <span className="bw-ring" role="timer" aria-label={`Auto-denies in ${countdown(left)}`}>
            <svg viewBox="0 0 52 52" aria-hidden>
              <circle cx="26" cy="26" r={R} className="bw-ring-track" />
              <circle cx="26" cy="26" r={R} className="bw-ring-fill" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
            </svg>
            <b>{countdown(left)}</b>
          </span>
        )}
      </div>

      <div className="bw-holdcard-body">
        <p className="bw-holdcard-route">
          <Link href={`${ROUTES.agents}?agent=${hold.agentPublicKey}`}>{hold.agentName}</Link>
          <span aria-hidden> → </span>
          <span>{hold.sellerDisplayName}</span>
        </p>
        <p className="bw-holdcard-addr">
          <code title={hold.sellerAddress}>{shortAddr(hold.sellerAddress, 6, 6)}</code>
          <CopyButton text={hold.sellerAddress} label="Copy seller address" />
        </p>
        <p className="bw-holdcard-amt">
          {fmtUsdc(amt)} <span>USDC</span>
        </p>
      </div>

      {agent && (
        <div className="bw-impact">
          <div className="bw-impact-bar" role="img" aria-label={`Spent ${fmtUsdc(spent)}, this hold ${fmtUsdc(amt)}, daily cap ${fmtUsdc(cap)} USDC`}>
            <span style={{ width: `${Math.min(100, (spent / cap) * 100)}%`, background: color }} />
            <span className="bw-impact-hold" style={{ width: `${Math.min(100 - (spent / cap) * 100, (amt / cap) * 100)}%`, color }} />
          </div>
          <p>
            Budget {isPending ? "after approval" : "impact"}: {fmtUsdc(spent)} → <b>{fmtUsdc(spent + (isPending ? amt : 0))}</b> / {fmtUsdc(cap)} USDC
          </p>
        </div>
      )}

      {isPending ? (
        <div className="bw-holdcard-actions">
          <button className="bw-btn bw-btn-lg" onClick={() => void kw.decideHold(hold, "deny")} disabled={!!kw.busy} aria-busy={denying}>
            <XCircle size={16} />
            {denying ? "Signing denial…" : "Deny & release"}
          </button>
          <button className="bw-btn bw-btn-lg" data-variant="primary" onClick={() => void kw.decideHold(hold, "approve")} disabled={!!kw.busy || left === 0} aria-busy={approving}>
            <CheckCircle size={16} />
            {approving ? "Awaiting signature…" : `Approve ${fmtUsdc(amt)}`}
          </button>
        </div>
      ) : (
        <p className="bw-holdcard-foot">
          Requested {timeAgo(hold.createdAt, now)} · policy v{hold.policyVersion}
        </p>
      )}
    </li>
  );
}
