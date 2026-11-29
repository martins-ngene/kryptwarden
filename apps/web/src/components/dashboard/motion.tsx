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
 * Event-delegated, so cards rendered later (after data loads, on route change) work too.
 */
export function useCardFx(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current;
    if (!host || prefersReducedMotion()) return;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const tilters = new WeakMap<HTMLElement, { rx: (v: number) => void; ry: (v: number) => void }>();
    let current: HTMLElement | null = null;

    const tiltFor = (card: HTMLElement) => {
      if (!fine || card.dataset.fx !== "tilt") return null;
      let t = tilters.get(card);
      if (!t) {
        gsap.set(card, { transformPerspective: 900 });
        t = {
          rx: gsap.quickTo(card, "rotationX", { duration: 0.6, ease: "power3" }),
          ry: gsap.quickTo(card, "rotationY", { duration: 0.6, ease: "power3" }),
        };
        tilters.set(card, t);
      }
      return t;
    };
    const release = (card: HTMLElement | null) => {
      const t = card && tilters.get(card);
      if (t) (t.rx(0), t.ry(0));
    };

    const move = (e: PointerEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-fx]");
      if (card !== current) release(current);
      current = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      card.style.setProperty("--mx", `${px * 100}%`);
      card.style.setProperty("--my", `${py * 100}%`);
      const t = tiltFor(card);
      t?.rx((0.5 - py) * 7);
      t?.ry((px - 0.5) * 9);
    };
    const leave = () => {
      release(current);
      current = null;
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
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
