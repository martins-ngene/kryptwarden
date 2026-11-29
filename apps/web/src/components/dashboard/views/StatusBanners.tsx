"use client";

import { Warning } from "@phosphor-icons/react";
import { INDEXER_API_URL } from "@/lib/api";
import { useKW, useKwData } from "../KwContext";
import { useShell } from "../Shell";

/** Wallet-paused and indexer-offline banners, shown at the top of every page. */
export function StatusBanners() {
  const kw = useKW();
  const { o, offline } = useKwData();
  const { openKill } = useShell();
  return (
    <>
      {o?.paused && (
        <div className="bw-banner" data-kind="warn" role="status">
          <Warning size={18} weight="fill" />
          <p>
            <b>Wallet is emergency-paused.</b> Every agent payment and hold request is rejected on-chain until you unpause.
          </p>
          <button className="bw-btn" onClick={openKill}>
            Resume
          </button>
        </div>
      )}
      {offline && (
        <div className="bw-banner" data-kind="error" role="alert">
          <Warning size={18} weight="fill" />
          <p>
            <b>Can&apos;t reach the indexer at {INDEXER_API_URL}.</b> Start it with <code>pnpm dev</code> (port 4022) — this page retries automatically.
          </p>
          <button className="bw-btn" onClick={() => void kw.refresh()}>
            Retry
          </button>
        </div>
      )}
    </>
  );
}
