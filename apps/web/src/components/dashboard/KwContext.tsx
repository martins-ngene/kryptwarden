"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as StellarSdk from "@stellar/stellar-sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchWalletLedger,
  fetchWalletOverview,
  saveAgentMetadata,
  trackWalletInIndexer,
  type DashboardAgent,
  type DashboardHold,
} from "@/lib/api";
import {
  STELLAR_CONFIG,
  buildPolicyScVal,
  getWalletsKit,
  lookupOwnerDeployedWallets,
  signAndSubmitSorobanCall,
  usdcToStroops,
} from "@/lib/stellar";
import { shortAddr } from "./derive";

const WALLET_KEY = "kw-active-wallet";

export type Toast = { id: number; kind: "success" | "error" | "info"; message: string; txHash?: string };

export type RegisterInput = {
  name: string;
  purpose: string;
  agentPublicKey: string;
  dailyBudgetUsdc: string;
  autoApproveLimitUsdc: string;
  expiryDays: number;
  timeoutMins: number;
  sellers: string[];
};

type CallResult = { ok: boolean; txHash?: string; returnValue?: StellarSdk.xdr.ScVal };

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

export const isContractId = (id: string | null | undefined): id is string => !!id && StellarSdk.StrKey.isValidContract(id);
const keyBytes = (g: string) => StellarSdk.xdr.ScVal.scvBytes(Buffer.from(StellarSdk.StrKey.decodeEd25519PublicKey(g)));

/**
 * One source of truth for every dashboard page: live indexer data (overview every 3s,
 * ledger every 10s), the connected owner wallet, and every owner-signed contract call.
 * Call shapes are identical to the original console so on-chain behaviour is unchanged.
 */
