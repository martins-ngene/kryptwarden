"use client";

import { useCallback, useEffect, useState } from "react";
import * as StellarSdk from "@stellar/stellar-sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchWalletLedger,
  fetchWalletOverview,
  trackWalletInIndexer,
  type DashboardAgent,
  type DashboardHold,
} from "@/lib/api";
import { STELLAR_CONFIG, getWalletsKit, lookupOwnerDeployedWallets, signAndSubmitSorobanCall } from "@/lib/stellar";
import { shortAddr } from "./derive";

const WALLET_KEY = "kw-active-wallet";

export type Toast = { id: number; kind: "success" | "error" | "info"; message: string; txHash?: string };

const safeStore = {
  get(k: string) {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

const isContract = (id: string | null | undefined): id is string => !!id && StellarSdk.StrKey.isValidContract(id);

/**
 * Single source of truth for the overview page: live indexer data (overview every 3s,
 * ledger every 10s), the connected owner wallet, and the on-chain owner actions.
 * Same endpoints and signing path as the main console (`app/page.tsx`).
 */
export function useKryptWarden() {
  const qc = useQueryClient();
  const [walletId, setWalletIdState] = useState<string>(STELLAR_CONFIG.demoWalletId);
  const [owner, setOwner] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // ?wallet=C... → localStorage → demo wallet
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("wallet");
    const saved = safeStore.get(WALLET_KEY);
    const pick = isContract(fromUrl) ? fromUrl : isContract(saved) ? saved : null;
    if (pick) setWalletIdState(pick);
  }, []);

  const setWalletId = useCallback((id: string) => {
    setWalletIdState(id);
    safeStore.set(WALLET_KEY, id);
  }, []);

  const overview = useQuery({
    queryKey: ["wallet-overview", walletId],
    queryFn: () => fetchWalletOverview(walletId),
    refetchInterval: 3_000,
    enabled: isContract(walletId),
  });

  const ledger = useQuery({
    queryKey: ["wallet-ledger", walletId],
    queryFn: () => fetchWalletLedger(walletId),
    refetchInterval: 10_000,
    enabled: isContract(walletId),
  });

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.kind === "error" ? 9000 : 6000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((xs) => xs.filter((x) => x.id !== id)), []);

  const refresh = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["wallet-overview", walletId] }),
      qc.invalidateQueries({ queryKey: ["wallet-ledger", walletId] }),
    ]);
  }, [qc, walletId]);

  const sign = useCallback(async (xdr: string) => {
    const kit = await getWalletsKit();
    const { signedTxXdr } = await kit.signTransaction(xdr);
    return signedTxXdr;
  }, []);

  const connect = useCallback(async () => {
    try {
      setBusy("connect");
      const kit = await getWalletsKit();
      const { address } = await kit.authModal();
      setOwner(address);
      const owned = await lookupOwnerDeployedWallets(address);
      if (owned[0]) {
        setWalletId(owned[0]);
        await trackWalletInIndexer(owned[0]);
        toast({ kind: "info", message: `Connected ${shortAddr(address)} · loaded your KryptWarden wallet.` });
      } else {
        toast({ kind: "info", message: `Connected ${shortAddr(address)}. No wallet deployed yet — viewing ${shortAddr(walletId)}.` });
      }
      return address;
    } catch (err) {
      toast({ kind: "error", message: err instanceof Error ? err.message : "Wallet connection cancelled" });
      return null;
    } finally {
      setBusy(null);
    }
  }, [setWalletId, toast, walletId]);

  const disconnect = useCallback(async () => {
    try {
      const kit = await getWalletsKit();
      await kit.disconnect();
    } catch {
      /* ignore */
    }
    setOwner(null);
  }, []);

  /** Runs an owner-signed contract call on the active wallet; connects first if needed. */
  const ownerCall = useCallback(
    async (key: string, method: string, args: StellarSdk.xdr.ScVal[] | ((caller: string) => StellarSdk.xdr.ScVal[]), ok: string) => {
      const caller = owner ?? (await connect());
      if (!caller) return false;
      try {
        setBusy(key);
        const { txHash } = await signAndSubmitSorobanCall({
          callerAddress: caller,
          contractId: walletId,
          method,
          args: typeof args === "function" ? args(caller) : args,
          signTransaction: sign,
        });
        await refresh();
        toast({ kind: "success", message: ok, txHash });
        return true;
      } catch (err) {
        toast({ kind: "error", message: err instanceof Error ? err.message : `${method} failed` });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [owner, connect, walletId, sign, refresh, toast],
  );

  const decideHold = useCallback(
    (hold: DashboardHold, decision: "approve" | "deny") =>
      ownerCall(
        `${decision}-${hold.id}`,
        decision === "approve" ? "approve_hold" : "deny_hold",
        [StellarSdk.nativeToScVal(BigInt(hold.id), { type: "u64" })],
        decision === "approve"
          ? `Approved hold #${hold.id} · ${hold.amountUsdc} USDC to ${hold.sellerDisplayName}.`
          : `Denied hold #${hold.id} · ${hold.amountUsdc} USDC released to budget.`,
      ),
    [ownerCall],
  );

  const toggleAgent = useCallback(
    (a: DashboardAgent) => {
      const resume = a.status === "Paused";
      return ownerCall(
        `agent-${a.agentPublicKey}`,
        resume ? "resume_agent" : "pause_agent",
        [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(StellarSdk.StrKey.decodeEd25519PublicKey(a.agentPublicKey)))],
        `${resume ? "Resumed" : "Paused"} ${a.name}.`,
      );
    },
    [ownerCall],
  );

  const toggleWalletPause = useCallback(
    (paused: boolean) =>
      ownerCall(
        "kill-switch",
        paused ? "unpause" : "pause",
        (caller) => [StellarSdk.Address.fromString(caller).toScVal()],
        paused ? "Emergency pause lifted — agents can transact again." : "Wallet paused — every agent payment and hold is now rejected on-chain.",
      ),
    [ownerCall],
  );

  return {
    walletId,
    setWalletId,
    owner,
    connect,
    disconnect,
    overview,
    ledger,
    busy,
    toasts,
    dismiss,
    refresh,
    decideHold,
    toggleAgent,
    toggleWalletPause,
  };
}

export type KW = ReturnType<typeof useKryptWarden>;
