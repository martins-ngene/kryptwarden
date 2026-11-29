"use client";

import { useState } from "react";
import {
  ArrowSquareOut,
  ChartPieSlice,
  Check,
  Copy,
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
import { shortAddr } from "./derive";

export type ConsoleTab = "overview" | "inbox" | "register" | "ledger" | "setup";

export const consoleHref = (tab: ConsoleTab, walletId: string) => `/?tab=${tab}&wallet=${walletId}`;

const CONSOLE: { tab: ConsoleTab; label: string; icon: Icon }[] = [
  { tab: "overview", label: "Agents", icon: Robot },
  { tab: "inbox", label: "Approvals Inbox", icon: Tray },
  { tab: "register", label: "Register Agent", icon: UserPlus },
  { tab: "ledger", label: "Spend Ledger", icon: Receipt },
  { tab: "setup", label: "Wallet & Kill Switch", icon: Wallet },
];

const EXPLORER = "https://stellar.expert/explorer/testnet/contract/";

type Props = {
  walletId: string;
  paused?: boolean;
  reconciled?: boolean;
  pending: number;
  onClose: () => void;
};

export function KwMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="bw-mark">
      <rect width="24" height="24" rx="7" fill="currentColor" />
      <path d="M12 4.6 18 7v4.6c0 3.6-2.5 6.4-6 7.8-3.5-1.4-6-4.2-6-7.8V7l6-2.4Z" fill="var(--mark-fg)" />
      <path d="M9.6 9.2v5.6M9.6 12l3.4-2.8M10.9 11.1l2.6 3.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Sidebar({ walletId, paused, reconciled, pending, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(walletId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <nav className="bw-sidebar" aria-label="Primary">
      <div className="bw-brand" data-intro="side">
        <KwMark />
        <span>KryptWarden</span>
        <button className="bw-icon-btn bw-only-drawer" onClick={onClose} aria-label="Close menu">
          <X size={18} />
        </button>
      </div>

      <div className="bw-walletcard" data-intro="side">
        <p className="bw-walletcard-label">
          Smart wallet <span className="bw-net">Testnet</span>
        </p>
        <div className="bw-walletcard-row">
          <code title={walletId}>{shortAddr(walletId, 6, 6)}</code>
          <button className="bw-icon-btn" onClick={copy} aria-label={copied ? "Copied" : "Copy wallet address"}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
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

      <div className="bw-nav-group">
        <p className="bw-nav-title" data-intro="side">
          Dashboards
        </p>
        <ul>
          <li data-intro="side">
            <a className="bw-nav-row" data-active aria-current="page" href={`/overview?wallet=${walletId}`}>
              <ChartPieSlice size={20} weight="duotone" />
              <span>Overview</span>
            </a>
          </li>
        </ul>
      </div>

      <div className="bw-nav-group">
        <p className="bw-nav-title" data-intro="side">
          Console
        </p>
        <ul>
          {CONSOLE.map(({ tab, label, icon: I }) => (
            <li key={tab} data-intro="side">
              <a className="bw-nav-row" href={consoleHref(tab, walletId)}>
                <I size={20} />
                <span>{label}</span>
                {tab === "inbox" && pending > 0 && <span className="bw-count">{pending}</span>}
              </a>
            </li>
          ))}
        </ul>
      </div>

      <div className="bw-nav-group">
        <p className="bw-nav-title" data-intro="side">
          On-chain
        </p>
        <ul>
          <li data-intro="side">
            <a className="bw-nav-row" href={`${EXPLORER}${walletId}`} target="_blank" rel="noreferrer">
              <ArrowSquareOut size={20} />
              <span>Wallet contract</span>
            </a>
          </li>
          <li data-intro="side">
            <a className="bw-nav-row" href={`${EXPLORER}${STELLAR_CONFIG.factoryContractId}`} target="_blank" rel="noreferrer">
              <ArrowSquareOut size={20} />
              <span>Factory contract</span>
            </a>
          </li>
          <li data-intro="side">
            <a className="bw-nav-row" href={`${EXPLORER}${STELLAR_CONFIG.usdcSacId}`} target="_blank" rel="noreferrer">
              <ArrowSquareOut size={20} />
              <span>USDC (SAC)</span>
            </a>
          </li>
        </ul>
      </div>
    </nav>
  );
}