function useKwState() {
  const qc = useQueryClient();
  const [walletId, setWalletIdState] = useState<string>(STELLAR_CONFIG.demoWalletId);
  const [owner, setOwner] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // ?wallet=C... → last used → demo wallet
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("wallet");
    const saved = safeStore.get(WALLET_KEY);
    const pick = isContractId(fromUrl) ? fromUrl : isContractId(saved) ? saved : null;
    if (pick) setWalletIdState(pick);
  }, []);

  const overview = useQuery({
    queryKey: ["wallet-overview", walletId],
    queryFn: () => fetchWalletOverview(walletId),
    refetchInterval: 3_000,
    enabled: isContractId(walletId),
  });

  const ledger = useQuery({
    queryKey: ["wallet-ledger", walletId],
    queryFn: () => fetchWalletLedger(walletId),
    refetchInterval: 10_000,
    enabled: isContractId(walletId),
  });

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.kind === "error" ? 9000 : 6000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((xs) => xs.filter((x) => x.id !== id)), []);

  const refresh = useCallback(async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ["wallet-overview"] }), qc.invalidateQueries({ queryKey: ["wallet-ledger"] })]);
  }, [qc]);

  const setWalletId = useCallback(
    (id: string, announce = true) => {
      if (!isContractId(id)) {
        toast({ kind: "error", message: "Enter a valid Soroban C… smart wallet contract address." });
        return false;
      }
      setWalletIdState(id);
      safeStore.set(WALLET_KEY, id);
      void trackWalletInIndexer(id);
      if (announce) toast({ kind: "info", message: `Now viewing wallet ${shortAddr(id, 6, 6)}.` });
      return true;
    },
    [toast],
  );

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
        setWalletId(owned[0], false);
        toast({ kind: "info", message: `Connected ${shortAddr(address)} · loaded your KryptWarden wallet.` });
      } else {
        toast({ kind: "info", message: `Connected ${shortAddr(address)}. No wallet deployed yet — deploy one from Wallet.` });
      }
      return address;
    } catch (err) {
      toast({ kind: "error", message: err instanceof Error ? err.message : "Wallet connection cancelled" });
      return null;
    } finally {
      setBusy(null);
    }
  }, [setWalletId, toast]);

  const disconnect = useCallback(async () => {
    try {
      const kit = await getWalletsKit();
      await kit.disconnect();
    } catch {
      /* ignore */
    }
    setOwner(null);
    toast({ kind: "info", message: "Owner wallet disconnected." });
  }, [toast]);

  /** Owner-signed contract call; connects first if needed. */
  const ownerCall = useCallback(
    async (opts: {
      key: string;
      method: string;
      args: (caller: string) => StellarSdk.xdr.ScVal[];
      ok: string | ((r: CallResult) => string);
      contractId?: string;
      fail?: string;
    }): Promise<CallResult> => {
      const caller = owner ?? (await connect());
      if (!caller) return { ok: false };
      // Wallet-owner actions (approve/deny holds, policies, pause, withdraw) are enforced on-chain by
      // `enforce_owner_auth`. Stop here instead of letting a non-owner sign a transaction that will fail.
      const walletOwner = overview.data?.ownerAddress;
      if (!opts.contractId && walletOwner && walletOwner !== caller) {
        toast({
          kind: "error",
          message: `Only this wallet's owner (${shortAddr(walletOwner)}) can do that. You're connected as ${shortAddr(caller)}. Switch to the owner account in your wallet, or open a wallet you own.`,
        });
        return { ok: false };
      }
      try {
        setBusy(opts.key);
        const { txHash, returnValue } = await signAndSubmitSorobanCall({
          callerAddress: caller,
          contractId: opts.contractId ?? walletId,
          method: opts.method,
          args: opts.args(caller),
          signTransaction: sign,
        });
        const res = { ok: true, txHash, returnValue };
        await refresh();
        toast({ kind: "success", message: typeof opts.ok === "function" ? opts.ok(res) : opts.ok, txHash });
        return res;
      } catch (err) {
        toast({ kind: "error", message: err instanceof Error ? err.message : opts.fail ?? `${opts.method} failed` });
        return { ok: false };
      } finally {
        setBusy(null);
      }
    },
    [owner, connect, walletId, sign, refresh, toast, overview.data?.ownerAddress],
  );

  /* ------------------------------- holds ------------------------------- */
  const decideHold = useCallback(
    (hold: DashboardHold, decision: "approve" | "deny") =>
      ownerCall({
        key: `${decision}-${hold.id}`,
        method: decision === "approve" ? "approve_hold" : "deny_hold",
        args: () => [StellarSdk.nativeToScVal(BigInt(hold.id), { type: "u64" })],
        ok:
          decision === "approve"
            ? `Approved hold #${hold.id} · ${hold.amountUsdc} USDC to ${hold.sellerDisplayName}. The agent can now settle once.`
            : `Denied hold #${hold.id} · ${hold.amountUsdc} USDC released back to budget.`,
      }),
    [ownerCall],
  );

  /* ------------------------------- agents ------------------------------ */
  const toggleAgent = useCallback(
    (a: DashboardAgent) => {
      const resume = a.status === "Paused";
      return ownerCall({
        key: `agent-${a.agentPublicKey}`,
        method: resume ? "resume_agent" : "pause_agent",
        args: () => [keyBytes(a.agentPublicKey)],
        ok: `${resume ? "Resumed" : "Paused"} ${a.name}.`,
      });
    },
    [ownerCall],
  );

  const revokeAgent = useCallback(
    (a: DashboardAgent) =>
      ownerCall({
        key: `revoke-${a.agentPublicKey}`,
        method: "revoke_agent",
        args: () => [keyBytes(a.agentPublicKey)],
        ok: `Permanently revoked ${a.name} and cancelled any pending holds.`,
      }),
    [ownerCall],
  );

  const updatePolicy = useCallback(
    (a: DashboardAgent, dailyBudgetUsdc: string, autoApproveLimitUsdc: string) => {
      const remainingDays = Math.max(1, Math.ceil((a.expiresAt - Date.now() / 1000) / 86_400));
      return ownerCall({
        key: `policy-${a.agentPublicKey}`,
        method: "update_policy",
        args: () => [
          keyBytes(a.agentPublicKey),
          buildPolicyScVal({
            dailyBudgetUsdc,
            autoApproveLimitUsdc,
            allowedSellers: a.allowedSellers.map((s) => s.address),
            expiryDays: remainingDays,
            approvalTimeoutSecs: a.approvalTimeoutSecs,
          }),
        ],
        ok: `Updated ${a.name}'s on-chain policy (v${a.policyVersion + 1}).`,
      });
    },
    [ownerCall],
  );

  const registerAgent = useCallback(
    async (input: RegisterInput) => {
      const res = await ownerCall({
        key: "register-agent",
        method: "register_agent",
        args: () => [
          keyBytes(input.agentPublicKey),
          buildPolicyScVal({
            dailyBudgetUsdc: input.dailyBudgetUsdc,
            autoApproveLimitUsdc: input.autoApproveLimitUsdc,
            allowedSellers: input.sellers,
            expiryDays: input.expiryDays,
            approvalTimeoutSecs: input.timeoutMins * 60,
          }),
        ],
        ok: `Registered “${input.name}” with an on-chain policy of ${input.dailyBudgetUsdc} USDC/day.`,
      });
      if (res.ok) {
        await saveAgentMetadata({ walletAddress: walletId, agentPublicKey: input.agentPublicKey, name: input.name, purpose: input.purpose });
        await refresh();
      }
      return res;
    },
    [ownerCall, walletId, refresh],
  );

  /* ------------------------------- wallet ------------------------------ */
  const toggleWalletPause = useCallback(
    (paused: boolean) =>
      ownerCall({
        key: "kill-switch",
        method: paused ? "unpause" : "pause",
        args: (caller) => [StellarSdk.Address.fromString(caller).toScVal()],
        ok: paused ? "Emergency pause lifted — active agents can transact again." : "Kill switch engaged — every agent payment and hold is frozen on-chain.",
      }),
    [ownerCall],
  );

  const deployWallet = useCallback(async () => {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const res = await ownerCall({
      key: "deploy-wallet",
      contractId: STELLAR_CONFIG.factoryContractId,
      method: "deploy_wallet",
      args: (caller) => [StellarSdk.Address.fromString(caller).toScVal(), StellarSdk.xdr.ScVal.scvBytes(Buffer.from(salt))],
      ok: (r) => `Deployed a new KryptWarden wallet${r.returnValue ? ` (${shortAddr(String(StellarSdk.scValToNative(r.returnValue)), 6, 6)})` : ""} in one signature.`,
      fail: "Smart wallet deployment failed",
    });
    if (res.ok && res.returnValue) setWalletId(String(StellarSdk.scValToNative(res.returnValue)), false);
    return res;
  }, [ownerCall, setWalletId]);

  const fundWallet = useCallback(
    (amountUsdc: string) => {
      const stroops = usdcToStroops(amountUsdc);
      if (stroops <= 0n) {
        toast({ kind: "error", message: "Enter a positive USDC amount." });
        return Promise.resolve({ ok: false } as CallResult);
      }
      return ownerCall({
        key: "fund-wallet",
        contractId: STELLAR_CONFIG.usdcSacId,
        method: "transfer",
        args: (caller) => [
          StellarSdk.Address.fromString(caller).toScVal(),
          StellarSdk.Address.fromString(walletId).toScVal(),
          StellarSdk.nativeToScVal(stroops, { type: "i128" }),
        ],
        ok: `Funded the smart wallet with ${amountUsdc} USDC.`,
        fail: "Funding transfer failed",
      });
    },
    [ownerCall, walletId, toast],
  );

  const withdraw = useCallback(
    (amountUsdc: string) => {
      const stroops = usdcToStroops(amountUsdc);
      if (stroops <= 0n) {
        toast({ kind: "error", message: "Enter a positive USDC amount." });
        return Promise.resolve({ ok: false } as CallResult);
      }
      return ownerCall({
        key: "withdraw",
        method: "withdraw",
        args: (caller) => [StellarSdk.Address.fromString(caller).toScVal(), StellarSdk.nativeToScVal(stroops, { type: "i128" })],
        ok: `Withdrew ${amountUsdc} unreserved USDC to your owner wallet.`,
        fail: "Withdrawal failed",
      });
    },
    [ownerCall, toast],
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
    toast,
    dismiss,
    refresh,
    decideHold,
    toggleAgent,
    revokeAgent,
    updatePolicy,
    registerAgent,
    toggleWalletPause,
    deployWallet,
    fundWallet,
    withdraw,
  };
}

export type KW = ReturnType<typeof useKwState>;

const Ctx = createContext<KW | null>(null);

export function KwProvider({ children }: { children: ReactNode }) {
  const kw = useKwState();
  return <Ctx.Provider value={kw}>{children}</Ctx.Provider>;
}

export function useKW() {
  const kw = useContext(Ctx);
  if (!kw) throw new Error("useKW must be used inside <KwProvider>");
  return kw;
}

/** Convenience selector for the overview payload's lists (never undefined). */
export function useKwData() {
  const kw = useKW();
  const o = kw.overview.data;
  return useMemo(
    () => ({
      o,
      agents: o?.agents ?? [],
      holds: o?.holds ?? [],
      rows: kw.ledger.data ?? o?.recentPayments ?? [],
      pending: (o?.holds ?? []).filter((h) => h.status === "Pending"),
      loading: kw.overview.isLoading,
      offline: kw.overview.isError && !o,
    }),
    [o, kw.ledger.data, kw.overview.isLoading, kw.overview.isError],
  );
}
