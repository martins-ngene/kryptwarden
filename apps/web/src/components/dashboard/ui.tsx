"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import gsap from "gsap";
import { Check, Copy, X } from "@phosphor-icons/react";
import { prefersReducedMotion } from "./motion";

/* ---------------------------------- Dialog ---------------------------------- */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  role = "dialog",
  width = 480,
  variant = "center",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  role?: "dialog" | "alertdialog";
  width?: number;
  variant?: "center" | "sheet";
}) {
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return;
    restore.current = document.activeElement as HTMLElement;
    const el = panel.current;
    // Focus the element marked autofocus (safe choice), else the first control.
    requestAnimationFrame(() => {
      const target = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>("input, select, textarea, button:not(.bw-dialog-x)");
      target?.focus();
    });
    if (!prefersReducedMotion()) {
      gsap.fromTo(backdrop.current, { opacity: 0 }, { opacity: 1, duration: 0.3 });
      if (variant === "sheet") gsap.fromTo(el, { xPercent: 100 }, { xPercent: 0, duration: 0.7, ease: "expo.out" });
      else gsap.fromTo(el, { opacity: 0, y: 18, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.55, ease: "expo.out" });
    }
    return () => restore.current?.focus?.();
  }, [open, variant]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab" && panel.current) {
        const f = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input, select, textarea, [tabindex='0']")];
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="bw-cmd-root" data-variant={variant} role={role} aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={subtitle ? `${id}-s` : undefined}>
      <div className="bw-cmd-backdrop" ref={backdrop} onClick={onClose} />
      <div className={`bw-cmd bw-dialog${variant === "sheet" ? " bw-sheet" : ""}`} ref={panel} style={{ width: `min(${width}px, 100%)` }}>
        <button className="bw-icon-btn bw-dialog-x" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        <h2 id={`${id}-t`}>{title}</h2>
        {subtitle && (
          <p id={`${id}-s`} className="bw-dialog-sub">
            {subtitle}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

/* ------------------------------- Status pill -------------------------------- */
const TONE: Record<string, "ok" | "warn" | "bad" | "info" | "muted"> = {
  Active: "ok",
  Settled: "ok",
  Approved: "ok",
  Consumed: "ok",
  Paused: "warn",
  Pending: "warn",
  Rejected: "bad",
  Denied: "bad",
  Revoked: "bad",
  Expired: "muted",
  Cancelled: "muted",
};
export function Pill({ status, children }: { status: string; children?: ReactNode }) {
  return (
    <span className="bw-pill" data-tone={TONE[status] ?? "info"}>
      <span className="bw-pill-dot" aria-hidden />
      {children ?? status}
    </span>
  );
}

/* ----------------------------- Segmented control ---------------------------- */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; count?: number }[];
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const host = wrap.current;
    const btn = host?.querySelector<HTMLElement>(`[data-seg="${value}"]`);
    if (!host || !btn || !thumb.current) return;
    const to = { x: btn.offsetLeft, width: btn.offsetWidth };
    if (prefersReducedMotion() || !thumb.current.style.width) gsap.set(thumb.current, to);
    else gsap.to(thumb.current, { ...to, duration: 0.55, ease: "expo.out" });
  }, [value, options]);

  return (
    <div className="bw-seg-ctl" role="radiogroup" aria-label={label} ref={wrap}>
      <span className="bw-seg-thumb" ref={thumb} aria-hidden />
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={o.id === value} data-seg={o.id} onClick={() => onChange(o.id)}>
          {o.label}
          {o.count !== undefined && <span className="bw-seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ----------------------------------- Field ---------------------------------- */
export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  required,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor: string;
  required?: boolean;
}) {
  return (
    <div className="bw-field" data-invalid={error ? true : undefined}>
      <label htmlFor={htmlFor}>
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${htmlFor}-help`} className="bw-field-help" role={error ? "alert" : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

/* --------------------------------- Copy button ------------------------------- */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className ?? "bw-icon-btn"}
      aria-label={done ? "Copied" : label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

/* ----------------------------------- Empty ----------------------------------- */
export function EmptyState({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="bw-empty bw-empty-block" role="status">
      <span className="bw-empty-ring" aria-hidden />
      <p className="bw-empty-title">{title}</p>
      {hint && <p className="bw-empty-hint">{hint}</p>}
      {children}
    </div>
  );
}

/* --------------------------------- Page header -------------------------------- */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bw-page-head">
      <div>
        <h1 className="bw-title bw-page-title">
          {[...title].map((c, i) => (
            <span key={i} className="bw-char-mask" aria-hidden>
              <span className="bw-char">{c === " " ? " " : c}</span>
            </span>
          ))}
          <span className="bw-sr">{title}</span>
        </h1>
        {sub && <p className="bw-page-sub">{sub}</p>}
      </div>
      {children && <div className="bw-page-actions">{children}</div>}
    </div>
  );
}

/** Stacked spent / held / remaining budget bar. */
export function BudgetBar({ spent, held, budget, color }: { spent: number; held: number; budget: number; color?: string }) {
  const b = budget > 0 ? budget : 1;
  const s = Math.min(1, spent / b);
  const h = Math.min(1 - s, held / b);
  return (
    <span
      className="bw-budget"
      role="img"
      aria-label={`${spent.toFixed(2)} spent, ${held.toFixed(2)} held, ${Math.max(0, budget - spent - held).toFixed(2)} remaining of ${budget.toFixed(2)} USDC`}
    >
      <span className="bw-budget-s" style={{ width: `${s * 100}%`, background: color }} />
      <span className="bw-budget-h" style={{ width: `${h * 100}%`, background: color }} />
    </span>
  );
}
