"use client";

import { useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import {
  Area,
  Bar,
  BarChart,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type { AgentBudget, SellerRow, Slice, SpendPoint } from "./derive";
import { fmtUsdc } from "./derive";
import { prefersReducedMotion } from "./motion";
import { resolveColor, useChart } from "./theme";

const AXIS = { fontSize: 12, fontFamily: "inherit" };
const ANIM = { animationDuration: 1200, animationEasing: "ease-out" as const };
const usdTick = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : v >= 10 ? `${Math.round(v)}` : `${Math.round(v * 100) / 100}`);

/** Axis top as 4 equal "nice" steps (1/2/2.5/5 × 10^n), so every tick is a round number. */
function niceTop(max: number) {
  if (max <= 0) return 1;
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw) ?? 10;
  return 4 * m * p;
}
const ticksFor = (top: number) => [0, top / 4, top / 2, (top * 3) / 4, top];
const shortName = (n: string) => (n.length > 11 ? n.split(" ")[0].slice(0, 11) : n);

function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="bw-empty" role="status">
      <span className="bw-empty-ring" aria-hidden />
      <p className="bw-empty-title">{title}</p>
      <p className="bw-empty-hint">{hint}</p>
    </div>
  );
}

/* ----------------------------------- Tooltip -------------------------------- */
type Row = { name?: string; fill?: string };
function Tip({ active, payload, label, unit = " USDC", counts }: Partial<TooltipContentProps<number, string>> & { unit?: string; counts?: boolean }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as Row & Record<string, number>;
  return (
    <div className="bw-tip">
      <p className="bw-tip-title">{row?.name ?? label}</p>
      {payload.map((p) => {
        const key = String(p.dataKey);
        const n = counts ? row?.[`${key}N`] : undefined;
        return (
          <p key={key} className="bw-tip-row">
            <span className="bw-tip-key" style={{ background: (p.color as string) || row?.fill }} />
            <span className="bw-tip-name">{p.name}</span>
            <b>
              {fmtUsdc(Number(p.value))}
              {unit}
              {n !== undefined && <span className="bw-tip-n"> · {n}</span>}
            </b>
          </p>
        );
      })}
    </div>
  );
}

/* ------------------------------- Spend activity ----------------------------- */
type Metric = "volume" | "count";

