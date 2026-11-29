"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, Key, MagnifyingGlass, NotePencil, Pause, Play, Plus, Prohibit, SidebarSimple } from "@phosphor-icons/react";
import type { DashboardAgent } from "@/lib/api";
import { agentColor, fmtUsdc, nowSecs, shortAddr, timeAgo, usdc } from "../derive";
import { ExposurePlanner, exposure } from "../ExposurePlanner";
import { useKW, useKwData } from "../KwContext";
import { ROUTES } from "../Sidebar";
import { resolveColor, useChart } from "../theme";
import { BudgetBar, CopyButton, Dialog, EmptyState, Field, PageHead, Pill, Segmented } from "../ui";
import { StatusBanners } from "./StatusBanners";

type StatusFilter = "all" | "Active" | "Paused" | "inactive";

export function AgentsView() {
  const { o, agents, loading } = useKwData();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [detail, setDetail] = useState<string | null>(null);
  const [editing, setEditing] = useState<DashboardAgent | null>(null);
  const [revoking, setRevoking] = useState<DashboardAgent | null>(null);

  // /agents?agent=G... opens that agent's detail sheet (from ⌘K, approvals, right panel).
  useEffect(() => {
    const a = params.get("agent");
    if (a) setDetail(a);
  }, [params]);

  const closeDetail = () => {
    setDetail(null);
    if (params.get("agent")) router.replace(ROUTES.agents, { scroll: false });
  };

  const counts = {
    all: agents.length,
    Active: agents.filter((a) => a.status === "Active").length,
    Paused: agents.filter((a) => a.status === "Paused").length,
    inactive: agents.filter((a) => a.status === "Revoked" || a.status === "Expired").length,
  };

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return agents.filter((a) => {
      if (status === "inactive" ? !(a.status === "Revoked" || a.status === "Expired") : status !== "all" && a.status !== status) return false;
      return !s || `${a.name} ${a.purpose} ${a.agentPublicKey}`.toLowerCase().includes(s);
    });
  }, [agents, q, status]);

  const detailAgent = agents.find((a) => a.agentPublicKey === detail) ?? null;

  return (
    <>
      <StatusBanners />
      <PageHead title="Agents" sub="Each agent holds only a scoped ed25519 key with 0 XLM. Its budget, auto-approve limit and seller allowlist live on-chain.">
        <Link className="bw-btn bw-btn-lg" data-variant="primary" href={ROUTES.register}>
          <Plus size={16} weight="bold" /> Register agent
        </Link>
      </PageHead>

      <ExposurePlanner agents={agents} balanceUsdc={o?.walletBalanceUsdc ?? "0"} />

      <div className="bw-toolbar" data-enter>
        <label className="bw-input-icon">
          <MagnifyingGlass size={16} aria-hidden />
          <input className="bw-input" type="search" placeholder="Search agents…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search agents" />
        </label>
        <Segmented
          label="Filter by status"
          value={status}
          onChange={setStatus}
          options={[
            { id: "all", label: "All", count: counts.all },
            { id: "Active", label: "Active", count: counts.Active },
            { id: "Paused", label: "Paused", count: counts.Paused },
            { id: "inactive", label: "Revoked", count: counts.inactive },
          ]}
        />
      </div>

      {list.length === 0 ? (
        <section className="bw-card" data-enter>
          <EmptyState
            title={loading ? "Loading agents…" : agents.length ? "No agents match" : "No agents registered yet"}
            hint={loading ? undefined : agents.length ? "Try another search or status." : "Generate a key with `npx @kryptwarden/sdk keygen`, then sign its first spending policy."}
          >
            {!loading && !agents.length && (
              <Link className="bw-btn" data-variant="primary" href={ROUTES.register}>
                Register your first agent
              </Link>
            )}
          </EmptyState>
        </section>
      ) : (
        <ul className="bw-agent-grid">
          {list.map((a) => (
            <AgentCard key={a.agentPublicKey} agent={a} agents={agents} onDetail={() => setDetail(a.agentPublicKey)} onEdit={() => setEditing(a)} onRevoke={() => setRevoking(a)} />
          ))}
        </ul>
      )}

      <AgentSheet agent={detailAgent} agents={agents} onClose={closeDetail} onEdit={(a) => (closeDetail(), setEditing(a))} />
      <EditPolicyDialog agent={editing} onClose={() => setEditing(null)} />
      <RevokeDialog agent={revoking} onClose={() => setRevoking(null)} />
    </>
  );
}

