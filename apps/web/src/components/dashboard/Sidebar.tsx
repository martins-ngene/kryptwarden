"use client";

import { useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowSquareOut,
  ChartPieSlice,
  Receipt,
  Robot,
  ShieldCheck,
  ShieldWarning,
  Tray,
  UserPlus,
  Wallet,
  X,
  type Icon,
} from "@phosphor-icons/react";
import { STELLAR_CONFIG } from "@/lib/stellar";
import { DOCS_URL } from "../landing/content";
import { shortAddr } from "./derive";
import { CopyButton } from "./ui";

export const ROUTES = {
  overview: "/dashboard",
  approvals: "/dashboard/approvals",
  agents: "/dashboard/agents",
  register: "/dashboard/agents/new",
  ledger: "/dashboard/ledger",
  wallet: "/dashboard/wallet",
} as const;

export const NAV: { group: string; items: { href: string; label: string; icon: Icon; badge?: "pending" }[] }[] = [
  {
    group: "Dashboards",
    items: [
      { href: ROUTES.overview, label: "Overview", icon: ChartPieSlice },
      { href: ROUTES.approvals, label: "Approvals", icon: Tray, badge: "pending" },
      { href: ROUTES.ledger, label: "Spend Ledger", icon: Receipt },
    ],
  },
  {
    group: "Manage",
    items: [
      { href: ROUTES.agents, label: "Agents", icon: Robot },
      { href: ROUTES.register, label: "Register Agent", icon: UserPlus },
      { href: ROUTES.wallet, label: "Wallet & Kill Switch", icon: Wallet },
    ],
  },
];

/** Longest matching route wins, so /dashboard/agents/new doesn't also light up /dashboard/agents. */
export function activeHref(pathname: string) {
  const all = NAV.flatMap((g) => g.items.map((i) => i.href));
  return (
    all
      .filter((h) => (h === ROUTES.overview ? pathname === h : pathname === h || pathname.startsWith(`${h}/`)))
      .sort((a, b) => b.length - a.length)[0] ?? ROUTES.overview
  );
}

const EXPLORER = "https://stellar.expert/explorer/testnet/contract/";

/**
 * KryptWarden mark (same geometry as public/brand/kryptwarden-icon.svg): rounded tile,
 * shield, and a "K" cut out of the shield. Tile uses currentColor and the shield uses
 * --mark-fg, so it follows the light/dark theme.
 */
export function KwMark({ size = 24 }: { size?: number }) {
  const id = `kwm-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className="bw-mark">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
          <path
            d="M23.06 8.86C23.67 8.64 24.33 8.64 24.94 8.86L34.94 12.48C35.88 12.82 36.5 13.71 36.5 14.71V23.5C36.5 30.2 31.94 35.6 25.06 38.66C24.39 38.96 23.61 38.96 22.94 38.66C16.06 35.6 11.5 30.2 11.5 23.5V14.71C11.5 13.71 12.12 12.82 13.06 12.48L23.06 8.86Z"
            fill="#fff"
          />
          <path d="M20.4 17.4V30.6M27.6 17.4L21.4 24.4L27.9 30.6" stroke="#000" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </mask>
      </defs>
      <path d="M12 0H36C42.627 0 48 5.373 48 12V36C48 42.627 42.627 48 36 48H12C5.373 48 0 42.627 0 36V12C0 5.373 5.373 0 12 0Z" fill="currentColor" />
      <rect width="48" height="48" fill="var(--mark-fg)" mask={`url(#${id})`} />
    </svg>
  );
}

type Props = { walletId: string; paused?: boolean; reconciled?: boolean; pending: number; onClose: () => void; onNavigate: () => void };

export function Sidebar({ walletId, paused, reconciled, pending, onClose, onNavigate }: Props) {
  const pathname = usePathname();
  const active = activeHref(pathname);

  return (
    <nav className="bw-sidebar" aria-label="Primary">
      <Link href={ROUTES.overview} className="bw-brand" data-intro="side" onClick={onNavigate}>
        <KwMark />
        <span>KryptWarden</span>
        <button
          className="bw-icon-btn bw-only-drawer"
          onClick={(e) => {
            e.preventDefault();
            onClose();
          }}
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
      </Link>

      <div className="bw-walletcard" data-intro="side">
        <p className="bw-walletcard-label">
          Smart wallet <span className="bw-net">Testnet</span>
        </p>
        <div className="bw-walletcard-row">
          <code title={walletId}>{shortAddr(walletId, 6, 6)}</code>
          <CopyButton text={walletId} label="Copy wallet address" />
        </div>
        <ul className="bw-walletcard-flags">
          <li data-state={paused ? "warn" : "ok"}>
            {paused ? <ShieldWarning size={14} /> : <ShieldCheck size={14} />}
            {paused === undefined ? "Checking…" : paused ? "Emergency paused" : "Accepting payments"}
          </li>
          <li data-state={reconciled === false ? "warn" : "ok"}>
            {reconciled === false ? <ShieldWarning size={14} /> : <ShieldCheck size={14} />}
            {reconciled === undefined ? "Reconciling…" : reconciled ? "Ledger matches chain" : "Ledger drift detected"}
          </li>
        </ul>
      </div>

      {NAV.map((g) => (
        <div className="bw-nav-group" key={g.group}>
          <p className="bw-nav-title" data-intro="side">
            {g.group}
          </p>
          <ul>
            {g.items.map(({ href, label, icon: I, badge }) => {
              const on = active === href;
              return (
                <li key={href} data-intro="side">
                  <Link className="bw-nav-row" href={href} data-active={on || undefined} aria-current={on ? "page" : undefined} onClick={onNavigate}>
                    <I size={20} weight={on ? "duotone" : "regular"} />
                    <span>{label}</span>
                    {badge === "pending" && pending > 0 && <span className="bw-count">{pending}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="bw-nav-group">
        <p className="bw-nav-title" data-intro="side">
          On-chain
        </p>
        <ul>
          {[
            ["Wallet contract", walletId],
            ["Factory contract", STELLAR_CONFIG.factoryContractId],
            ["USDC (SAC)", STELLAR_CONFIG.usdcSacId],
          ].map(([label, id]) => (
            <li key={label} data-intro="side">
              <a className="bw-nav-row" href={`${EXPLORER}${id}`} target="_blank" rel="noreferrer">
                <ArrowSquareOut size={20} />
                <span>{label}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      <div className="bw-nav-group">
        <p className="bw-nav-title" data-intro="side">
          Developers
        </p>
        <ul>
          {[
            ["Docs & quickstart", `${DOCS_URL}/docs/quickstart`],
            ["SDK reference", `${DOCS_URL}/docs/sdk`],
            ["API reference", `${DOCS_URL}/docs/api`],
          ].map(([label, href]) => (
            <li key={label} data-intro="side">
              <a className="bw-nav-row" href={href} target="_blank" rel="noopener noreferrer">
                <ArrowSquareOut size={20} />
                <span>{label}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
