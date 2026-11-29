"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight, X } from "@phosphor-icons/react";
import { STELLAR_CONFIG } from "@/lib/stellar";
import { CommandPalette, type Cmd } from "./CommandPalette";
import { activityFeed, fmtUsdc, shortAddr, usdc } from "./derive";
import { KwProvider, useKW, useKwData } from "./KwContext";
import { SplitChars, prefersReducedMotion } from "./motion";
import { RightRail } from "./RightRail";
import { KwMark, NAV, ROUTES, Sidebar, activeHref } from "./Sidebar";
import { ThemeCtx, type ThemeName } from "./theme";
import { Topbar } from "./Topbar";
import { Dialog } from "./ui";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const THEME_KEY = "bw-theme";
export const INTRO_KEY = "bw-intro-seen";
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

type ShellApi = {
  theme: ThemeName;
  toggleTheme: (e?: React.MouseEvent) => void;
  openCmd: () => void;
  openKill: () => void;
  revealRail: (anchor: string) => void;
};
const ShellCtx = createContext<ShellApi | null>(null);
export const useShell = () => {
  const s = useContext(ShellCtx);
  if (!s) throw new Error("useShell must be used inside <Shell>");
  return s;
};

/** Old console links (/?tab=inbox) → new routes. */
const LEGACY_TABS: Record<string, string> = {
  overview: ROUTES.agents,
  inbox: ROUTES.approvals,
  register: ROUTES.register,
  ledger: ROUTES.ledger,
  setup: ROUTES.wallet,
};

export function Shell({ children }: { children: ReactNode }) {
  return (
    <KwProvider>
      <ShellInner>{children}</ShellInner>
    </KwProvider>
  );
}

