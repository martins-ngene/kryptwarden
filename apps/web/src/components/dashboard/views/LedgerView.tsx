"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import gsap from "gsap";
import { ArrowCounterClockwise, ArrowUpRight, CaretDown, DownloadSimple, MagnifyingGlass, ShieldCheck, ShieldWarning } from "@phosphor-icons/react";
import type { DashboardLedgerRow } from "@/lib/api";
import { RANGES, fmtUsdc, inRange, isAgentRow, shortAddr, timeAgo, usdc, type Range } from "../derive";
import { useKwData } from "../KwContext";
import { Counter, prefersReducedMotion } from "../motion";
import { EmptyState, PageHead, Pill, Segmented } from "../ui";
import { StatusBanners } from "./StatusBanners";

type Decision = "all" | "Settled" | "Rejected";
const PAGE = 25;

function toCsv(rows: DashboardLedgerRow[]) {
  const head = ["timestamp", "ledger", "agent", "agent_public_key", "seller", "seller_address", "method", "amount_usdc", "decision", "reason", "hold_id", "policy_version", "tx_hash"];
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r) =>
    [new Date(r.timestamp * 1000).toISOString(), r.ledgerSeq, r.agentName, r.agentPublicKey, r.sellerDisplayName, r.sellerAddress, r.paymentMethod, r.amountUsdc, r.decision, r.reason, r.holdId ?? "", r.policyVersion, r.txHash].map(esc).join(","),
  );
  return [head.join(","), ...body].join("\n");
}

