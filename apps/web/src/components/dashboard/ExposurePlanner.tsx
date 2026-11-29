"use client";

import { ShieldCheck } from "@phosphor-icons/react";
import type { DashboardAgent } from "@/lib/api";
import { fmtUsdc, usdc } from "./derive";
import { Counter } from "./motion";

/**
 * Worst-case daily exposure before the owner signs a policy (same maths as the original
 * PolicyPlannerCard). Pass a draft to include an unsigned agent, or `replace` to model an edit.
 */
export function exposure(agents: DashboardAgent[], balanceUsdc: string, draft?: { budget: number; auto: number; replace?: string }) {
  const active = agents.filter((a) => a.status === "Active" && a.agentPublicKey !== draft?.replace);
  let max = active.reduce((s, a) => s + usdc(a.dailyBudgetUsdc), 0);
  // An auto-approve limit of 0 means every payment waits for the owner.
  let unattended = active.reduce((s, a) => s + (usdc(a.autoApproveLimitUsdc) > 0 ? usdc(a.dailyBudgetUsdc) : 0), 0);
  if (draft) {
    max += draft.budget;
    unattended += draft.auto > 0 ? draft.budget : 0;
  }
  const balance = usdc(balanceUsdc);
  const leftover = balance - max;
  const days = max > 0 ? Math.floor((balance / max) * 10) / 10 : 0;
  return { max, unattended, balance, leftover, days };
}

export function ExposurePlanner({
  agents,
  balanceUsdc,
  draft,
  compact,
}: {
  agents: DashboardAgent[];
  balanceUsdc: string;
  draft?: { budget: number; auto: number; replace?: string };
  compact?: boolean;
}) {
  const e = exposure(agents, balanceUsdc, draft);
  const runway =
    e.max === 0
      ? "No active exposure"
      : e.leftover >= 0
        ? `${e.days} day${e.days === 1 ? "" : "s"} · ${fmtUsdc(e.leftover)} left after day 1`
        : `Short ${fmtUsdc(-e.leftover)} USDC for a full day`;

  return (
    <section className="bw-card bw-planner" data-compact={compact || undefined} data-intro="card" aria-labelledby="planner-h">
      <div className="bw-card-head">
        <h2 id="planner-h" className="bw-card-title">
          Exposure planner
        </h2>
        <span className="bw-planner-tag">
          <ShieldCheck size={14} /> Enforced by __check_auth
        </span>
      </div>
      <dl className="bw-planner-grid">
        <div>
          <dt>Max daily exposure</dt>
          <dd>
            <Counter value={e.max} decimals={2} /> <small>USDC</small>
          </dd>
        </div>
        <div>
          <dt>Spendable without you</dt>
          <dd data-tone="warn">
            <Counter value={e.unattended} decimals={2} /> <small>USDC</small>
          </dd>
        </div>
        <div>
          <dt>Wallet balance</dt>
          <dd>
            <Counter value={e.balance} decimals={2} /> <small>USDC</small>
          </dd>
        </div>
        <div>
          <dt>Runway at full caps</dt>
          <dd data-tone={e.leftover < 0 && e.max > 0 ? "bad" : "ok"} className="bw-planner-runway">
            {runway}
          </dd>
        </div>
      </dl>
    </section>
  );
}
