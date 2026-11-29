"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight, CaretDown, Check, Warning, X } from "@phosphor-icons/react";
import { STELLAR_CONFIG } from "@/lib/stellar";
import { INDEXER_API_URL } from "@/lib/api";
import { AgentBudgetChart, DecisionDonut, SellerSpend, SpendChart } from "./Charts";
import { CommandPalette, type Cmd } from "./CommandPalette";
import { RANGES, activityFeed, agentBudgets, bySeller, decisionMix, fmtUsdc, inRange, kpis, shortAddr, spendSeries, usdc, type Range } from "./derive";
import { Counter, SplitChars, prefersReducedMotion, useCardFx } from "./motion";
import { RightRail } from "./RightRail";
import { KwMark, Sidebar, consoleHref, type ConsoleTab } from "./Sidebar";
import { ThemeCtx, type ThemeName } from "./theme";
import { Topbar } from "./Topbar";
import { useKryptWarden } from "./useKryptWarden";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const THEME_KEY = "bw-theme";
const INTRO_KEY = "bw-intro-seen";
const LG = "(min-width: 1024px)";
const XL = "(min-width: 1280px)";

const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

export default function OverviewDashboard() {
  const root = useRef<HTMLDivElement>(null);
  const kw = useKryptWarden();
  const o = kw.overview.data;
  const rows = useMemo(() => kw.ledger.data ?? o?.recentPayments ?? [], [kw.ledger.data, o?.recentPayments]);

  const [theme, setTheme] = useState<ThemeName>("light");
  const [sideOpen, setSideOpen] = useState(true);
  const [railOpen, setRailOpen] = useState(true);
  const [isLg, setIsLg] = useState(true);
  const [isXl, setIsXl] = useState(true);
  const [range, setRange] = useState<Range>("7d");
  const [rangeOpen, setRangeOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [killOpen, setKillOpen] = useState(false);
  const [booting, setBooting] = useState(true);

  /* ---------- derived view models ---------- */
  const view = useMemo(() => {
    const ranged = inRange(rows, range);
    return {
      kpis: o ? kpis(o) : null,
      series: spendSeries(rows, range),
      sellers: bySeller(ranged),
      budgets: o ? agentBudgets(o.agents) : [],
      mix: decisionMix(ranged),
      activity: activityFeed(rows),
    };
  }, [o, rows, range]);

  const pending = o?.pendingApprovalsCount ?? 0;
  const loading = kw.overview.isLoading;
  const offline = kw.overview.isError && !o;

  /* ---------- theme + responsive bootstrap ---------- */
  useEffect(() => {
    const saved = store.get(THEME_KEY) as ThemeName | null;
    setTheme(saved ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    const lg = window.matchMedia(LG);
    const xl = window.matchMedia(XL);
    const sync = () => {
      setIsLg(lg.matches);
      setIsXl(xl.matches);
      setSideOpen(lg.matches);
      setRailOpen(xl.matches);
    };
    sync();
    lg.addEventListener("change", sync);
    xl.addEventListener("change", sync);
    return () => {
      lg.removeEventListener("change", sync);
      xl.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.bwTheme = theme;
    return () => {
      delete document.documentElement.dataset.bwTheme;
    };
  }, [theme]);

  // Tab title shows pending approvals, like an inbox.
  useEffect(() => {
    document.title = `${pending > 0 ? `(${pending}) ` : ""}Overview · KryptWarden`;
  }, [pending]);

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, [contenteditable]");
      if ((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setCmdOpen((x) => !x);
      }
      if (e.key === "Escape") {
        setRangeOpen(false);
        setKillOpen(false);
        if (!isLg) setSideOpen(false);
        if (!isXl) setRailOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isLg, isXl]);

  /* ---------- intro choreography ---------- */
  useGSAP(
    () => {
      const reduce = prefersReducedMotion();
      const firstVisit = (() => {
        try {
          return !window.sessionStorage.getItem(INTRO_KEY);
        } catch {
          return false;
        }
      })();
      setBooting(false);
      if (reduce) {
        gsap.set(".bw-curtain", { display: "none" });
        return;
      }
      const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
      if (firstVisit) {
        try {
          window.sessionStorage.setItem(INTRO_KEY, "1");
        } catch {}
        tl.from(".bw-curtain-mark", { scale: 0.4, opacity: 0, rotate: -40, duration: 0.9 })
          .from(".bw-curtain .bw-char", { yPercent: 110, stagger: 0.03, duration: 0.8 }, "-=0.6")
          .to(".bw-curtain-inner", { y: -30, opacity: 0, duration: 0.5, ease: "power3.in" }, "+=0.15")
          .to(".bw-curtain", { yPercent: -100, duration: 0.9, ease: "expo.inOut" }, "-=0.2")
          .set(".bw-curtain", { display: "none" });
      } else gsap.set(".bw-curtain", { display: "none" });

      tl.from("[data-intro=side]", { x: -18, opacity: 0, stagger: 0.025, duration: 0.9 }, firstVisit ? "-=0.55" : 0)
        .from("[data-intro=top]", { y: -24, opacity: 0, duration: 0.9 }, "<0.05")
        .from(".bw-title .bw-char", { yPercent: 115, stagger: 0.03, duration: 0.9 }, "<0.1")
        .from(".bw-range", { opacity: 0, x: 12, duration: 0.8 }, "<0.1")
        .from(".bw-kpi", { y: 48, opacity: 0, rotateX: -18, transformPerspective: 900, stagger: 0.08, duration: 1.1 }, "<0.05")
        .from("[data-intro=rail]", { x: 22, opacity: 0, stagger: 0.03, duration: 0.9 }, "<0.1");

      gsap.set("[data-intro=card]", { clipPath: "inset(100% 0% 0% 0% round 16px)", y: 40 });
      tl.add(() => {
        ScrollTrigger.batch("[data-intro=card]", {
          start: "top 94%",
          once: true,
          onEnter: (els) =>
            gsap.to(els, { clipPath: "inset(0% 0% 0% 0% round 16px)", y: 0, duration: 1.25, ease: "expo.out", stagger: 0.12, clearProps: "clipPath,transform" }),
        });
      }, "<0.15");
    },
    { scope: root },
  );

  useCardFx(root);

  // New hold arrives → nudge the bell.
  const prevPending = useRef(0);
  useEffect(() => {
    if (pending > prevPending.current && !prefersReducedMotion())
      gsap.fromTo(".bw-bell svg", { rotate: 0 }, { keyframes: { rotate: [0, -18, 14, -10, 6, 0] }, duration: 0.9, ease: "power2.out", transformOrigin: "50% 10%" });
    prevPending.current = pending;
  }, [pending]);

  /* ---------- actions ---------- */
  const toggleTheme = useCallback(
    (e?: React.MouseEvent) => {
      const next: ThemeName = theme === "light" ? "dark" : "light";
      store.set(THEME_KEY, next);
      const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
      if (!doc.startViewTransition || prefersReducedMotion()) return setTheme(next);
      const x = e?.clientX ?? window.innerWidth - 120;
      const y = e?.clientY ?? 40;
      const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      const vt = doc.startViewTransition(() => flushSync(() => setTheme(next)));
      vt.ready.then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          { duration: 750, easing: "cubic-bezier(.76,0,.24,1)", pseudoElement: "::view-transition-new(root)" },
        );
      });
    },
    [theme],
  );

  const revealRail = useCallback((anchor: string) => {
    setRailOpen(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(anchor);
      el?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
      if (el && !prefersReducedMotion())
        gsap.fromTo(el.querySelectorAll("li, .bw-rail-empty"), { x: 14, opacity: 0.2 }, { x: 0, opacity: 1, stagger: 0.05, duration: 0.6, ease: "expo.out" });
    });
  }, []);

  const go = (tab: ConsoleTab) => window.location.assign(consoleHref(tab, kw.walletId));

  const commands = useMemo<Cmd[]>(() => {
    const holds = (o?.holds ?? []).filter((h) => h.status === "Pending");
    return [
      ...holds.flatMap((h) => [
        { id: `ap-${h.id}`, group: "Pending holds", label: `Approve hold #${h.id}`, hint: `${h.amountUsdc} USDC · ${h.agentName} → ${h.sellerDisplayName}`, run: () => kw.decideHold(h, "approve") },
        { id: `dn-${h.id}`, group: "Pending holds", label: `Deny hold #${h.id}`, hint: `${h.amountUsdc} USDC`, run: () => kw.decideHold(h, "deny") },
      ]),
      { id: "approvals", group: "Actions", label: "Open approvals", run: () => revealRail("bw-approvals") },
      { id: "refresh", group: "Actions", label: "Sync with indexer", run: () => kw.refresh() },
      kw.owner
        ? { id: "disconnect", group: "Actions", label: "Disconnect owner wallet", hint: shortAddr(kw.owner), run: () => kw.disconnect() }
        : { id: "connect", group: "Actions", label: "Connect owner wallet", hint: "Freighter, xBull, Lobstr…", run: () => kw.connect() },
      ...(o ? [{ id: "kill", group: "Actions", label: o.paused ? "Resume all agents (unpause)" : "Pause all agents (kill switch)", run: () => setKillOpen(true) }] : []),
      { id: "theme", group: "Actions", label: `Switch to ${theme === "light" ? "dark" : "light"} theme`, run: () => toggleTheme() },
      ...RANGES.map((r) => ({ id: `range-${r.id}`, group: "Range", label: `Show ${r.label.toLowerCase()}`, run: () => setRange(r.id) })),
      ...(o?.agents ?? []).map((a) => ({
        id: `agent-${a.agentPublicKey}`,
        group: "Agents",
        label: a.name,
        hint: `${a.status} · ${a.remainingBudgetUsdc} USDC left`,
        run: () => go("overview"),
      })),
      { id: "c-inbox", group: "Console", label: "Approvals Inbox", run: () => go("inbox") },
      { id: "c-register", group: "Console", label: "Register agent & policy planner", run: () => go("register") },
      { id: "c-ledger", group: "Console", label: "Spend ledger", run: () => go("ledger") },
      { id: "c-setup", group: "Console", label: "Wallet setup, funding & kill switch", run: () => go("setup") },
      ...(kw.walletId !== STELLAR_CONFIG.demoWalletId
        ? [{ id: "demo", group: "Wallet", label: "Switch to demo wallet", hint: shortAddr(STELLAR_CONFIG.demoWalletId), run: () => kw.setWalletId(STELLAR_CONFIG.demoWalletId) }]
        : []),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o, kw.owner, kw.walletId, theme, toggleTheme, revealRail]);

  /* ---------- menus / dialogs entrance ---------- */
  const menu = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!rangeOpen || !menu.current || prefersReducedMotion()) return;
    gsap.fromTo(menu.current, { opacity: 0, y: -6, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "expo.out" });
    gsap.from(menu.current.children, { opacity: 0, y: -4, stagger: 0.03, duration: 0.3, ease: "power2.out" });
  }, [rangeOpen]);
  useEffect(() => {
    if (!rangeOpen) return;
    const close = (e: PointerEvent) => !(e.target as HTMLElement).closest(".bw-range") && setRangeOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [rangeOpen]);

  const killPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (killOpen && killPanel.current && !prefersReducedMotion())
      gsap.fromTo(killPanel.current, { opacity: 0, y: 16, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: "expo.out" });
  }, [killOpen]);

  const confirmKill = async () => {
    if (!o) return;
    const ok = await kw.toggleWalletPause(o.paused);
    if (ok) setKillOpen(false);
  };

  return (
    <ThemeCtx.Provider value={theme}>
      <div
        ref={root}
        className="bw"
        data-theme={theme}
        data-side={sideOpen ? "open" : "closed"}
        data-rail={railOpen ? "open" : "closed"}
        data-booting={booting || undefined}
      >
        <div className="bw-curtain" aria-hidden>
          <div className="bw-curtain-inner">
            <span className="bw-curtain-mark">
              <KwMark size={56} />
            </span>
            <SplitChars text="KryptWarden" className="bw-curtain-word" />
          </div>
        </div>

        <a href="#bw-main" className="bw-skip">
          Skip to content
        </a>

        <div className="bw-side-wrap">
          <Sidebar
            walletId={kw.walletId}
            paused={o?.paused}
            reconciled={o?.reconciliation.matched}
            pending={pending}
            onClose={() => setSideOpen(false)}
          />
        </div>

        <div
          className="bw-scrim"
          data-show={(!isLg && sideOpen) || (!isXl && railOpen) || undefined}
          onClick={() => {
            if (!isLg) setSideOpen(false);
            if (!isXl) setRailOpen(false);
          }}
        />

        <div className="bw-center">
          <Topbar
            theme={theme}
            pending={pending}
            paused={o?.paused}
            syncing={kw.overview.isFetching || kw.ledger.isFetching}
            owner={kw.owner}
            connecting={kw.busy === "connect"}
            onToggleSidebar={() => setSideOpen((x) => !x)}
            onToggleRail={() => setRailOpen((x) => !x)}
            onTheme={toggleTheme}
            onSearch={() => setCmdOpen(true)}
            onRefresh={() => kw.refresh()}
            onBell={() => revealRail("bw-approvals")}
            onConnect={() => kw.connect()}
            onDisconnect={() => kw.disconnect()}
            onKillSwitch={() => setKillOpen(true)}
          />

          <main id="bw-main" className="bw-main" aria-busy={loading}>
            {o?.paused && (
              <div className="bw-banner" data-kind="warn" role="status">
                <Warning size={18} weight="fill" />
                <p>
                  <b>Wallet is emergency-paused.</b> Every agent payment and hold request is rejected on-chain until you unpause.
                </p>
                <button className="bw-btn" onClick={() => setKillOpen(true)}>
                  Resume
                </button>
              </div>
            )}
            {offline && (
              <div className="bw-banner" data-kind="error" role="alert">
                <Warning size={18} weight="fill" />
                <p>
                  <b>Can&apos;t reach the indexer at {INDEXER_API_URL}.</b> Start it with <code>pnpm dev</code> (port 4022) — this page retries automatically.
                </p>
                <button className="bw-btn" onClick={() => kw.refresh()}>
                  Retry
                </button>
              </div>
            )}

            <div className="bw-main-head">
              <h1 className="bw-title">
                <SplitChars text="Overview" />
              </h1>
              <div className="bw-range">
                <button aria-haspopup="listbox" aria-expanded={rangeOpen} onClick={() => setRangeOpen((x) => !x)}>
                  {RANGES.find((r) => r.id === range)!.short}
                  <CaretDown size={14} style={{ transform: rangeOpen ? "rotate(180deg)" : undefined }} />
                </button>
                {rangeOpen && (
                  <ul ref={menu} role="listbox" aria-label="Chart range">
                    {RANGES.map((r) => (
                      <li key={r.id}>
                        <button
                          role="option"
                          aria-selected={r.id === range}
                          onClick={() => {
                            setRange(r.id);
                            setRangeOpen(false);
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
                  {k.meter !== undefined && (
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
          </main>
        </div>

        <div className="bw-rail-wrap">
          <RightRail
            walletId={kw.walletId}
            holds={o?.holds ?? []}
            agents={o?.agents ?? []}
            activity={view.activity}
            loading={loading}
            busy={kw.busy}
            onDecide={kw.decideHold}
            onToggleAgent={kw.toggleAgent}
            onClose={() => setRailOpen(false)}
          />
        </div>

        <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} commands={commands} />

        {killOpen && o && (
          <div className="bw-cmd-root" role="alertdialog" aria-modal="true" aria-labelledby="kill-h" aria-describedby="kill-d">
            <div className="bw-cmd-backdrop" onClick={() => setKillOpen(false)} />
            <div className="bw-cmd bw-kill" ref={killPanel}>
              <button className="bw-icon-btn bw-kill-x" onClick={() => setKillOpen(false)} aria-label="Cancel">
                <X size={16} />
              </button>
              <h2 id="kill-h">{o.paused ? "Resume all agents?" : "Pause every agent now?"}</h2>
              <p id="kill-d">
                {o.paused
                  ? "Signs `unpause` on your smart wallet. Active agents can settle x402 payments and request holds again within their policies."
                  : "Signs `pause` on your smart wallet (OpenZeppelin Pausable). Every __check_auth transfer and hold request is rejected on-chain until you unpause."}
              </p>
              <dl className="bw-kill-facts">
                <div>
                  <dt>Wallet</dt>
                  <dd>{shortAddr(kw.walletId)}</dd>
                </div>
                <div>
                  <dt>Agents affected</dt>
                  <dd>{o.agents.filter((a) => a.status === "Active" || a.status === "Paused").length}</dd>
                </div>
                <div>
                  <dt>Balance</dt>
                  <dd>{fmtUsdc(usdc(o.walletBalanceUsdc))} USDC</dd>
                </div>
              </dl>
              <div className="bw-kill-actions">
                <button className="bw-btn" onClick={() => setKillOpen(false)}>
                  Cancel
                </button>
                <button className="bw-btn" data-variant={o.paused ? "primary" : "danger"} onClick={confirmKill} disabled={kw.busy === "kill-switch"} aria-busy={kw.busy === "kill-switch"}>
                  {kw.busy === "kill-switch" ? "Waiting for signature…" : kw.owner ? (o.paused ? "Sign unpause" : "Sign pause") : "Connect & sign"}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="bw-toasts" role="status" aria-live="polite">
          {kw.toasts.map((t) => (
            <div key={t.id} className="bw-toast" data-kind={t.kind}>
              <p>{t.message}</p>
              {t.txHash && (
                <a href={`https://stellar.expert/explorer/testnet/tx/${t.txHash}`} target="_blank" rel="noreferrer">
                  View tx <ArrowUpRight size={12} />
                </a>
              )}
              <button className="bw-icon-btn" onClick={() => kw.dismiss(t.id)} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </ThemeCtx.Provider>
  );
}

const SKELETON = [
  { id: "balance", label: "Wallet balance", value: 0, decimals: 2, unit: "USDC", sub: "Syncing…", tone: "a" as const },
  { id: "spent", label: "Spent today", value: 0, decimals: 2, unit: "USDC", sub: "Syncing…", meter: 0, tone: "b" as const },
  { id: "pending", label: "Pending approvals", value: 0, decimals: 0, sub: "Syncing…", tone: "a" as const },
  { id: "agents", label: "Active agents", value: 0, decimals: 0, sub: "Syncing…", tone: "b" as const },
];
