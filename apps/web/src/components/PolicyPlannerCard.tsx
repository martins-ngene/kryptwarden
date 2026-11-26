"use client";

import { Calculator, ShieldCheck } from "lucide-react";
import type { DashboardAgent } from "@/lib/api";

/**
 * Section 7 — Agent Policy Planner
 * Calculates worst-case daily exposure, unattended auto-approve exposure,
 * and wallet runway BEFORE an owner signs a new or updated policy.
 */
export function PolicyPlannerCard({
  existingAgents,
  walletBalanceUsdc,
  draftDailyBudgetUsdc,
  draftAutoLimitUsdc,
  includeDraft,
}: {
  existingAgents: DashboardAgent[];
  walletBalanceUsdc: string;
  draftDailyBudgetUsdc?: string;
  draftAutoLimitUsdc?: string;
  includeDraft?: boolean;
}) {
  const activeAgents = existingAgents.filter((a) => a.status === "Active");

  const existingMaxExposure = activeAgents.reduce(
    (acc, a) => acc + (Number.parseFloat(a.dailyBudgetUsdc) || 0),
    0
  );
  const existingUnattendedMax = activeAgents.reduce((acc, a) => {
    const autoLim = Number.parseFloat(a.autoApproveLimitUsdc) || 0;
    const budget = Number.parseFloat(a.dailyBudgetUsdc) || 0;
    // If auto-approve limit is 0.00 USDC, EVERY payment waits for the owner!
    return acc + (autoLim > 0 ? budget : 0);
  }, 0);

  const draftBudget = includeDraft ? Number.parseFloat(draftDailyBudgetUsdc || "0") || 0 : 0;
  const draftAuto = includeDraft ? Number.parseFloat(draftAutoLimitUsdc || "0") || 0 : 0;

  const totalMaxExposure = existingMaxExposure + draftBudget;
  const totalUnattended = existingUnattendedMax + (draftAuto > 0 ? draftBudget : 0);
  const balance = Number.parseFloat(walletBalanceUsdc || "0") || 0;
  const leftoverAfterFullDay = balance - totalMaxExposure;
  const daysCovered = totalMaxExposure > 0 ? Math.floor((balance / totalMaxExposure) * 10) / 10 : 0;

  return (
    <section
      aria-labelledby="policy-planner-heading"
      className="kw-card rounded-xl border border-slate-300 bg-slate-900 p-5 text-white shadow-sm"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-3">
        <div className="flex items-center gap-2">
          <Calculator className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <h3 id="policy-planner-heading" className="text-sm font-semibold tracking-wide uppercase text-slate-200">
            On-Chain Exposure Planner
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Enforced by Soroban __check_auth
        </span>
      </div>

      <p className="mt-3 text-xs text-slate-300">
        Worst-case daily USDC exposure if every active agent spends its full signed allowance:
      </p>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-700 bg-slate-800/80 p-3">
          <dt className="text-xs text-slate-400">Max Daily Exposure (All Agents)</dt>
          <dd className="mt-1 font-mono text-lg font-bold text-white">
            {totalMaxExposure.toFixed(2)} USDC
          </dd>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/80 p-3">
          <dt className="text-xs text-slate-400">Max Spend w/o Owner Approval</dt>
          <dd className="mt-1 font-mono text-lg font-bold text-amber-300">
            {totalUnattended.toFixed(2)} USDC
          </dd>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/80 p-3">
          <dt className="text-xs text-slate-400">Balance Needed for 1 Full Day</dt>
          <dd className="mt-1 font-mono text-lg font-bold text-slate-100">
            {totalMaxExposure.toFixed(2)} USDC
          </dd>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/80 p-3">
          <dt className="text-xs text-slate-400">
            {balance.toFixed(2)} USDC Wallet Runway
          </dt>
          <dd className="mt-1 font-mono text-sm font-semibold text-emerald-300">
            {totalMaxExposure === 0
              ? "No active spend exposure"
              : leftoverAfterFullDay >= 0
                ? `${daysCovered}d (${leftoverAfterFullDay.toFixed(2)} USDC left after day 1)`
                : `Short by ${Math.abs(leftoverAfterFullDay).toFixed(2)} USDC for full cap`}
          </dd>
        </div>
      </dl>
    </section>
  );
}