export function LedgerView() {
  const { o, rows, agents, loading } = useKwData();
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState("all");
  const [seller, setSeller] = useState("all");
  const [decision, setDecision] = useState<Decision>("all");
  const [range, setRange] = useState<Range>("all");
  const [shown, setShown] = useState(PAGE);
  const body = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    const a = params.get("agent");
    if (a) setAgent(a);
  }, [params]);

  const sellers = useMemo(() => [...new Set(rows.filter(isAgentRow).map((r) => r.sellerDisplayName))].sort(), [rows]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return inRange(rows, range).filter((r) => {
      if (agent !== "all" && r.agentPublicKey !== agent) return false;
      if (seller !== "all" && r.sellerDisplayName !== seller) return false;
      if (decision !== "all" && r.decision !== decision) return false;
      return !s || `${r.agentName} ${r.sellerDisplayName} ${r.reason} ${r.txHash} ${r.amountUsdc}`.toLowerCase().includes(s);
    });
  }, [rows, q, agent, seller, decision, range]);

  const stats = useMemo(() => {
    const agentRows = filtered.filter(isAgentRow);
    return {
      settled: agentRows.filter((r) => r.decision === "Settled").reduce((s, r) => s + usdc(r.amountUsdc), 0),
      settledN: agentRows.filter((r) => r.decision === "Settled").length,
      rejectedN: agentRows.filter((r) => r.decision === "Rejected").length,
      blocked: agentRows.filter((r) => r.decision === "Rejected").reduce((s, r) => s + usdc(r.amountUsdc), 0),
    };
  }, [filtered]);

  const active = q || agent !== "all" || seller !== "all" || decision !== "all" || range !== "all";
  const reset = () => {
    setQ("");
    setAgent("all");
    setSeller("all");
    setDecision("all");
    setRange("all");
  };

  // New filter → restart paging and re-stagger rows.
  const sig = `${q}|${agent}|${seller}|${decision}|${range}`;
  useEffect(() => setShown(PAGE), [sig]);
  useEffect(() => {
    if (!body.current || prefersReducedMotion()) return;
    gsap.fromTo(body.current.children, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.015, ease: "power3.out", clearProps: "transform,opacity" });
  }, [sig]);

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kryptwarden-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rec = o?.reconciliation;

  return (
    <>
      <StatusBanners />
      <PageHead title="Spend Ledger" sub="Settled USDC transfers and signed rejection events, decoded from Soroban events and transaction XDR. Rejected attempts never count toward spent budget.">
        <button className="bw-btn bw-btn-lg" onClick={exportCsv} disabled={!filtered.length}>
          <DownloadSimple size={16} /> Export CSV
        </button>
      </PageHead>

      <section className="bw-ministats" aria-label="Ledger summary" data-enter>
        <div className="bw-ministat">
          <span>Settled</span>
          <b>
            <Counter value={stats.settled} decimals={2} /> <small>USDC</small>
          </b>
          <em>{stats.settledN} payments</em>
        </div>
        <div className="bw-ministat">
          <span>Blocked</span>
          <b>
            <Counter value={stats.blocked} decimals={2} /> <small>USDC</small>
          </b>
          <em>{stats.rejectedN} attempts</em>
        </div>
        <details className="bw-ministat bw-rec" data-ok={rec?.matched ?? undefined}>
          <summary>
            <span>Reconciliation</span>
            <b>
              {rec ? rec.matched ? <ShieldCheck size={18} weight="fill" /> : <ShieldWarning size={18} weight="fill" /> : null}
              {rec ? (rec.matched ? "Matches chain" : "Drift detected") : "—"}
            </b>
            <em>
              {rec ? `Checked ${timeAgo(Math.floor(new Date(rec.checkedAt).getTime() / 1000)).toLowerCase()}` : "Waiting for indexer"} <CaretDown size={12} />
            </em>
          </summary>
          {rec && (
            <table className="bw-rec-table">
              <caption className="bw-sr">Per-agent spent today: on-chain vs indexed</caption>
              <thead>
                <tr>
                  <th scope="col">Agent</th>
                  <th scope="col">On-chain</th>
                  <th scope="col">Indexed</th>
                </tr>
              </thead>
              <tbody>
                {rec.agents.length === 0 && (
                  <tr>
                    <td colSpan={3}>No agents to reconcile.</td>
                  </tr>
                )}
                {rec.agents.map((r) => (
                  <tr key={r.agentPublicKey} data-bad={!r.matched || undefined}>
                    <th scope="row">{agents.find((a) => a.agentPublicKey === r.agentPublicKey)?.name ?? shortAddr(r.agentPublicKey)}</th>
                    <td>{r.onChainSpentTodayUsdc}</td>
                    <td>{r.indexedSpentTodayUsdc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      </section>

      <search className="bw-filters" data-enter>
        <label className="bw-input-icon">
          <MagnifyingGlass size={16} aria-hidden />
          <input className="bw-input" type="search" placeholder="Search agent, seller, reason, tx…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ledger" />
        </label>
        <select className="bw-input bw-select" value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Filter by agent">
          <option value="all">All agents</option>
          {agents.map((a) => (
            <option key={a.agentPublicKey} value={a.agentPublicKey}>
              {a.name}
            </option>
          ))}
          <option value="OWNER_WITHDRAW">Owner withdrawals</option>
        </select>
        <select className="bw-input bw-select" value={seller} onChange={(e) => setSeller(e.target.value)} aria-label="Filter by seller">
          <option value="all">All sellers</option>
          {sellers.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select className="bw-input bw-select" value={range} onChange={(e) => setRange(e.target.value as Range)} aria-label="Time range">
          {RANGES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <Segmented
          label="Decision"
          value={decision}
          onChange={setDecision}
          options={[
            { id: "all", label: "All" },
            { id: "Settled", label: "Settled" },
            { id: "Rejected", label: "Rejected" },
          ]}
        />
        {active && (
          <button className="bw-btn" onClick={reset}>
            <ArrowCounterClockwise size={14} /> Reset
          </button>
        )}
      </search>

      <section className="bw-card bw-ledger" data-intro="card" aria-labelledby="ledger-cap">
        {filtered.length === 0 ? (
          <EmptyState title={loading ? "Loading ledger…" : "No matching events"} hint={loading ? undefined : active ? "Try widening the filters." : "Payments and rejections appear here as soon as they're indexed."} />
        ) : (
          <div className="bw-table-wrap" tabIndex={0} role="region" aria-labelledby="ledger-cap">
            <table className="bw-table">
              <caption id="ledger-cap" className="bw-sr">
                Agent payments, holds and on-chain policy decisions ({filtered.length} rows)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Agent</th>
                  <th scope="col">Seller</th>
                  <th scope="col" className="bw-num">
                    Amount
                  </th>
                  <th scope="col">Decision</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Proof</th>
                </tr>
              </thead>
              <tbody ref={body}>
                {filtered.slice(0, shown).map((r) => (
                  <tr key={r.id}>
                    <td data-label="Time">
                      <span className="bw-cell-main">{new Date(r.timestamp * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                      <span className="bw-cell-sub">L#{r.ledgerSeq}</span>
                    </td>
                    <td data-label="Agent">
                      <span className="bw-cell-main">{isAgentRow(r) ? r.agentName : "Owner"}</span>
                      <span className="bw-cell-sub">{r.paymentMethod}</span>
                    </td>
                    <td data-label="Seller">{r.sellerDisplayName}</td>
                    <td data-label="Amount" className="bw-num">
                      <b>{fmtUsdc(usdc(r.amountUsdc))}</b> <small>USDC</small>
                    </td>
                    <td data-label="Decision">
                      <Pill status={r.decision} />
                    </td>
                    <td data-label="Reason">
                      <span className="bw-cell-main">{r.reason}</span>
                      <span className="bw-cell-sub">
                        {r.holdId !== null ? `Hold #${r.holdId} · ` : ""}policy v{r.policyVersion}
                      </span>
                    </td>
                    <td data-label="Proof">
                      <a className="bw-proof" href={r.explorerUrl} target="_blank" rel="noreferrer">
                        {r.decision === "Rejected" ? "Event" : `${r.txHash.slice(0, 8)}…`} <ArrowUpRight size={12} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > shown && (
          <div className="bw-more">
            <button className="bw-btn bw-btn-lg" onClick={() => setShown((n) => n + PAGE)}>
              Show {Math.min(PAGE, filtered.length - shown)} more · {filtered.length - shown} left
            </button>
          </div>
        )}
      </section>
    </>
  );
}
