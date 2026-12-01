'use client';

import { useEffect, useRef } from 'react';

/**
 * Interactive dot field clipped to a circle (after developers.stellar.org's hero grid).
 * - Idle: every dot's size drifts on slow, phase-shifted waves, so the field shimmers.
 * - Pointer: dots near the cursor swell and are pushed outward, then spring back.
 * - Click / tap: a ripple runs out from the pointer.
 * Respects prefers-reduced-motion and pauses when off-screen or the tab is hidden.
 */

type Dot = {
  hx: number; // home position (css px, relative to canvas)
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number; // current radius
  vr: number;
  phase: number;
  speed: number;
};

const GAP = 30; // grid spacing, css px
const R_MIN = 1.8;
const R_IDLE = 4.2; // average idle radius
const R_SWELL = 6.5; // extra radius under the pointer
const PUSH = 16; // max displacement away from the pointer
const REACH = 95; // pointer influence radius

export function DotOrb({ className }: { className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dots: Dot[] = [];
    let size = 0;
    let dpr = 1;
    let gap = GAP;
    let k = 1; // scale for radii and distances on smaller circles
    let raf = 0;
    let running = false;
    let visible = true;
    const pointer = { x: -9999, y: -9999, active: false, strength: 0 };
    const ripples: { x: number; y: number; t0: number }[] = [];
    let color = '51 209 255';

    const readColor = () => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--kw-accent').trim() || '#33d1ff';
      const m = raw.match(/^#([0-9a-f]{6})$/i);
      if (m) {
        const n = parseInt(m[1], 16);
        color = `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
      }
    };

    const build = () => {
      const rect = wrap.getBoundingClientRect();
      size = Math.round(Math.min(rect.width, rect.height || rect.width));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;

      gap = Math.max(18, Math.min(GAP, size / 14.5));
      k = gap / GAP;
      const c = size / 2;
      const radius = c - R_IDLE * k - 4;
      const n = Math.floor((radius * 2) / gap);
      const start = c - (n * gap) / 2;
      dots = [];
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const hx = start + i * gap;
          const hy = start + j * gap;
          if (Math.hypot(hx - c, hy - c) > radius) continue;
          dots.push({
            hx,
            hy,
            x: hx,
            y: hy,
            vx: 0,
            vy: 0,
            r: R_IDLE * k,
            vr: 0,
            phase: (i * 0.73 + j * 1.31) + Math.random() * 6.28,
            speed: 0.6 + Math.random() * 0.7,
          });
        }
      }
    };

    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const time = t / 1000;

      // ease pointer influence in and out
      pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * 0.08;

      for (const d of dots) {
        // idle shimmer: two slow waves sweeping across the field + per-dot twinkle
        const wave =
          Math.sin(time * 0.9 + d.hx * 0.018 + d.hy * 0.011) * 0.5 +
          Math.sin(time * d.speed + d.phase) * 0.5;
        let targetR = (R_IDLE + wave * 1.8) * k;
        const reach = REACH * k;
        let tx = d.hx;
        let ty = d.hy;

        if (pointer.strength > 0.001) {
          const dx = d.hx - pointer.x;
          const dy = d.hy - pointer.y;
          const dist = Math.hypot(dx, dy) || 0.0001;
          const f = Math.exp(-((dist / reach) ** 2)) * pointer.strength;
          // swell most on a ring around the cursor, a little less right underneath
          const ring = Math.exp(-(((dist - reach * 0.45) / (reach * 0.55)) ** 2)) * pointer.strength;
          targetR += R_SWELL * k * Math.max(ring, f * 0.7);
          tx += (dx / dist) * PUSH * k * f;
          ty += (dy / dist) * PUSH * k * f;
        }

        for (const rp of ripples) {
          const age = time - rp.t0;
          const front = age * 260;
          const dist = Math.hypot(d.hx - rp.x, d.hy - rp.y);
          const k = Math.exp(-(((dist - front) / 26) ** 2)) * Math.max(0, 1 - age / 1.6);
          targetR += 5 * k;
          const a = Math.atan2(d.hy - rp.y, d.hx - rp.x);
          tx += Math.cos(a) * 8 * k;
          ty += Math.sin(a) * 8 * k;
        }

        // springs (a touch of overshoot, like the reference)
        d.vx = (d.vx + (tx - d.x) * 0.12) * 0.78;
        d.vy = (d.vy + (ty - d.y) * 0.12) * 0.78;
        d.vr = (d.vr + (targetR - d.r) * 0.14) * 0.76;
        d.x += d.vx;
        d.y += d.vy;
        d.r = Math.max(R_MIN * k, d.r + d.vr);

        const alpha = Math.min(1, 0.5 + (d.r / k - R_MIN) / 8);
        ctx.fillStyle = `rgb(${color} / ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      while (ripples.length && time - ripples[0].t0 > 1.6) ripples.shift();
    };

    const loop = (t: number) => {
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (running || reduced || !visible || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const toLocal = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onMove = (e: PointerEvent) => {
      const p = toLocal(e);
      pointer.x = p.x;
      pointer.y = p.y;
      // react a little before the pointer reaches the circle
      const c = size / 2;
      pointer.active = Math.hypot(p.x - c, p.y - c) < c + REACH * 0.8;
    };
    const onLeave = () => {
      pointer.active = false;
    };
    const onDown = (e: PointerEvent) => {
      const p = toLocal(e);
      const c = size / 2;
      if (Math.hypot(p.x - c, p.y - c) > c) return;
      ripples.push({ x: p.x, y: p.y, t0: performance.now() / 1000 });
      if (ripples.length > 4) ripples.shift();
    };

    readColor();
    build();
    if (reduced) draw(0);
    else start();

    const ro = new ResizeObserver(() => {
      build();
      if (reduced) draw(0);
    });
    ro.observe(wrap);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(canvas);
    const mo = new MutationObserver(() => {
      readColor();
      if (reduced) draw(0);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerdown', onDown);

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
    };
  }, []);

  return (
    <div ref={wrapRef} className={className} aria-hidden>
      <canvas ref={canvasRef} className="block touch-pan-y" />
    </div>
  );
}
