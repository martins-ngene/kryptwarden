"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle,
  Copy,
  Gauge,
  GasPump,
  Hourglass,
  List,
  Moon,
  Plugs,
  Power,
  Receipt,
  ShieldCheck,
  Sun,
  Tray,
  X,
  type Icon,
} from "@phosphor-icons/react";
import { CONTRACTS, DEMO_HREF, DOCS_URL, EXPLORER, FEATURES, INSTALL, KEYGEN, LEGACY_TABS, NAV_LINKS, PRICING, PROBLEMS, PROOFS, SDK_SNIPPET, STACK, STATS, STEPS } from "./content";
import { sceneState } from "./sceneState";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

type Theme = "light" | "dark";
const THEME_KEY = "bw-theme"; // shared with the dashboard so the choice follows you into the app

/** Reads the theme the pre-paint script put on <html>; toggling writes it back and persists it. */
function useLandingTheme() {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-kl-theme") === "light" ? "light" : "dark");
    return () => document.documentElement.removeAttribute("data-kl-theme");
  }, []);
  const toggle = () => {
    const next: Theme = theme === "light" ? "dark" : "light";
    const apply = () => {
      document.documentElement.setAttribute("data-kl-theme", next);
      setTheme(next);
    };
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {}
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (d.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(apply);
    else apply();
  };
  return { theme, toggle };
}

