"use client";

import { ArrowsClockwise, Bell, MagnifyingGlass, Moon, PlugsConnected, Power, Sidebar, Sun } from "@phosphor-icons/react";
import { shortAddr } from "./derive";
import type { ThemeName } from "./theme";

type Props = {
  section: string;
  page: string;
  theme: ThemeName;
  pending: number;
  paused?: boolean;
  syncing: boolean;
  owner: string | null;
  connecting: boolean;
  onToggleSidebar: () => void;
  onToggleRail: () => void;
  onTheme: (e: React.MouseEvent) => void;
  onSearch: () => void;
  onRefresh: () => void;
  onBell: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onKillSwitch: () => void;
};

export function Topbar(p: Props) {
  return (
    <header className="bw-topbar" data-intro="top">
      <div className="bw-topbar-left">
        <button className="bw-icon-btn" onClick={p.onToggleSidebar} aria-label="Toggle navigation">
          <Sidebar size={20} />
        </button>
        <ol className="bw-crumbs" aria-label="Breadcrumb">
          <li className="bw-crumb-muted">{p.section}</li>
          <li aria-hidden className="bw-crumb-muted">
            /
          </li>
          <li aria-current="page" key={p.page}>
            {p.page}
          </li>
        </ol>
        {p.paused !== undefined && (
          <button
            className="bw-status"
            data-paused={p.paused || undefined}
            onClick={p.onKillSwitch}
            aria-label={p.paused ? "Wallet paused. Resume all agents" : "Wallet live. Pause all agents"}
          >
            <span className="bw-status-dot" aria-hidden />
            <span className="bw-status-text">{p.paused ? "Paused" : "Live"}</span>
            <Power size={14} className="bw-status-power" />
          </button>
        )}
      </div>

      <div className="bw-topbar-right">
        <button className="bw-search" onClick={p.onSearch} aria-label="Search (Command K)">
          <MagnifyingGlass size={16} />
          <span className="bw-search-ph">Search</span>
          <kbd>⌘K</kbd>
        </button>
        <button className="bw-icon-btn bw-theme-btn" onClick={p.onTheme} aria-label={`Switch to ${p.theme === "light" ? "dark" : "light"} theme`}>
          <span className="bw-theme-swap" data-theme-icon={p.theme}>
            <Sun size={20} />
            <Moon size={20} />
          </span>
        </button>
        <button className="bw-icon-btn bw-hide-sm" onClick={p.onRefresh} aria-label="Sync with indexer" data-spin={p.syncing || undefined}>
          <ArrowsClockwise size={20} />
        </button>
        <button className="bw-icon-btn bw-bell" onClick={p.onBell} aria-label={`Approvals (${p.pending} pending)`}>
          <Bell size={20} />
          {p.pending > 0 && <span className="bw-badge">{p.pending}</span>}
        </button>
        <button className="bw-icon-btn" onClick={p.onToggleRail} aria-label="Toggle activity panel">
          <Sidebar size={20} style={{ transform: "scaleX(-1)" }} />
        </button>
        {p.owner ? (
          <button className="bw-connect" data-on onClick={p.onDisconnect} title={`Owner ${p.owner} — click to disconnect`}>
            <span className="bw-status-dot" aria-hidden />
            <span className="bw-connect-text">{shortAddr(p.owner)}</span>
          </button>
        ) : (
          <button className="bw-connect" onClick={p.onConnect} disabled={p.connecting} aria-busy={p.connecting}>
            <PlugsConnected size={16} />
            <span className="bw-connect-text">{p.connecting ? "Connecting…" : "Connect wallet"}</span>
          </button>
        )}
      </div>
    </header>
  );
}