function AgentCard({ agent: a, agents, onDetail, onEdit, onRevoke }: { agent: DashboardAgent; agents: DashboardAgent[]; onDetail: () => void; onEdit: () => void; onRevoke: () => void }) {
  const kw = useKW();
  const t = useChart();
  const color = resolveColor(agentColor(agents, a.agentPublicKey), t);
  const live = a.status === "Active" || a.status === "Paused";
  const days = Math.max(0, Math.ceil((a.expiresAt - nowSecs()) / 86_400));
  const toggling = kw.busy === `agent-${a.agentPublicKey}`;

  return (
    <li className="bw-card bw-agentcard" data-fx="glow" data-status={a.status}>
      <div className="bw-agentcard-head">
        <span className="bw-agent-avatar bw-agent-avatar-lg" style={{ background: color }} aria-hidden>
          {a.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="bw-agentcard-id">
          <h2>{a.name}</h2>
          <p>{a.purpose || "No purpose set"}</p>
        </div>
        <Pill status={a.status} />
      </div>

      <p className="bw-keyrow">
        <Key size={14} aria-hidden />
        <code title={a.agentPublicKey}>{shortAddr(a.agentPublicKey, 8, 6)}</code>
        <CopyButton text={a.agentPublicKey} label="Copy agent public key" />
        <span className="bw-chip">Policy v{a.policyVersion}</span>
      </p>

      <div className="bw-agentcard-budget">
        <div className="bw-agentcard-budget-row">
          <span>
            <b>{fmtUsdc(usdc(a.spentTodayUsdc))}</b> spent
            {usdc(a.reservedHoldsUsdc) > 0 && (
              <>
                {" "}
                · <b>{fmtUsdc(usdc(a.reservedHoldsUsdc))}</b> held
              </>
            )}
          </span>
          <span>
            {fmtUsdc(usdc(a.remainingBudgetUsdc))} / {fmtUsdc(usdc(a.dailyBudgetUsdc))} left
          </span>
        </div>
        <BudgetBar spent={usdc(a.spentTodayUsdc)} held={usdc(a.reservedHoldsUsdc)} budget={usdc(a.dailyBudgetUsdc)} color={color} />
      </div>

      <dl className="bw-facts">
        <div>
          <dt>Auto-approve</dt>
          <dd>≤ {fmtUsdc(usdc(a.autoApproveLimitUsdc))}</dd>
        </div>
        <div>
          <dt>Hold timeout</dt>
          <dd>{Math.round(a.approvalTimeoutSecs / 60)} min</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>{a.isExpired ? "Expired" : `${days} d`}</dd>
        </div>
      </dl>

      <ul className="bw-chips" aria-label="Allowed sellers">
        {a.allowedSellers.map((s) => (
          <li key={s.address} className="bw-chip" title={s.address}>
            {s.displayName}
          </li>
        ))}
      </ul>

      <div className="bw-agentcard-actions">
        <button className="bw-btn" onClick={onDetail}>
          <SidebarSimple size={14} /> Details
        </button>
        {live && (
          <>
            <button className="bw-btn" onClick={onEdit}>
              <NotePencil size={14} /> Edit policy
            </button>
            <button className="bw-btn" onClick={() => void kw.toggleAgent(a)} disabled={!!kw.busy} aria-busy={toggling}>
              {a.status === "Paused" ? <Play size={14} weight="fill" /> : <Pause size={14} weight="fill" />}
              {toggling ? "Signing…" : a.status === "Paused" ? "Resume" : "Pause"}
            </button>
            <button className="bw-btn bw-btn-ghost-danger" onClick={onRevoke}>
              <Prohibit size={14} /> Revoke
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function AgentSheet({ agent: a, agents, onClose, onEdit }: { agent: DashboardAgent | null; agents: DashboardAgent[]; onClose: () => void; onEdit: (a: DashboardAgent) => void }) {
  const { rows } = useKwData();
  const t = useChart();
  if (!a) return null;
  const history = rows.filter((r) => r.agentPublicKey === a.agentPublicKey).slice(0, 10);
  const color = resolveColor(agentColor(agents, a.agentPublicKey), t);
  const live = a.status === "Active" || a.status === "Paused";

  return (
    <Dialog open variant="sheet" width={460} onClose={onClose} title={a.name} subtitle={a.purpose || undefined}>
      <div className="bw-sheet-body">
        <div className="bw-sheet-status">
          <Pill status={a.status} />
          <span className="bw-chip">Policy v{a.policyVersion}</span>
          <span className="bw-chip">Expires {new Date(a.expiresAt * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
        </div>

        <div className="bw-sheet-block">
          <p className="bw-sheet-label">Agent public key</p>
          <p className="bw-keyrow bw-keyrow-full">
            <code>{a.agentPublicKey}</code>
            <CopyButton text={a.agentPublicKey} label="Copy agent public key" />
          </p>
        </div>

        <div className="bw-sheet-block">
          <p className="bw-sheet-label">Today</p>
          <BudgetBar spent={usdc(a.spentTodayUsdc)} held={usdc(a.reservedHoldsUsdc)} budget={usdc(a.dailyBudgetUsdc)} color={color} />
          <dl className="bw-facts bw-facts-4">
            <div>
              <dt>Spent</dt>
              <dd>{fmtUsdc(usdc(a.spentTodayUsdc))}</dd>
            </div>
            <div>
              <dt>Held</dt>
              <dd>{fmtUsdc(usdc(a.reservedHoldsUsdc))}</dd>
            </div>
            <div>
              <dt>Left</dt>
              <dd>{fmtUsdc(usdc(a.remainingBudgetUsdc))}</dd>
            </div>
            <div>
              <dt>Cap</dt>
              <dd>{fmtUsdc(usdc(a.dailyBudgetUsdc))}</dd>
            </div>
          </dl>
        </div>

        <div className="bw-sheet-block">
          <p className="bw-sheet-label">Allowed sellers</p>
          {a.allowedSellers.length === 0 && <p className="bw-rail-empty">None indexed for this agent.</p>}
          <ul className="bw-seller-list">
            {a.allowedSellers.map((s) => (
              <li key={s.address}>
                <span>{s.displayName}</span>
                <code>{shortAddr(s.address, 6, 6)}</code>
                <CopyButton text={s.address} label={`Copy ${s.displayName} address`} />
              </li>
            ))}
          </ul>
        </div>

        <div className="bw-sheet-block">
          <div className="bw-sheet-row">
            <p className="bw-sheet-label">Recent activity</p>
            <Link className="bw-link" href={`${ROUTES.ledger}?agent=${a.agentPublicKey}`}>
              Open in ledger <ArrowUpRight size={12} />
            </Link>
          </div>
          {history.length === 0 ? (
            <p className="bw-rail-empty">No payments from this agent yet.</p>
          ) : (
            <ul className="bw-history">
              {history.map((r) => (
                <li key={r.id}>
                  <Pill status={r.decision} />
                  <span className="bw-history-main">
                    <b>{fmtUsdc(usdc(r.amountUsdc))} USDC</b> → {r.sellerDisplayName}
                    <small>
                      {timeAgo(r.timestamp)} · {r.reason}
                    </small>
                  </span>
                  <a href={r.explorerUrl} target="_blank" rel="noreferrer" aria-label="View transaction on Stellar Expert">
                    <ArrowUpRight size={14} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {live && (
        <div className="bw-dialog-actions">
          <button className="bw-btn bw-btn-lg" onClick={() => onEdit(a)}>
            <NotePencil size={14} /> Edit policy
          </button>
        </div>
      )}
    </Dialog>
  );
}

function EditPolicyDialog({ agent: a, onClose }: { agent: DashboardAgent | null; onClose: () => void }) {
  const kw = useKW();
  const { o, agents } = useKwData();
  const [budget, setBudget] = useState("");
  const [limit, setLimit] = useState("");

  useEffect(() => {
    if (a) {
      setBudget(a.dailyBudgetUsdc);
      setLimit(a.autoApproveLimitUsdc);
    }
  }, [a]);

  if (!a) return null;
  const b = Number.parseFloat(budget);
  const l = Number.parseFloat(limit);
  const budgetErr = !Number.isFinite(b) || b <= 0 ? "Daily budget must be greater than 0.00 USDC." : "";
  const limitErr = !Number.isFinite(l) || l < 0 || (!budgetErr && l > b) ? "Auto-approve limit must be between 0.00 and the daily budget." : "";
  const before = exposure(agents, o?.walletBalanceUsdc ?? "0");
  const after = exposure(agents, o?.walletBalanceUsdc ?? "0", a.status === "Active" && !budgetErr ? { budget: b, auto: l || 0, replace: a.agentPublicKey } : undefined);
  const busy = kw.busy === `policy-${a.agentPublicKey}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (budgetErr || limitErr) return;
    const r = await kw.updatePolicy(a, budget.trim(), limit.trim());
    if (r.ok) onClose();
  };

  return (
    <Dialog open onClose={onClose} title={`Edit policy — ${a.name}`} subtitle="Requires your owner wallet signature and bumps the on-chain policy version. Sellers, timeout and expiry stay the same.">
      <form onSubmit={submit} className="bw-form" noValidate>
        <div className="bw-form-2">
          <Field label="Daily budget (USDC)" htmlFor="edit-budget" error={budgetErr}>
            <input id="edit-budget" className="bw-input" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} aria-invalid={!!budgetErr} aria-describedby="edit-budget-help" />
          </Field>
          <Field label="Auto-approve up to (USDC)" htmlFor="edit-limit" error={limitErr} hint="Above this, payments wait for you.">
            <input id="edit-limit" className="bw-input" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={!!limitErr} aria-describedby="edit-limit-help" />
          </Field>
        </div>
        <dl className="bw-delta">
          <div>
            <dt>Max daily exposure</dt>
            <dd>
              {fmtUsdc(before.max)} → <b>{fmtUsdc(after.max)}</b> USDC
            </dd>
          </div>
          <div>
            <dt>Spendable without you</dt>
            <dd>
              {fmtUsdc(before.unattended)} → <b>{fmtUsdc(after.unattended)}</b> USDC
            </dd>
          </div>
        </dl>
        <div className="bw-dialog-actions">
          <button type="button" className="bw-btn bw-btn-lg" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="bw-btn bw-btn-lg" data-variant="primary" disabled={!!budgetErr || !!limitErr || !!kw.busy} aria-busy={busy}>
            {busy ? "Awaiting signature…" : "Sign policy update"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function RevokeDialog({ agent: a, onClose }: { agent: DashboardAgent | null; onClose: () => void }) {
  const kw = useKW();
  if (!a) return null;
  const busy = kw.busy === `revoke-${a.agentPublicKey}`;
  return (
    <Dialog open role="alertdialog" onClose={onClose} title={`Revoke ${a.name}?`} subtitle="This is permanent. The agent's ed25519 key is blocked inside __check_auth and any pending holds are cancelled, releasing reserved USDC back to your wallet.">
      <dl className="bw-kill-facts">
        <div>
          <dt>Agent key</dt>
          <dd>{shortAddr(a.agentPublicKey)}</dd>
        </div>
        <div>
          <dt>Held now</dt>
          <dd>{fmtUsdc(usdc(a.reservedHoldsUsdc))} USDC</dd>
        </div>
        <div>
          <dt>Spent today</dt>
          <dd>{fmtUsdc(usdc(a.spentTodayUsdc))} USDC</dd>
        </div>
      </dl>
      <div className="bw-dialog-actions">
        <button className="bw-btn bw-btn-lg" onClick={onClose} data-autofocus>
          Keep agent
        </button>
        <button
          className="bw-btn bw-btn-lg"
          data-variant="danger"
          disabled={!!kw.busy}
          aria-busy={busy}
          onClick={async () => {
            const r = await kw.revokeAgent(a);
            if (r.ok) onClose();
          }}
        >
          {busy ? "Awaiting signature…" : "Sign revoke"}
        </button>
      </div>
    </Dialog>
  );
}
