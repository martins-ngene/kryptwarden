"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, CheckCircle, Coins, Hourglass, Pause, Play, Prohibit, Wallet, X } from "@phosphor-icons/react";
import type { DashboardAgent, DashboardHold } from "@/lib/api";
import { type Activity, agentColor, countdown, fmtUsdc, nowSecs, timeAgo, usdc } from "./derive";
import Link from "next/link";
import { ROUTES } from "./Sidebar";
import { resolveColor, useChart } from "./theme";

const ACT_ICON = { auto: CheckCircle, approved: Coins, rejected: Prohibit, withdraw: Wallet };

type Props = {
  onNavigate: () => void;
  holds: DashboardHold[];
  agents: DashboardAgent[];
  activity: Activity[];
  loading: boolean;
  busy: string | null;
  onDecide: (h: DashboardHold, d: "approve" | "deny") => void;
  onToggleAgent: (a: DashboardAgent) => void;
  onClose: () => void;
};

export function RightRail({ onNavigate, holds, agents, activity, loading, busy, onDecide, onToggleAgent, onClose }: Props) {
  const t = useChart();
  const [now, setNow] = useState(nowSecs);
  const pending = holds.filter((h) => h.status === "Pending");

  useEffect(() => {
    if (!pending.length) return;
    const id = window.setInterval(() => setNow(nowSecs()), 1000);
    return () => window.clearInterval(id);
  }, [pending.length]);

  return (
    <aside className="bw-rail" aria-label="Approvals, activity and agents">
      <button className="bw-icon-btn bw-only-drawer bw-rail-close" onClick={onClose} aria-label="Close panel">
        <X size={18} />
      </button>

      <section id="bw-approvals" aria-labelledby="apr-h">
        <div className="bw-rail-head" data-intro="rail">
          <h2 id="apr-h">Approvals</h2>
          <Link className="bw-link" href={ROUTES.approvals} onClick={onNavigate}>
            Inbox
          </Link>
        </div>
        {pending.length === 0 ? (
          <p className="bw-rail-empty" data-intro="rail">
            {loading ? "Loading holds…" : "Nothing waiting on you. Holds over an agent's auto-approve limit land here — silence means no."}
          </p>
        ) : (
          <ul className="bw-rail-list">
            {pending.map((h) => {
              const left = Math.max(0, h.expiresAt - now);
              const urgent = left < 120;
              return (
                <li key={h.id} className="bw-hold" data-intro="rail" data-urgent={urgent || undefined}>
                  <div className="bw-hold-top">
                    <span className="bw-notice-icon" data-kind="hold">
                      <Hourglass size={16} />
                    </span>
                    <span className="bw-rail-text">
                      <span className="bw-rail-title">{h.agentName}</span>
                      <span className="bw-rail-time">
                        → {h.sellerDisplayName} · #{h.id} · <span className="bw-timer">{countdown(left)}</span>
                      </span>
                    </span>
                    <b className="bw-hold-amt">{fmtUsdc(usdc(h.amountUsdc))}</b>
                  </div>
                  <div className="bw-hold-actions">
                    <button className="bw-btn" data-variant="primary" onClick={() => onDecide(h, "approve")} disabled={!!busy || left === 0} aria-busy={busy === `approve-${h.id}`}>
                      {busy === `approve-${h.id}` ? "Signing…" : "Approve"}
                    </button>
                    <button className="bw-btn" onClick={() => onDecide(h, "deny")} disabled={!!busy} aria-busy={busy === `deny-${h.id}`}>
                      {busy === `deny-${h.id}` ? "Signing…" : "Deny"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section id="bw-activity" aria-labelledby="act-h">
        <div className="bw-rail-head" data-intro="rail">
          <h2 id="act-h">Activity</h2>
          <Link className="bw-link" href={ROUTES.ledger} onClick={onNavigate}>
            Ledger
          </Link>
        </div>
        {activity.length === 0 ? (
          <p className="bw-rail-empty" data-intro="rail">
            {loading ? "Loading ledger…" : "No on-chain activity indexed yet."}
          </p>
        ) : (
          <ol className="bw-rail-list bw-timeline">
            {activity.map((a) => {
              const I = ACT_ICON[a.kind];
              return (
                <li key={a.id} data-intro="rail">
                  <span className="bw-act-icon" data-kind={a.kind}>
                    <I size={14} weight="bold" />
                  </span>
                  <a className="bw-rail-text bw-act-link" href={a.url} target="_blank" rel="noreferrer">
                    <span className="bw-rail-title">{a.title}</span>
                    <span className="bw-rail-time">
                      {timeAgo(a.ts, now)} · {a.detail}
                    </span>
                    <ArrowUpRight size={12} className="bw-act-arrow" aria-label="View transaction" />
                  </a>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="ag-h">
        <div className="bw-rail-head" data-intro="rail">
          <h2 id="ag-h">Agents</h2>
          <Link className="bw-link" href={ROUTES.register} onClick={onNavigate}>
            Add
          </Link>
        </div>
        {agents.length === 0 ? (
          <p className="bw-rail-empty" data-intro="rail">
            {loading ? "Loading agents…" : "No agents registered on this wallet."}
          </p>
        ) : (
          <ul className="bw-rail-list bw-contacts">
            {agents.map((a) => {
              const canToggle = a.status === "Active" || a.status === "Paused";
              return (
                <li key={a.agentPublicKey} data-intro="rail" className="bw-agent">
                  <span className="bw-agent-avatar" style={{ background: resolveColor(agentColor(agents, a.agentPublicKey), t) }} aria-hidden>
                    {a.name.slice(0, 1).toUpperCase()}
                    <span className="bw-online" data-status={a.status} />
                  </span>
                  <Link className="bw-rail-text bw-agent-link" href={`${ROUTES.agents}?agent=${a.agentPublicKey}`} onClick={onNavigate}>
                    <span className="bw-rail-title">{a.name}</span>
                    <span className="bw-rail-time">
                      {a.status} · {fmtUsdc(usdc(a.remainingBudgetUsdc))} left
                    </span>
                  </Link>
                  {canToggle && (
                    <button
                      className="bw-icon-btn bw-agent-toggle"
                      onClick={() => onToggleAgent(a)}
                      disabled={!!busy}
                      aria-busy={busy === `agent-${a.agentPublicKey}`}
                      aria-label={`${a.status === "Paused" ? "Resume" : "Pause"} ${a.name}`}
                    >
                      {a.status === "Paused" ? <Play size={14} weight="fill" /> : <Pause size={14} weight="fill" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}