function ShellInner({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const kw = useKW();
  const { o, agents, holds, rows, pending } = useKwData();
  const pathname = usePathname();
  const router = useRouter();

  const [theme, setTheme] = useState<ThemeName>("light");
  const [sideOpen, setSideOpen] = useState(true);
  const [railOpen, setRailOpen] = useState(true);
  const [isLg, setIsLg] = useState(true);
  const [isXl, setIsXl] = useState(true);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [killOpen, setKillOpen] = useState(false);
  const [booting, setBooting] = useState(true);

  const pendingCount = o?.pendingApprovalsCount ?? pending.length;
  const activity = useMemo(() => activityFeed(rows), [rows]);

  const crumb = useMemo(() => {
    const href = activeHref(pathname);
    for (const g of NAV) for (const i of g.items) if (i.href === href) return { section: g.group, page: i.label };
    return { section: "Dashboards", page: "Overview" };
  }, [pathname]);

  /* ---------- bootstrap: theme, breakpoints, legacy links ---------- */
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

    const tab = new URLSearchParams(window.location.search).get("tab");
    if (window.location.pathname === "/" && tab && LEGACY_TABS[tab]) router.replace(LEGACY_TABS[tab]);

    return () => {
      lg.removeEventListener("change", sync);
      xl.removeEventListener("change", sync);
    };
  }, [router]);

  useEffect(() => {
    document.documentElement.dataset.bwTheme = theme;
    return () => {
      delete document.documentElement.dataset.bwTheme;
    };
  }, [theme]);

  useEffect(() => {
    document.title = `${pendingCount > 0 ? `(${pendingCount}) ` : ""}${crumb.page} · KryptWarden`;
  }, [pendingCount, crumb.page]);

  // Close drawers after navigating on small screens.
  const closeDrawers = useCallback(() => {
    if (!isLg) setSideOpen(false);
    if (!isXl) setRailOpen(false);
  }, [isLg, isXl]);

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]");
      if ((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setCmdOpen((x) => !x);
      }
      if (e.key === "Escape") closeDrawers();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeDrawers]);

  /* ---------- intro (chrome only; pages animate themselves in PageEnter) ---------- */
  useGSAP(
    () => {
      const firstVisit = (() => {
        try {
          return !window.sessionStorage.getItem(INTRO_KEY);
        } catch {
          return false;
        }
      })();
      setBooting(false);
      if (prefersReducedMotion()) {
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
        .from("[data-intro=rail]", { x: 22, opacity: 0, stagger: 0.03, duration: 0.9 }, "<0.2");
    },
    { scope: root },
  );

  // New hold → nudge the bell.
  const prevPending = useRef(0);
  useEffect(() => {
    if (pendingCount > prevPending.current && !prefersReducedMotion())
      gsap.fromTo(".bw-bell svg", { rotate: 0 }, { keyframes: { rotate: [0, -18, 14, -10, 6, 0] }, duration: 0.9, ease: "power2.out", transformOrigin: "50% 10%" });
    prevPending.current = pendingCount;
  }, [pendingCount]);

  /* ---------- shell actions ---------- */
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

  const shell = useMemo<ShellApi>(
    () => ({ theme, toggleTheme, openCmd: () => setCmdOpen(true), openKill: () => setKillOpen(true), revealRail }),
    [theme, toggleTheme, revealRail],
  );

  /* ---------- ⌘K ---------- */
  const commands = useMemo<Cmd[]>(() => {
    const go = (href: string) => () => router.push(href);
    return [
      ...pending.flatMap((h) => [
        { id: `ap-${h.id}`, group: "Pending holds", label: `Approve hold #${h.id}`, hint: `${h.amountUsdc} USDC · ${h.agentName} → ${h.sellerDisplayName}`, run: () => void kw.decideHold(h, "approve") },
        { id: `dn-${h.id}`, group: "Pending holds", label: `Deny hold #${h.id}`, hint: `${h.amountUsdc} USDC`, run: () => void kw.decideHold(h, "deny") },
      ]),
      ...NAV.flatMap((g) => g.items.map((i) => ({ id: `nav-${i.href}`, group: "Go to", label: i.label, hint: i.href, run: go(i.href) }))),
      { id: "refresh", group: "Actions", label: "Sync with indexer", run: () => void kw.refresh() },
      kw.owner
        ? { id: "disconnect", group: "Actions", label: "Disconnect owner wallet", hint: shortAddr(kw.owner), run: () => void kw.disconnect() }
        : { id: "connect", group: "Actions", label: "Connect owner wallet", hint: "Freighter, xBull, Lobstr…", run: () => void kw.connect() },
      ...(o ? [{ id: "kill", group: "Actions", label: o.paused ? "Resume all agents (unpause)" : "Pause all agents (kill switch)", run: () => setKillOpen(true) }] : []),
      { id: "theme", group: "Actions", label: `Switch to ${theme === "light" ? "dark" : "light"} theme`, run: () => toggleTheme() },
      ...agents.map((a) => ({ id: `agent-${a.agentPublicKey}`, group: "Agents", label: a.name, hint: `${a.status} · ${a.remainingBudgetUsdc} USDC left`, run: go(`${ROUTES.agents}?agent=${a.agentPublicKey}`) })),
      ...(kw.walletId !== STELLAR_CONFIG.demoWalletId
        ? [{ id: "demo", group: "Wallet", label: "Switch to demo wallet", hint: shortAddr(STELLAR_CONFIG.demoWalletId), run: () => void kw.setWalletId(STELLAR_CONFIG.demoWalletId) }]
        : []),
    ];
  }, [pending, agents, o, kw, theme, toggleTheme, router]);

  const confirmKill = async () => {
    if (!o) return;
    const r = await kw.toggleWalletPause(o.paused);
    if (r.ok) setKillOpen(false);
  };

  return (
    <ShellCtx.Provider value={shell}>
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
              pending={pendingCount}
              onClose={() => setSideOpen(false)}
              onNavigate={closeDrawers}
            />
          </div>

          <div className="bw-scrim" data-show={(!isLg && sideOpen) || (!isXl && railOpen) || undefined} onClick={closeDrawers} />

          <div className="bw-center">
            <Topbar
              section={crumb.section}
              page={crumb.page}
              theme={theme}
              pending={pendingCount}
              paused={o?.paused}
              syncing={kw.overview.isFetching || kw.ledger.isFetching}
              owner={kw.owner}
              connecting={kw.busy === "connect"}
              onToggleSidebar={() => setSideOpen((x) => !x)}
              onToggleRail={() => setRailOpen((x) => !x)}
              onTheme={toggleTheme}
              onSearch={() => setCmdOpen(true)}
              onRefresh={() => void kw.refresh()}
              onBell={() => revealRail("bw-approvals")}
              onConnect={() => void kw.connect()}
              onDisconnect={() => void kw.disconnect()}
              onKillSwitch={() => setKillOpen(true)}
            />
            {children}
          </div>

          <div className="bw-rail-wrap">
            <RightRail
              onNavigate={closeDrawers}
              holds={holds}
              agents={agents}
              activity={activity}
              loading={kw.overview.isLoading}
              busy={kw.busy}
              onDecide={(h, d) => void kw.decideHold(h, d)}
              onToggleAgent={(a) => void kw.toggleAgent(a)}
              onClose={() => setRailOpen(false)}
            />
          </div>

          <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} commands={commands} />

          {o && (
            <Dialog
              open={killOpen}
              onClose={() => setKillOpen(false)}
              role="alertdialog"
              title={o.paused ? "Resume all agents?" : "Pause every agent now?"}
              subtitle={
                o.paused
                  ? "Signs `unpause` on your smart wallet. Active agents can settle x402 payments and request holds again within their policies."
                  : "Signs `pause` on your smart wallet (OpenZeppelin Pausable). Every __check_auth transfer and hold request is rejected on-chain until you unpause. Owner withdrawals stay enabled."
              }
            >
              <dl className="bw-kill-facts">
                <div>
                  <dt>Wallet</dt>
                  <dd>{shortAddr(kw.walletId)}</dd>
                </div>
                <div>
                  <dt>Agents affected</dt>
                  <dd>{agents.filter((a) => a.status === "Active" || a.status === "Paused").length}</dd>
                </div>
                <div>
                  <dt>Balance</dt>
                  <dd>{fmtUsdc(usdc(o.walletBalanceUsdc))} USDC</dd>
                </div>
              </dl>
              <div className="bw-dialog-actions">
                <button className="bw-btn bw-btn-lg" onClick={() => setKillOpen(false)} data-autofocus>
                  Cancel
                </button>
                <button
                  className="bw-btn bw-btn-lg"
                  data-variant={o.paused ? "primary" : "danger"}
                  onClick={confirmKill}
                  disabled={kw.busy === "kill-switch"}
                  aria-busy={kw.busy === "kill-switch"}
                >
                  {kw.busy === "kill-switch" ? "Waiting for signature…" : kw.owner ? (o.paused ? "Sign unpause" : "Sign pause") : "Connect & sign"}
                </button>
              </div>
            </Dialog>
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
    </ShellCtx.Provider>
  );
}
