"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ArrowElbowDownLeft, MagnifyingGlass } from "@phosphor-icons/react";
import { prefersReducedMotion } from "./motion";

export type Cmd = { id: string; label: string; group: string; hint?: string; run: () => void };

type Props = { open: boolean; onClose: () => void; commands: Cmd[] };

export function CommandPalette({ open, onClose, commands }: Props) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? commands.filter((c) => `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(s)) : commands;
  }, [q, commands]);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setIdx(0);
    requestAnimationFrame(() => input.current?.focus());
    if (!prefersReducedMotion()) {
      gsap.fromTo(backdrop.current, { opacity: 0 }, { opacity: 1, duration: 0.3 });
      gsap.fromTo(panel.current, { opacity: 0, y: -16, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: "expo.out" });
    }
  }, [open]);

  if (!open) return null;

  const run = (c?: Cmd) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setIdx((i) => Math.min(i + 1, results.length - 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setIdx((i) => Math.max(i - 1, 0)));
    else if (e.key === "Enter") run(results[idx]);
    else if (e.key === "Escape") onClose();
  };

  let lastGroup = "";
  return (
    <div className="bw-cmd-root" role="dialog" aria-modal="true" aria-label="Command menu">
      <div className="bw-cmd-backdrop" ref={backdrop} onClick={onClose} />
      <div className="bw-cmd" ref={panel} onKeyDown={onKey}>
        <label className="bw-cmd-input">
          <MagnifyingGlass size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => (setQ(e.target.value), setIdx(0))}
            placeholder="Search agents, holds, console pages, actions…"
            aria-controls="bw-cmd-list"
            aria-activedescendant={results[idx] ? `cmd-${results[idx].id}` : undefined}
          />
          <kbd>esc</kbd>
        </label>
        <ul id="bw-cmd-list" role="listbox" className="bw-cmd-list">
          {results.length === 0 && <li className="bw-cmd-empty">No results for “{q}”</li>}
          {results.map((c, i) => {
            const head = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <li key={c.id} role="presentation">
                {head && <p className="bw-cmd-group">{head}</p>}
                <button id={`cmd-${c.id}`} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => run(c)}>
                  <span>
                    {c.label}
                    {c.hint && <span className="bw-cmd-hint">{c.hint}</span>}
                  </span>
                  {i === idx && <ArrowElbowDownLeft size={14} />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
