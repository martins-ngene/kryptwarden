"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ArrowUpRight, CaretDown, Check } from "@phosphor-icons/react";
import { AgentBudgetChart, DecisionDonut, SellerSpend, SpendChart } from "../Charts";
import { RANGES, agentBudgets, bySeller, decisionMix, inRange, kpis, spendSeries, type Range } from "../derive";
import { useKW, useKwData } from "../KwContext";
import { Counter, prefersReducedMotion } from "../motion";
import { useShell } from "../Shell";
import { StatusBanners } from "./StatusBanners";

const SKELETON = [
  { id: "balance", label: "Wallet balance", value: 0, decimals: 2, unit: "USDC", sub: "Syncing…", tone: "a" as const },
  { id: "spent", label: "Spent today", value: 0, decimals: 2, unit: "USDC", sub: "Syncing…", meter: 0, tone: "b" as const },
  { id: "pending", label: "Pending approvals", value: 0, decimals: 0, sub: "Syncing…", tone: "a" as const },
  { id: "agents", label: "Active agents", value: 0, decimals: 0, sub: "Syncing…", tone: "b" as const },
];

export function OverviewView() {
  const kw = useKW();
  const { o, rows, loading, offline } = useKwData();
  const { revealRail } = useShell();
  const [range, setRange] = useState<Range>("7d");
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLUListElement>(null);

  const view = useMemo(() => {
    const ranged = inRange(rows, range);
    return {
      kpis: o ? kpis(o) : null,
      series: spendSeries(rows, range),
      sellers: bySeller(ranged),
      budgets: o ? agentBudgets(o.agents) : [],
      mix: decisionMix(ranged),
    };
  }, [o, rows, range]);

  useEffect(() => {
    if (!open || !menu.current || prefersReducedMotion()) return;
    gsap.fromTo(menu.current, { opacity: 0, y: -6, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "expo.out" });
    gsap.from(menu.current.children, { opacity: 0, y: -4, stagger: 0.03, duration: 0.3, ease: "power2.out" });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !(e.target as HTMLElement).closest(".bw-range") && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <>
      <StatusBanners />

      <div className="bw-main-head">
        <h1 className="bw-title">
          {[..."Overview"].map((c, i) => (
            <span key={i} className="bw-char-mask" aria-hidden>
              <span className="bw-char">{c}</span>
            </span>
          ))}
          <span className="bw-sr">Overview</span>
        </h1>
        <div className="bw-range">
          <button aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
            {RANGES.find((r) => r.id === range)!.short}
            <CaretDown size={14} style={{ transform: open ? "rotate(180deg)" : undefined }} />
          </button>
          {open && (
            <ul ref={menu} role="listbox" aria-label="Chart range">
              {RANGES.map((r) => (
                <li key={r.id}>
                  <button
                    role="option"
                    aria-selected={r.id === range}
                    onClick={() => {
                      setRange(r.id);
                      setOpen(false);
                    }}
                  >
                    {r.label}
                    {r.id === range && <Check size={14} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <section className="bw-kpis" aria-label="Key metrics" data-loading={loading || undefined}>
        {(view.kpis ?? SKELETON.map((k) => ({ ...k, sub: offline ? "Indexer offline" : k.sub }))).map((k) => (
          <article key={k.id} className="bw-kpi" data-tone={k.tone} data-fx="tilt">
            <h2>{k.label}</h2>
            <div className="bw-kpi-row">
              <span className="bw-kpi-figure">
                <Counter value={k.value} decimals={k.decimals} className="bw-kpi-value" />
                {k.unit && <span className="bw-kpi-unit">{k.unit}</span>}
              </span>
              {k.id === "pending" && k.value > 0 && (
                <button className="bw-kpi-cta" onClick={() => revealRail("bw-approvals")}>
                  Review <ArrowUpRight size={12} />
                </button>
              )}
            </div>
            <p className="bw-kpi-sub">{k.sub}</p>
            {"meter" in k && k.meter !== undefined && (
              <span className="bw-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(k.meter * 100)} aria-label="Daily budget used, including reserved holds">
                <span style={{ transform: `scaleX(${k.meter})` }} data-hot={k.meter > 0.85 || undefined} />
              </span>
            )}
          </article>
        ))}
      </section>

      <div className="bw-row bw-row-a">
        <SpendChart data={view.series} loading={kw.ledger.isLoading} />
        <SellerSpend rows={view.sellers} loading={kw.ledger.isLoading} />
      </div>
      <div className="bw-row bw-row-b">
        <AgentBudgetChart data={view.budgets} loading={loading} />
        <DecisionDonut data={view.mix} loading={kw.ledger.isLoading} />
      </div>
    </>
  );
}
