"use client";

import { useRef, type ReactNode } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { prefersReducedMotion, useCardFx } from "./motion";
import { INTRO_KEY } from "./Shell";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * Wraps each route's content (mounted from app/(dash)/template.tsx, so it re-runs on every
 * navigation): masked title rise, KPI lift, clip-reveal cards on scroll, fade-up for the rest.
 */
export function PageEnter({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      // On the very first load the shell's curtain plays first (this effect runs before the shell's).
      let first = false;
      try {
        first = !window.sessionStorage.getItem(INTRO_KEY);
      } catch {}
      const d = first ? 1.55 : 0.05;

      const tl = gsap.timeline({ delay: d, defaults: { ease: "expo.out" } });
      tl.from(".bw-title .bw-char", { yPercent: 115, stagger: 0.025, duration: 0.9 })
        .from(".bw-page-sub, .bw-page-actions, .bw-range", { opacity: 0, y: 10, duration: 0.8, stagger: 0.06 }, "<0.1")
        .from(".bw-kpi", { y: 48, opacity: 0, rotateX: -18, transformPerspective: 900, stagger: 0.08, duration: 1.1 }, "<0.05")
        .from("[data-enter]", { y: 24, opacity: 0, stagger: 0.06, duration: 0.9 }, "<0.1");

      gsap.set("[data-intro=card]", { clipPath: "inset(100% 0% 0% 0% round 16px)", y: 40 });
      ScrollTrigger.batch("[data-intro=card]", {
        start: "top 96%",
        once: true,
        onEnter: (els) =>
          gsap.to(els, {
            clipPath: "inset(0% 0% 0% 0% round 16px)",
            y: 0,
            duration: 1.2,
            ease: "expo.out",
            stagger: 0.1,
            delay: d + 0.05,
            clearProps: "clipPath,transform",
          }),
      });
    },
    { scope: main },
  );

  useCardFx(main);

  return (
    <main id="bw-main" className="bw-main" ref={main}>
      {children}
    </main>
  );
}
