"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Rolling number: tweens from the previously shown value to the new one. */
export function Counter({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (v: number) =>
      v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    if (prefersReducedMotion()) {
      shown.current = value;
      el.textContent = fmt(value);
      return;
    }
    const o = { v: shown.current };
    const tw = gsap.to(o, {
      v: value,
      duration: 1.4,
      ease: "expo.out",
      delay: shown.current === 0 ? 0.55 : 0,
      onUpdate: () => {
        el.textContent = fmt(o.v);
      },
      onComplete: () => {
        shown.current = value;
      },
    });
    return () => {
      shown.current = o.v;
      tw.kill();
    };
  }, [value, decimals]);

  return (
    <span ref={ref} className={className} aria-label={value.toLocaleString("en-US")}>
      0
    </span>
  );
}

/**
 * Pointer-follow spotlight + subtle magnetic tilt for every `[data-fx]` card inside `root`.
 * Writes --mx/--my for the CSS radial highlight; tilts only on fine pointers.
 */
export function useCardFx(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current;
    if (!host || prefersReducedMotion()) return;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const cleanups: (() => void)[] = [];

    host.querySelectorAll<HTMLElement>("[data-fx]").forEach((card) => {
      const tilt = card.dataset.fx === "tilt" && fine;
      const rx = tilt ? gsap.quickTo(card, "rotationX", { duration: 0.6, ease: "power3" }) : null;
      const ry = tilt ? gsap.quickTo(card, "rotationY", { duration: 0.6, ease: "power3" }) : null;
      if (tilt) gsap.set(card, { transformPerspective: 900 });

      const move = (e: PointerEvent) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        card.style.setProperty("--mx", `${px * 100}%`);
        card.style.setProperty("--my", `${py * 100}%`);
        rx?.((0.5 - py) * 7);
        ry?.((px - 0.5) * 9);
      };
      const leave = () => {
        rx?.(0);
        ry?.(0);
      };
      card.addEventListener("pointermove", move);
      card.addEventListener("pointerleave", leave);
      cleanups.push(() => {
        card.removeEventListener("pointermove", move);
        card.removeEventListener("pointerleave", leave);
      });
    });
    return () => cleanups.forEach((c) => c());
  }, [root]);
}

/** Splits text into masked characters for a staggered rise. */
export function SplitChars({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className} aria-label={text}>
      {[...text].map((c, i) => (
        <span key={i} className="bw-char-mask" aria-hidden>
          <span className="bw-char">{c === " " ? " " : c}</span>
        </span>
      ))}
    </span>
  );
}