export function SpendChart({ data, loading }: { data: SpendPoint[]; loading: boolean }) {
  const t = useChart();
  const [metric, setMetric] = useState<Metric>("volume");
  const [show, setShow] = useState({ settled: true, rejected: true });
  const wrap = useRef<HTMLDivElement>(null);

  const keys = metric === "volume" ? { s: "settled", r: "rejected" } : { s: "settledN", r: "rejectedN" };
  const max = Math.max(0, ...data.map((d) => Math.max(show.settled ? (d as never)[keys.s] : 0, show.rejected ? (d as never)[keys.r] : 0)));
  const top = metric === "count" ? Math.max(4, Math.ceil(niceTop(max))) : niceTop(max);
  const hasData = data.some((d) => d.settledN + d.rejectedN > 0);

  const switchMetric = (m: Metric) => {
    if (m === metric) return;
    if (wrap.current && !prefersReducedMotion())
      gsap.fromTo(wrap.current, { opacity: 0.2, y: 8, filter: "blur(4px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.7, ease: "expo.out" });
    setMetric(m);
  };

  return (
    <section className="bw-card bw-users" data-intro="card" data-fx="glow" aria-labelledby="spend-h">
      <div className="bw-users-head">
        <div className="bw-tabs" role="tablist" aria-label="Metric">
          {(
            [
              ["volume", "Spend volume"],
              ["count", "Payments"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" id={id === metric ? "spend-h" : undefined} aria-selected={id === metric} onClick={() => switchMetric(id)}>
              {label}
            </button>
          ))}
        </div>
        <span className="bw-vsep" aria-hidden />
        <div className="bw-legend" aria-label="Series">
          <button aria-pressed={show.settled} onClick={() => setShow((s) => ({ ...s, settled: !s.settled }))}>
            <span className="bw-legend-dot" style={{ background: t.ink }} /> Settled
          </button>
          <button aria-pressed={show.rejected} onClick={() => setShow((s) => ({ ...s, rejected: !s.rejected }))}>
            <span className="bw-legend-dot" style={{ background: t.dashed }} /> Rejected
          </button>
        </div>
      </div>

      <div className="bw-users-plot" ref={wrap} data-loading={loading || undefined}>
        {!hasData && !loading && <Empty title="No agent payments in this range" hint="Run an agent with kw.fetch() or widen the range." />}
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
            <defs>
              <linearGradient id="bw-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={t.areaTop} />
                <stop offset="100%" stopColor={t.areaTop} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={18} tickLine={false} axisLine={false} tick={{ ...AXIS, fill: t.ink2 }} tickMargin={14} padding={{ left: 16, right: 20 }} />
            <YAxis
              domain={[0, top]}
              ticks={metric === "count" ? undefined : ticksFor(top)}
              allowDecimals={metric !== "count"}
              tickFormatter={usdTick}
              tickLine={false}
              axisLine={false}
              tick={{ ...AXIS, fill: t.ink2 }}
              width={44}
            />
            {hasData && (
              <Tooltip
                content={<Tip unit={metric === "volume" ? " USDC" : ""} counts={metric === "volume"} />}
                cursor={{ stroke: t.ink2, strokeWidth: 1, strokeDasharray: "3 4" }}
                wrapperStyle={{ outline: "none" }}
              />
            )}
            {show.rejected && (
              <Line
                key={`r-${metric}`}
                type="monotone"
                dataKey={keys.r}
                name="Rejected"
                stroke={t.dashed}
                strokeWidth={2}
                strokeDasharray="4 4"
                dot={false}
                activeDot={{ r: 5, stroke: t.surface, strokeWidth: 2, fill: t.dashed }}
                {...ANIM}
              />
            )}
            {show.settled && (
              <Area
                key={`s-${metric}`}
                type="monotone"
                dataKey={keys.s}
                name="Settled"
                stroke={t.ink}
                strokeWidth={2.5}
                fill="url(#bw-area)"
                activeDot={{ r: 5, stroke: t.surface, strokeWidth: 2, fill: t.ink }}
                {...ANIM}
                animationDuration={1600}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

/* ------------------------------- Spend by seller ---------------------------- */
export function SellerSpend({ rows, loading }: { rows: SellerRow[]; loading: boolean }) {
  const t = useChart();
  const root = useRef<HTMLElement>(null);
  const max = Math.max(0.0001, ...rows.map((r) => r.total));
  const [hover, setHover] = useState<string | null>(null);
  const sig = rows.map((r) => `${r.address}:${r.total}`).join("|");

  useGSAP(
    () => {
      if (prefersReducedMotion() || !rows.length) return;
      gsap.from(".bw-seg", { scaleX: 0, transformOrigin: "left center", duration: 1.1, ease: "expo.out", stagger: 0.05, delay: 0.2 });
    },
    { scope: root, dependencies: [sig] },
  );

  return (
    <section className="bw-card bw-web" ref={root} data-intro="card" data-fx="glow" aria-labelledby="seller-h">
      <h2 id="seller-h" className="bw-card-title">Spend by Seller</h2>
      <ul className="bw-seg-legend" aria-label="Segments">
        <li><span style={{ background: t.seg[0] }} />Auto</li>
        <li><span style={{ background: t.seg[1] }} />Held</li>
        <li><span style={{ background: t.seg[2] }} />Blocked</li>
      </ul>
      {!rows.length && !loading ? (
        <Empty title="No sellers yet" hint="Paid x402 calls appear here." />
      ) : (
        <ul className="bw-web-list">
          {rows.map((r) => {
            const len = 0.18 + 0.82 * (r.total / max);
            const parts = [r.auto, r.approved, r.rejected];
            const label = `${r.seller}: ${fmtUsdc(r.total)} USDC across ${r.count} payment${r.count === 1 ? "" : "s"} (auto ${fmtUsdc(r.auto)}, approved ${fmtUsdc(r.approved)}, rejected ${fmtUsdc(r.rejected)})`;
            return (
              <li
                key={r.address}
                tabIndex={0}
                aria-label={label}
                title={label}
                data-dim={hover && hover !== r.address ? true : undefined}
                onPointerEnter={() => setHover(r.address)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(r.address)}
                onBlur={() => setHover(null)}
              >
                <span className="bw-web-name">{r.seller}</span>
                <span className="bw-web-bar" style={{ width: `${len * 100}%` }} aria-hidden>
                  {parts.map((v, i) =>
                    v > 0 ? <span key={i} className="bw-seg" style={{ background: t.seg[i], flex: Math.max(v / r.total, 0.12) }} /> : null,
                  )}
                </span>
                <span className="bw-web-val" aria-hidden>
                  ${fmtUsdc(r.total)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------- Agent budgets ----------------------------- */
export function AgentBudgetChart({ data, loading }: { data: AgentBudget[]; loading: boolean }) {
  const t = useChart();
  const [hi, setHi] = useState<number | null>(null);
  const rows = useMemo(() => data.map((d) => ({ ...d, fill: resolveColor(d.color, t) })), [data, t]);
  const top = niceTop(Math.max(0, ...rows.map((r) => r.spent + r.reserved + r.remaining)));
  const dim = (i: number) => (hi === null || hi === i ? 1 : 0.28);

  return (
    <section className="bw-card bw-device" data-intro="card" data-fx="glow" aria-labelledby="budget-h">
      <div className="bw-card-head">
        <h2 id="budget-h" className="bw-card-title">Agent Budgets Today</h2>
        <ul className="bw-seg-legend" aria-label="Segments">
          <li><span style={{ background: t.ink }} />Spent</li>
          <li><span style={{ background: t.ink, opacity: 0.4 }} />Reserved</li>
          <li><span style={{ background: t.track }} />Remaining</li>
        </ul>
      </div>
      <div className="bw-device-plot">
        {!rows.length && !loading ? (
          <Empty title="No agents registered" hint="Register an agent in the console to give it a budget." />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 10, right: 0, bottom: 0, left: -8 }} onMouseLeave={() => setHi(null)} barCategoryGap="28%">
              <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} tickFormatter={shortName} tick={{ ...AXIS, fill: t.ink2 }} tickMargin={10} />
              <YAxis domain={[0, top]} ticks={ticksFor(top)} tickFormatter={usdTick} tickLine={false} axisLine={false} tick={{ ...AXIS, fill: t.ink2 }} width={44} />
              <Tooltip content={<Tip />} cursor={false} wrapperStyle={{ outline: "none" }} />
              <Bar dataKey="spent" name="Spent" stackId="b" maxBarSize={32} radius={[0, 0, 8, 8]} {...ANIM} onMouseEnter={(_, i) => setHi(i)}>
                {rows.map((d, i) => (
                  <Cell key={d.key} fill={d.fill} fillOpacity={dim(i)} style={{ transition: "fill-opacity .35s" }} />
                ))}
              </Bar>
              <Bar dataKey="reserved" name="Reserved" stackId="b" maxBarSize={32} {...ANIM} onMouseEnter={(_, i) => setHi(i)}>
                {rows.map((d, i) => (
                  <Cell key={d.key} fill={d.fill} fillOpacity={0.45 * dim(i)} style={{ transition: "fill-opacity .35s" }} />
                ))}
              </Bar>
              <Bar dataKey="remaining" name="Remaining" stackId="b" maxBarSize={32} radius={[8, 8, 8, 8]} {...ANIM} onMouseEnter={(_, i) => setHi(i)}>
                {rows.map((d, i) => (
                  <Cell key={d.key} fill={t.track} fillOpacity={dim(i)} style={{ transition: "fill-opacity .35s" }} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

/* ------------------------------- Decision mix ------------------------------- */
export function DecisionDonut({ data, loading }: { data: Slice[]; loading: boolean }) {
  const t = useChart();
  const [hi, setHi] = useState<number | null>(null);
  const rows = useMemo(() => data.map((d) => ({ ...d, fill: resolveColor(d.color, t) })), [data, t]);
  const total = rows.reduce((s, r) => s + r.value, 0);
  const focus = hi === null ? null : rows[hi];
  const pct = (v: number) => (total ? `${((v / total) * 100).toFixed(1)}%` : "0%");
  const approvedPct = total ? rows.filter((r) => r.name === "Auto-approved" || r.name === "Owner approved").reduce((s, r) => s + r.value, 0) / total : 0;

  return (
    <section className="bw-card bw-loc" data-intro="card" data-fx="glow" aria-labelledby="dec-h">
      <h2 id="dec-h" className="bw-card-title">Policy Decisions</h2>
      {!rows.length && !loading ? (
        <Empty title="No decisions yet" hint="Every settled or rejected payment is classified here." />
      ) : (
        <div className="bw-loc-body">
          <div className="bw-donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={rows}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="58%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={rows.length > 1 ? 3 : 0}
                  cornerRadius={8}
                  stroke="none"
                  onMouseEnter={(_, i) => setHi(i)}
                  onMouseLeave={() => setHi(null)}
                  animationDuration={1400}
                  animationEasing="ease-out"
                >
                  {rows.map((d, i) => (
                    <Cell key={d.name} fill={d.fill} fillOpacity={hi === null || hi === i ? 1 : 0.25} style={{ transition: "fill-opacity .35s", outline: "none" }} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="bw-donut-center" aria-live="polite">
              <b>{focus ? pct(focus.value) : `${Math.round(approvedPct * 100)}%`}</b>
              <span>{focus ? focus.name : "settled"}</span>
            </div>
          </div>
          <ul className="bw-loc-legend">
            {rows.map((d, i) => (
              <li
                key={d.name}
                tabIndex={0}
                aria-label={`${d.name}: ${d.value} payments, ${pct(d.value)}, ${fmtUsdc(d.amount)} USDC`}
                data-dim={hi !== null && hi !== i ? true : undefined}
                onPointerEnter={() => setHi(i)}
                onPointerLeave={() => setHi(null)}
                onFocus={() => setHi(i)}
                onBlur={() => setHi(null)}
              >
                <span className="bw-legend-dot" style={{ background: d.fill }} />
                <span className="bw-loc-name">{d.name}</span>
                <span className="bw-loc-val">{pct(d.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