function ThemeButton({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const next = theme === "light" ? "dark" : "light";
  return (
    <button type="button" className="kl-theme-btn" onClick={onToggle} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
    </button>
  );
}

const FEATURE_ICON: Record<string, Icon> = { inbox: Tray, kill: Power, ledger: Receipt, planner: Gauge, relayer: GasPump, x402: Plugs };
const HERO_LINES = ["Spending limits", "for AI agents,", "enforced on-chain."];
const short = (s: string, h = 6, t = 6) => `${s.slice(0, h)}…${s.slice(-t)}`;

function Logo() {
  return (
    <Link href="/" className="kl-logo" aria-label="KryptWarden home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="kl-logo-dark" src="/brand/kryptwarden-icon-white.svg" alt="" width={30} height={30} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="kl-logo-light" src="/brand/kryptwarden-icon.svg" alt="" width={30} height={30} />
      <span>KryptWarden</span>
    </Link>
  );
}

export default function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [step, setStep] = useState(0);
  const { theme, toggle: toggleTheme } = useLandingTheme();
  const howST = useRef<ScrollTrigger | null>(null);
  // Clicking a step (or a dot) scrolls the pinned section to that step, so scroll and selection never disagree.
  const goToStep = (i: number) => {
    const st = howST.current;
    if (!st) return setStep(i);
    const y = st.start + ((st.end - st.start) * i) / (STEPS.length - 1);
    window.scrollTo({ top: Math.round(y) + 1, behavior: "smooth" });
  };
  const [copied, setCopied] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);

  // Old console links (/?tab=inbox) → dashboard pages.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab && LEGACY_TABS[tab]) router.replace(LEGACY_TABS[tab]);
  }, [router]);

  // AOS for simple section reveals; GSAP handles the choreographed moments.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void import("aos").then(({ default: AOS }) => AOS.init({ once: true, duration: 900, easing: "ease-out-cubic", offset: 60, disable: reduce }));
  }, []);

  // Pointer → hero glow + blob tilt.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      sceneState.px = (e.clientX / window.innerWidth) * 2 - 1;
      sceneState.py = (e.clientY / window.innerHeight) * 2 - 1;
      root.current?.style.setProperty("--gx", `${e.clientX}px`);
      root.current?.style.setProperty("--gy", `${e.clientY}px`);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);

  useEffect(() => {
    document.documentElement.style.overflow = menu ? "hidden" : "";
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", esc);
    gsap.fromTo(".kl-menu li", { y: 24, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.05, duration: 0.6, ease: "expo.out" });
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: reduce)", () => {
        sceneState.intro = 1;
        sceneState.rise = 1;
      });

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Intro
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.from(".kl-nav", { y: -24, opacity: 0, duration: 1 })
          .from(".kl-eyebrow", { y: 12, opacity: 0, duration: 0.8 }, "<0.1")
          .from(".kl-hero-title .kl-line-in", { yPercent: 115, duration: 1.2, stagger: 0.09 }, "<0.05")
          .to(sceneState, { intro: 1, duration: 2.2, ease: "power3.out" }, "<")
          .from(".kl-hero-aside > *", { y: 18, opacity: 0, duration: 0.9, stagger: 0.08 }, "<0.3")
          .from(".kl-outline", { opacity: 0, x: 80, duration: 1.6 }, "<")
          .from(".kl-demo", { y: 40, opacity: 0, duration: 1 }, "<0.1");

        // Section headings: masked line rise
        gsap.utils.toArray<HTMLElement>(".kl-reveal").forEach((el) => {
          gsap.from(el.querySelectorAll(".kl-line-in"), { yPercent: 110, duration: 1.1, stagger: 0.08, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 85%" } });
        });

        // Code window: lines type in
        gsap.from(".kl-code-line", { opacity: 0, x: -10, duration: 0.5, stagger: 0.07, ease: "power3.out", scrollTrigger: { trigger: ".kl-code", start: "top 75%" } });

        // Closing CTA scales up as it arrives
        gsap.fromTo(".kl-cta-title", { scale: 0.86, opacity: 0.3 }, { scale: 1, opacity: 1, ease: "none", scrollTrigger: { trigger: ".kl-cta", start: "top bottom", end: "center center", scrub: true } });
      });

      // Hero on large screens: pin, fade the copy, raise the sphere to centre, then let it breathe out and scatter.
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        sceneState.rise = 0;
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: { trigger: ".kl-hero", start: "top top", end: "+=60%", pin: true, scrub: 0.5, anticipatePin: 1 },
        });
        tl.to(".kl-hero-grid, .kl-hero-scrim", { y: -120, opacity: 0, duration: 0.45 }, 0)
          .to(".kl-demo, .kl-scroll-cue", { opacity: 0, duration: 0.25 }, 0)
          .to(sceneState, { rise: 1, duration: 0.5 }, 0)
          .to(".kl-outline", { xPercent: -30, duration: 1 }, 0)
          .to(sceneState, { scroll: 1, duration: 0.45 }, 0.55);
        return () => {
          sceneState.rise = 0;
          sceneState.scroll = 0;
        };
      });

      // Hero on small screens: no pin; the sphere sits centred below the copy and scatters as it leaves.
      mm.add("(max-width: 1023px) and (prefers-reduced-motion: no-preference)", () => {
        sceneState.rise = 1;
        ScrollTrigger.create({ trigger: ".kl-hero", start: "top top", end: "bottom top", onUpdate: (s) => (sceneState.scroll = s.progress) });
        gsap.to(".kl-outline", { xPercent: -30, ease: "none", scrollTrigger: { trigger: ".kl-hero", start: "top top", end: "bottom top", scrub: true } });
      });

      // Pinned "How it works" on large screens: ~0.7 screen of scroll per step, snaps onto each step,
      // and a progress rail fills as you go. Small screens get plain stacked steps (CSS).
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        const last = STEPS.length - 1;
        const list = document.querySelector<HTMLElement>(".kl-steps");
        howST.current = ScrollTrigger.create({
          trigger: ".kl-how",
          start: "top top",
          end: () => `+=${window.innerHeight * 0.7 * last}`,
          pin: ".kl-how-stage",
          snap: { snapTo: 1 / last, duration: { min: 0.2, max: 0.5 }, delay: 0.08, ease: "power2.inOut" },
          onUpdate: (s) => {
            list?.style.setProperty("--how-p", s.progress.toFixed(4));
            setStep(Math.round(s.progress * last));
          },
        });
        return () => {
          howST.current = null;
        };
      });

      // Counters
      gsap.utils.toArray<HTMLElement>(".kl-stat-num").forEach((el) => {
        const to = Number(el.dataset.to || 0);
        const o = { v: 0 };
        ScrollTrigger.create({
          trigger: el,
          start: "top 88%",
          once: true,
          onEnter: () => gsap.to(o, { v: to, duration: to ? 1.6 : 0.01, ease: "expo.out", onUpdate: () => (el.textContent = String(Math.round(o.v))) }),
        });
      });

      // Magnetic buttons (fine pointers only)
      if (window.matchMedia("(pointer: fine)").matches) {
        gsap.utils.toArray<HTMLElement>(".kl-magnetic").forEach((b) => {
          const xTo = gsap.quickTo(b, "x", { duration: 0.5, ease: "power3" });
          const yTo = gsap.quickTo(b, "y", { duration: 0.5, ease: "power3" });
          b.addEventListener("pointermove", (e) => {
            const r = b.getBoundingClientRect();
            xTo((e.clientX - r.left - r.width / 2) * 0.25);
            yTo((e.clientY - r.top - r.height / 2) * 0.35);
          });
          b.addEventListener("pointerleave", () => (xTo(0), yTo(0)));
        });
      }
    },
    { scope: root },
  );

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className="kl" ref={root} data-scene-ready={sceneReady || undefined}>
      <a className="kl-skip" href="#main">
        Skip to content
      </a>

      {/* ------------------------------- Nav ------------------------------- */}
      <header className="kl-nav">
        <Logo />
        <nav aria-label="Primary" className="kl-nav-links">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="kl-nav-end">
          <ThemeButton theme={theme} onToggle={toggleTheme} />
          <Link target="_blank" rel="noopener noreferrer" href="/dashboard" className="kl-btn kl-btn-accent kl-magnetic">
            Launch app
          </Link>
          <button className="kl-menu-btn" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}>
            <List size={22} />
          </button>
        </div>
      </header>

      {menu && (
        <div className="kl-menu" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="kl-menu-top">
            <Logo />
            <ThemeButton theme={theme} onToggle={toggleTheme} />
            <button className="kl-menu-btn" onClick={() => setMenu(false)} aria-label="Close menu">
              <X size={22} />
            </button>
          </div>
          <ul>
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} onClick={() => setMenu(false)} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              <Link target="_blank" rel="noopener noreferrer" href="/dashboard" onClick={() => setMenu(false)} className="kl-btn kl-btn-accent kl-btn-lg">
                Launch app <ArrowRight size={18} />
              </Link>
            </li>
          </ul>
        </div>
      )}

      <main id="main">
        {/* ------------------------------- Hero ------------------------------- */}
        <section className="kl-hero" aria-labelledby="hero-title">
          <div className="kl-hero-glow" aria-hidden />
          <p className="kl-outline" aria-hidden>
            KRYPTWARDEN
          </p>
          {/* (7) Static dotted sphere shown until WebGL draws its first frame (or forever if WebGL is unavailable) */}
          <SpherePoster />
          <HeroScene onReady={() => setSceneReady(true)} light={theme === "light"} />
          {/* (6) Scrim keeps the copy legible whatever the particles do */}
          <div className="kl-hero-scrim" aria-hidden />

          <div className="kl-hero-grid">
            <div className="kl-hero-main">
              <p className="kl-eyebrow">For anyone running AI agents that pay for things</p>
              <h1 id="hero-title" className="kl-hero-title">
                {HERO_LINES.map((l) => (
                  <span key={l} className="kl-line">
                    <span className="kl-line-in">{l}</span>
                  </span>
                ))}
              </h1>
            </div>
            <div className="kl-hero-aside">
              <p>
                Give your agents a wallet they can&apos;t overspend. Small payments go through on their own; bigger ones wait for your OK — and if you don&apos;t answer, <b>they don&apos;t go through</b>.
              </p>
              {/* (3) Honest, low-risk call to action */}
              <div className="kl-hero-ctas">
                <Link target="_blank" rel="noopener noreferrer" href={DEMO_HREF} className="kl-btn kl-btn-light kl-btn-lg kl-magnetic">
                  Explore the live demo <ArrowRight size={18} />
                </Link>
                <a href="#how" className="kl-btn kl-btn-glass kl-btn-lg">
                  How it works
                </a>
              </div>
            </div>
          </div>

          <HoldDemo />
          <a className="kl-scroll-cue" href="#stats" aria-label="Skip to the next section">
            <span />
          </a>
        </section>

        {/* ------------------------------- Stats ------------------------------ */}
        <section id="stats" className="kl-section kl-stats" aria-labelledby="stats-h">
          <div className="kl-wrap">
            <h2 id="stats-h" className="kl-kicker" data-aos="fade-up">
              Phase 1 · verified end-to-end on Stellar Testnet
            </h2>
            <dl className="kl-stats-grid">
              {STATS.map((s, i) => (
                <div key={s.label} className="kl-stat" data-aos="fade-up" data-aos-delay={i * 90}>
                  <dt>{s.label}</dt>
                  <dd>
                    <span className="kl-stat-num" data-to={s.value}>
                      {s.value}
                    </span>
                    <span className="kl-stat-suffix">{s.suffix}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <div className="kl-marquee" aria-label="Built with">
          <div className="kl-marquee-track">
            {[...STACK, ...STACK].map((s, i) => (
              <span key={i} aria-hidden={i >= STACK.length || undefined}>
                {s}
              </span>
            ))}
          </div>
        </div>

        {/* ------------------------------ Problem ----------------------------- */}
        <section id="product" className="kl-section" aria-labelledby="problem-h">
          <div className="kl-wrap">
            <h2 id="problem-h" className="kl-h2 kl-reveal">
              <span className="kl-line">
                <span className="kl-line-in">Handing an agent a funded key</span>
              </span>
              <span className="kl-line">
                <span className="kl-line-in kl-muted">is handing it your treasury.</span>
              </span>
            </h2>
            <ol className="kl-problems">
              {PROBLEMS.map((p) => (
                <li key={p.n} className="kl-problem" data-aos="fade-up">
                  <span className="kl-problem-n">{p.n}</span>
                  <div className="kl-problem-risk">
                    <h3>{p.risk}</h3>
                    <p>{p.detail}</p>
                  </div>
                  <div className="kl-problem-fix">
                    <ShieldCheck size={20} weight="fill" aria-hidden />
                    <p>{p.fix}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------------------------- How it works -------------------------- */}
        <section id="how" className="kl-how" aria-labelledby="how-h">
          <div className="kl-how-stage">
            <div className="kl-wrap kl-how-grid">
              <div className="kl-how-copy">
                <p className="kl-kicker">How it works</p>
                <h2 id="how-h" className="kl-h2">
                  Four steps from funded key to <span className="kl-accent">governed agent</span>.
                </h2>
                <ol className="kl-steps">
                  {STEPS.map((s, i) => (
                    <li key={s.title} data-active={step === i || undefined}>
                      <button className="kl-step-head" onClick={() => goToStep(i)} aria-current={step === i ? "step" : undefined}>
                        <span className="kl-step-n">{String(i + 1).padStart(2, "0")}</span>
                        <span>{s.title}</span>
                      </button>
                      <div className="kl-step-body-wrap">
                        <p className="kl-step-body">{s.body}</p>
                      </div>
                      <div className="kl-step-visual-inline">
                        <StepVisual i={i} />
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="kl-how-visual">
                {STEPS.map((s, i) => (
                  <div key={s.title} className="kl-how-slide" data-on={i === step || undefined} aria-hidden={i !== step}>
                    <StepVisual i={i} />
                  </div>
                ))}
                <p className="kl-how-count" aria-live="polite">
                  Step {step + 1} of {STEPS.length}
                </p>
                <div className="kl-how-dots">
                  {STEPS.map((s, i) => (
                    <button key={i} type="button" data-on={i === step || undefined} onClick={() => goToStep(i)} aria-label={`Go to step ${i + 1}: ${s.title}`} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ Features ---------------------------- */}
        <section className="kl-section" aria-labelledby="feat-h">
          <div className="kl-wrap">
            <p className="kl-kicker" data-aos="fade-up">
              The owner dashboard
            </p>
            <h2 id="feat-h" className="kl-h2 kl-reveal">
              <span className="kl-line">
                <span className="kl-line-in">Everything you need to say</span>
              </span>
              <span className="kl-line">
                <span className="kl-line-in kl-muted">yes, no, or stop — fast.</span>
              </span>
            </h2>
            <ul className="kl-bento">
              {FEATURES.map((f, i) => {
                const I = FEATURE_ICON[f.id];
                return (
                  <li key={f.id} className="kl-tile" data-tone={f.tone} data-aos="fade-up" data-aos-delay={(i % 3) * 80}>
                    <span className="kl-tile-icon">
                      <I size={22} weight="duotone" />
                    </span>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </li>
                );
              })}
            </ul>
            <div className="kl-center" data-aos="fade-up">
              <Link target="_blank" rel="noopener noreferrer" href={DEMO_HREF} className="kl-btn kl-btn-glass kl-btn-lg">
                Explore the demo wallet <ArrowRight size={18} />
              </Link>
            </div>
          </div>
        </section>

        {/* ----------------------------- Developers --------------------------- */}
        <section id="developers" className="kl-section kl-dev" aria-labelledby="dev-h">
          <div className="kl-wrap kl-dev-grid">
            <div>
              <p className="kl-kicker" data-aos="fade-up">
                For developers
              </p>
              <h2 id="dev-h" className="kl-h2 kl-reveal">
                <span className="kl-line">
                  <span className="kl-line-in">One call.</span>
                </span>
                <span className="kl-line">
                  <span className="kl-line-in kl-muted">Any TypeScript agent.</span>
                </span>
              </h2>
              <p className="kl-lead" data-aos="fade-up">
                Swap <code>fetch</code> for <code>kw.fetch</code>. The SDK handles 402 challenges, signs Soroban auth entries, waits on holds and re-fetches a fresh 402 before settling, so a seller can&apos;t bait-and-switch the price.
              </p>
              <div className="kl-cmds" data-aos="fade-up">
                <button className="kl-cmd" onClick={() => copy(INSTALL, "install")} aria-label="Copy install command">
                  <span className="kl-cmd-prompt">$</span>
                  <code>{INSTALL}</code>
                  {copied === "install" ? <Check size={16} /> : <Copy size={16} />}
                </button>
                <button className="kl-cmd" onClick={() => copy(KEYGEN, "keygen")} aria-label="Copy keygen command">
                  <span className="kl-cmd-prompt">$</span>
                  <code>{KEYGEN}</code>
                  {copied === "keygen" ? <Check size={16} /> : <Copy size={16} />}
                </button>
              </div>
              <div className="kl-dev-actions" data-aos="fade-up">
                <a href={`${DOCS_URL}/docs/quickstart`} target="_blank" rel="noopener noreferrer" className="kl-btn kl-btn-accent kl-btn-lg kl-magnetic">
                  Read the quickstart
                </a>
                <a href={`${DOCS_URL}/docs`} target="_blank" rel="noopener noreferrer" className="kl-btn kl-btn-glass kl-btn-lg">
                  Developer docs
                </a>
              </div>
              <p className="kl-dev-note" data-aos="fade-up">
                SDK and REST API reference, contract errors and addresses, and a 15-minute end-to-end test on your own wallet at{" "}
                <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">developers.kryptwarden.xyz</a>.
              </p>
            </div>
            <div className="kl-code" data-aos="zoom-in-up">
              <div className="kl-code-bar">
                <i />
                <i />
                <i />
                <span>agent.ts</span>
                <button onClick={() => copy(SDK_SNIPPET, "sdk")} aria-label="Copy code">
                  {copied === "sdk" ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
              <pre>
                <code>
                  {SDK_SNIPPET.split("\n").map((l, i) => (
                    <span key={i} className="kl-code-line" data-comment={l.trim().startsWith("//") || undefined}>
                      {l || " "}
                      {"\n"}
                    </span>
                  ))}
                </code>
              </pre>
            </div>
          </div>
        </section>

        {/* ------------------------------ Testnet ----------------------------- */}
        <section id="testnet" className="kl-section" aria-labelledby="tn-h">
          <div className="kl-wrap">
            <p className="kl-kicker" data-aos="fade-up">
              Don&apos;t take our word for it
            </p>
            <h2 id="tn-h" className="kl-h2 kl-reveal">
              <span className="kl-line">
                <span className="kl-line-in">Every step is on-chain.</span>
              </span>
              <span className="kl-line">
                <span className="kl-line-in kl-muted">Check it yourself.</span>
              </span>
            </h2>
            <div className="kl-tn-grid">
              <ul className="kl-tn-list" aria-label="Deployed contracts">
                {CONTRACTS.map((c) => (
                  <li key={c.id} data-aos="fade-up">
                    <a href={`${EXPLORER}/contract/${c.id}`} target="_blank" rel="noreferrer">
                      <span>{c.label}</span>
                      <code>{short(c.id)}</code>
                      <ArrowUpRight size={16} />
                    </a>
                  </li>
                ))}
              </ul>
              <ul className="kl-tn-list" aria-label="Verified transactions">
                {PROOFS.map((p) => (
                  <li key={p.hash} data-aos="fade-up">
                    <a href={`${EXPLORER}/tx/${p.hash}`} target="_blank" rel="noreferrer">
                      <i data-tone={p.tone} aria-hidden />
                      <span>
                        {p.label}
                        <small>{p.detail}</small>
                      </span>
                      <code>{short(p.hash, 8, 4)}</code>
                      <ArrowUpRight size={16} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ------------------------------ Pricing ----------------------------- */}
        <section id="pricing" className="kl-section kl-pricing" aria-labelledby="price-h">
          <div className="kl-wrap">
            <p className="kl-kicker" data-aos="fade-up">
              Pricing <span className="kl-soon">Coming soon</span>
            </p>
            <h2 id="price-h" className="kl-h2 kl-reveal">
              <span className="kl-line">
                <span className="kl-line-in">Free while we&apos;re on Testnet.</span>
              </span>
              <span className="kl-line">
                <span className="kl-line-in kl-muted">Simple plans when we go live.</span>
              </span>
            </h2>
            <p className="kl-lead" data-aos="fade-up">
              The contracts and SDK stay open source. Paid plans cover the hosted service around them: approvals, alerts, history and audit.
            </p>
            <ul className="kl-plans">
              {PRICING.map((plan, i) => (
                <li key={plan.id} className="kl-plan" data-featured={plan.featured || undefined} data-aos="fade-up" data-aos-delay={i * 80}>
                  <div className="kl-plan-head">
                    <h3>{plan.name}</h3>
                    <span className="kl-soon">Coming soon</span>
                  </div>
                  <p className="kl-plan-who">{plan.who}</p>
                  <p className="kl-plan-price">{plan.price}</p>
                  <p className="kl-plan-note">{plan.priceNote}</p>
                  <ul className="kl-plan-features">
                    {plan.features.map((f) => (
                      <li key={f}>
                        <Check size={16} weight="bold" aria-hidden />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {plan.id === "free" ? (
                    <Link target="_blank" rel="noopener noreferrer" href="/dashboard" className="kl-btn kl-btn-accent kl-btn-lg kl-plan-cta">
                      Start free on Testnet
                    </Link>
                  ) : (
                    <span className="kl-btn kl-btn-glass kl-btn-lg kl-plan-cta" aria-disabled="true">
                      Coming soon
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* -------------------------------- CTA ------------------------------- */}
        <section className="kl-cta" aria-labelledby="cta-h">
          <div className="kl-wrap">
            <h2 id="cta-h" className="kl-cta-title">
              Give your agents a wallet <span className="kl-accent">with a warden.</span>
            </h2>
            <div className="kl-hero-ctas kl-center">
              <Link target="_blank" rel="noopener noreferrer" href="/dashboard" className="kl-btn kl-btn-accent kl-btn-lg kl-magnetic">
                Launch app <ArrowRight size={18} />
              </Link>
              <Link href="/dashboard/agents/new" className="kl-btn kl-btn-glass kl-btn-lg">
                Register an agent
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="kl-footer">
        <div className="kl-wrap kl-footer-grid">
          <div>
            <Logo />
            <p>Policy-enforced Soroban smart wallets, owner-approved holds and zero-XLM x402 payments for AI agents.</p>
          </div>
          <nav aria-label="Product">
            <h3>Product</h3>
            <Link href="/dashboard">Overview</Link>
            <Link href="/dashboard/approvals">Approvals</Link>
            <Link href="/dashboard/agents">Agents</Link>
            <Link href="/dashboard/ledger">Spend ledger</Link>
          </nav>
          <nav aria-label="Network">
            <h3>Network</h3>
            {CONTRACTS.map((c) => (
              <a key={c.id} href={`${EXPLORER}/contract/${c.id}`} target="_blank" rel="noreferrer">
                {c.label}
              </a>
            ))}
          </nav>
          <nav aria-label="Build">
            <h3>Build</h3>
            <a href={`${DOCS_URL}/docs`} target="_blank" rel="noopener noreferrer">Developer docs</a>
            <a href={`${DOCS_URL}/docs/quickstart`} target="_blank" rel="noopener noreferrer">Quickstart</a>
            <a href={`${DOCS_URL}/docs/api`} target="_blank" rel="noopener noreferrer">API reference</a>
            <Link href="/dashboard/agents/new">Register an agent</Link>
            <Link href="/dashboard/wallet">Deploy a wallet</Link>
          </nav>
        </div>
        <div className="kl-wrap kl-footer-base">
          <span>© {new Date().getFullYear()} KryptWarden</span>
          <span>Phase 1 runs on Stellar Testnet and has not been audited for mainnet.</span>
        </div>
      </footer>
    </div>
  );
}

/* ---------------------------- Hero hold demo ---------------------------- */
type DemoPhase = "pending" | "signing" | "settled" | "denied";
const DEMO_STEP: Record<DemoPhase, { next: DemoPhase; ms: number }> = {
  pending: { next: "signing", ms: 3200 },
  signing: { next: "settled", ms: 1300 },
  settled: { next: "pending", ms: 2800 },
  denied: { next: "pending", ms: 2800 },
};

/** Example hold: plays on its own until hovered or clicked, then the visitor drives it. */
function HoldDemo() {
  const [phase, setPhase] = useState<DemoPhase>("pending");
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState(312);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setAuto(false);
  }, []);
  useEffect(() => {
    // after a visitor's decision, return to pending so they can try again
    if (!auto && (phase === "settled" || phase === "denied")) {
      const t = window.setTimeout(() => setPhase("pending"), 2600);
      return () => window.clearTimeout(t);
    }
    if (!auto && phase === "signing") {
      const t = window.setTimeout(() => setPhase("settled"), 1100);
      return () => window.clearTimeout(t);
    }
    if (!auto || paused) return;
    const step = DEMO_STEP[phase];
    const t = window.setTimeout(() => setPhase(step.next), step.ms);
    return () => window.clearTimeout(t);
  }, [phase, auto, paused]);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((s) => (s <= 1 ? 312 : s - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);

  const decide = (d: "approve" | "deny") => {
    setAuto(false);
    if (phase !== "pending") return;
    setPhase(d === "approve" ? "signing" : "denied");
  };
  const label = { pending: "Waiting for you", signing: "Signing…", settled: "Approved · settled", denied: "Denied · budget released" }[phase];

  return (
    <div className="kl-demo" data-phase={phase} onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} role="group" aria-label="Example hold you can approve or deny">
      <div className="kl-demo-head">
        <span className="kl-demo-tag">Example · try it</span>
        <span className="kl-demo-time">{phase === "pending" ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : ""}</span>
      </div>
      <span className="kl-demo-chip" aria-live="polite">
        {label}
      </span>
      <p className="kl-demo-route">Research Agent wants to pay data.demo</p>
      <p className="kl-demo-amt">
        3.00 <small>USDC</small>
      </p>
      <p className="kl-demo-why">Over its 1.00 USDC auto-approve limit</p>
      <div className="kl-demo-actions">
        <button onClick={() => decide("deny")} disabled={phase !== "pending"}>
          Deny
        </button>
        <button className="kl-demo-approve" onClick={() => decide("approve")} disabled={phase !== "pending"}>
          {phase === "settled" ? <CheckCircle size={16} weight="fill" /> : phase === "signing" ? <Hourglass size={16} /> : null}
          Approve
        </button>
      </div>
    </div>
  );
}

/* (7) Lightweight dotted-sphere poster (SVG pattern), replaced by the live particles once WebGL renders */
function SpherePoster() {
  return (
    <svg className="kl-poster" viewBox="0 0 48 48" aria-hidden>
      <defs>
        <pattern id="kl-dots" width="0.9" height="0.9" patternUnits="userSpaceOnUse">
          <circle cx="0.45" cy="0.45" r="0.17" fill="#33d1ff" />
        </pattern>
        {/* brighter rim, softer centre, like the lit shell of the particle sphere */}
        <radialGradient id="kl-poster-fade" cx="24" cy="24" r="15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.25" />
          <stop offset="0.8" stopColor="#fff" stopOpacity="0.6" />
          <stop offset="0.97" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="kl-poster-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
          <circle cx="24" cy="24" r="15" fill="url(#kl-poster-fade)" />
        </mask>
      </defs>
      <rect width="48" height="48" fill="url(#kl-dots)" mask="url(#kl-poster-mask)" />
    </svg>
  );
}

/* --------------------------- How-it-works visuals --------------------------- */
function StepVisual({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="kl-vis">
        <p className="kl-vis-label">Smart wallet · Testnet</p>
        <code className="kl-vis-addr">CBRS00…BB4NV0</code>
        <div className="kl-vis-figs">
          <div>
            <span>Balance</span>
            <b>50.00</b>
          </div>
          <div>
            <span>Unreserved</span>
            <b>50.00</b>
          </div>
        </div>
        <span className="kl-vis-pill" data-tone="ok">
          <CheckCircle size={14} weight="fill" /> Deployed in 1 signature
        </span>
      </div>
    );
  if (i === 1)
    return (
      <div className="kl-vis">
        <p className="kl-vis-label">Research Agent · policy v1</p>
        <dl className="kl-vis-policy">
          <div>
            <dt>Daily budget</dt>
            <dd>15.00 USDC</dd>
          </div>
          <div>
            <dt>Auto-approve ≤</dt>
            <dd>1.00 USDC</dd>
          </div>
          <div>
            <dt>Hold timeout</dt>
            <dd>10 min</dd>
          </div>
          <div>
            <dt>Expires</dt>
            <dd>30 days</dd>
          </div>
        </dl>
        <div className="kl-vis-chips">
          <span>search.demo</span>
          <span>llm.demo</span>
          <span>data.demo</span>
        </div>
      </div>
    );
  if (i === 2)
    return (
      <div className="kl-vis kl-vis-log">
        <p className="kl-vis-label">agent.ts · kw.fetch()</p>
        <p>
          <span className="kl-mute">GET</span> /paid/search?q=soroban
        </p>
        <p>
          <span className="kl-warn">402</span> Payment required · 0.05 USDC
        </p>
        <p>
          <span className="kl-mute">sign</span> Soroban auth entry · hold: none
        </p>
        <p>
          <span className="kl-ok">200</span> Settled · fee sponsored · 0 XLM
        </p>
      </div>
    );
  return (
    <div className="kl-vis">
      <div className="kl-vis-row">
        <p className="kl-vis-label">Hold #3</p>
        <span className="kl-vis-pill" data-tone="warn">
          <Hourglass size={14} /> 9:41 left
        </span>
      </div>
      <p className="kl-vis-route">Research Agent → data.demo</p>
      <p className="kl-vis-amt">
        3.00 <small>USDC</small>
      </p>
      <div className="kl-vis-actions">
        <span>Deny & release</span>
        <span>Approve 3.00</span>
      </div>
    </div>
  );
}
