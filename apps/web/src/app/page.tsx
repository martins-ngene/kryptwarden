"use client";

import * as StellarSdk from "@stellar/stellar-sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertOctagon,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Terminal,
  Wallet,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { ModalDialog } from "@/components/ModalDialog";
import { PolicyPlannerCard } from "@/components/PolicyPlannerCard";
import { ReconciliationBadge, StatusBadge } from "@/components/StatusBadge";
import {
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

type ActiveTab = "overview" | "inbox" | "register" | "ledger" | "setup";

export default function KryptWardenDashboardPage() {
  const queryClient = useQueryClient();

  // Connected owner wallet (Freighter / Varial / Lobstr via Stellar Wallets Kit v2)
  const [ownerAddress, setOwnerAddress] = useState<string | null>(null);
  const [activeWalletId, setActiveWalletId] = useState<string>(STELLAR_CONFIG.demoWalletId);
  const [walletInputDraft, setWalletInputDraft] = useState<string>(STELLAR_CONFIG.demoWalletId);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [selectedAgentKey, setSelectedAgentKey] = useState<string | null>(null);

  // Action feedback banner (announced via role="status" aria-live="polite")
  const [txBanner, setTxBanner] = useState<{
    kind: "success" | "error" | "info";
    message: string;
    txHash?: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Spend Ledger filter state
  const [filterAgent, setFilterAgent] = useState<string>("all");
  const [filterSeller, setFilterSeller] = useState<string>("all");
  const [filterDecision, setFilterDecision] = useState<string>("all");

  // Register Agent form state & blur-timed validation errors (modern-web-guidance: forms)
  const [regName, setRegName] = useState<string>("Procurement Agent");
  const [regPurpose, setRegPurpose] = useState<string>(
    "Purchases verified market and liquidity datasets via x402"
  );
  const [regAgentPubKey, setRegAgentPubKey] = useState<string>("");
  const [regDailyBudget, setRegDailyBudget] = useState<string>("5.00");
  const [regAutoLimit, setRegAutoLimit] = useState<string>("1.00");
  const [regExpiryDays, setRegExpiryDays] = useState<string>("30");
  const [regTimeoutMins, setRegTimeoutMins] = useState<string>("10");
  const [regSelectedSellers, setRegSelectedSellers] = useState<string[]>(
    STELLAR_CONFIG.defaultSellers.map((s) => s.address)
  );
  const [regCustomSeller, setRegCustomSeller] = useState<string>("");
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});

  // Setup / Funding / Withdraw state
  const [fundAmountUsdc, setFundAmountUsdc] = useState<string>("25.00");
  const [withdrawAmountUsdc, setWithdrawAmountUsdc] = useState<string>("5.00");

  // Modal dialogs state (Edit Policy, Revoke Confirmation, Kill Switch Confirmation)
  const [editingAgent, setEditingAgent] = useState<DashboardAgent | null>(null);
  const [editBudget, setEditBudget] = useState<string>("5.00");
  const [editAutoLimit, setEditAutoLimit] = useState<string>("1.00");
  const [revokingAgent, setRevokingAgent] = useState<DashboardAgent | null>(null);
  const [confirmKillSwitchOpen, setConfirmKillSwitchOpen] = useState<boolean>(false);

  // Deep links from the Overview dashboard: /?tab=inbox&wallet=C...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "overview" || tab === "inbox" || tab === "register" || tab === "ledger" || tab === "setup") {
      setActiveTab(tab);
    }
    const wallet = params.get("wallet");
    if (wallet && StellarSdk.StrKey.isValidContract(wallet)) {
      setActiveWalletId(wallet);
      setWalletInputDraft(wallet);
    }
  }, []);

  // Live polling query (refreshes every 3s so Approvals Inbox & Spend Ledger stay real-time)
  const {
    data: overview,
    isLoading,
    error: overviewError,
    refetch,
  } = useQuery({
    queryKey: ["wallet-overview", activeWalletId],
    queryFn: () => fetchWalletOverview(activeWalletId),
    refetchInterval: 3_000,
    enabled: Boolean(activeWalletId),
  });

  const signWithConnectedWallet = useCallback(async (unsignedXdr: string) => {
    const kit = await getWalletsKit();
    const { signedTxXdr } = await kit.signTransaction(unsignedXdr);
    return signedTxXdr;
  }, []);

  const handleConnectWallet = async () => {
    try {
      setBusyAction("connect");
      const kit = await getWalletsKit();
      const { address } = await kit.authModal();
      setOwnerAddress(address);

      const ownedWallets = await lookupOwnerDeployedWallets(address);
      if (ownedWallets.length > 0 && ownedWallets[0]) {
        const found = ownedWallets[0];
        setActiveWalletId(found);
        setWalletInputDraft(found);
        await trackWalletInIndexer(found);
        setTxBanner({
          kind: "info",
          message: `Connected ${address.slice(0, 6)}...${address.slice(-4)} and loaded your KryptWarden wallet.`,
        });
      } else {
        setTxBanner({
          kind: "info",
          message: `Connected ${address.slice(0, 6)}...${address.slice(-4)}. Viewing pre-funded Demo Wallet — deploy your own anytime in Wallet Setup.`,
        });
      }
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Wallet connection cancelled",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnectWallet = async () => {
    try {
      const kit = await getWalletsKit();
      await kit.disconnect();
    } catch {
      // ignore
    }
    setOwnerAddress(null);
  };

  const requireConnectedOwner = (): string | null => {
    if (!ownerAddress) {
      setTxBanner({
        kind: "error",
        message: "Connect your Stellar owner wallet in the top-right corner before signing on-chain actions.",
      });
      return null;
    }
    return ownerAddress;
  };

  // 1-Signature Smart Wallet Deployment via KryptWardenFactory
  const handleDeploySmartWallet = async () => {
    const caller = requireConnectedOwner();
    if (!caller) return;
    try {
      setBusyAction("deploy-wallet");
      const saltBytes = crypto.getRandomValues(new Uint8Array(32));
      const { txHash, returnValue } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: STELLAR_CONFIG.factoryContractId,
        method: "deploy_wallet",
        args: [
          StellarSdk.Address.fromString(caller).toScVal(),
          StellarSdk.xdr.ScVal.scvBytes(Buffer.from(saltBytes)),
        ],
        signTransaction: signWithConnectedWallet,
      });

      const deployedId = String(StellarSdk.scValToNative(returnValue!));
      await trackWalletInIndexer(deployedId);
      setActiveWalletId(deployedId);
      setWalletInputDraft(deployedId);
      await queryClient.invalidateQueries({ queryKey: ["wallet-overview"] });
      setTxBanner({
        kind: "success",
        message: `Deployed new KryptWarden Smart Wallet (${deployedId.slice(0, 8)}...) in 1 signature!`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Smart wallet deployment failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Fund Smart Wallet with Circle Testnet USDC
  const handleFundWalletUsdc = async (e: FormEvent) => {
    e.preventDefault();
    const caller = requireConnectedOwner();
    if (!caller) return;
    try {
      setBusyAction("fund-wallet");
      const stroops = usdcToStroops(fundAmountUsdc);
      if (stroops <= 0n) throw new Error("Enter a positive USDC amount");

      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: STELLAR_CONFIG.usdcSacId,
        method: "transfer",
        args: [
          StellarSdk.Address.fromString(caller).toScVal(),
          StellarSdk.Address.fromString(activeWalletId).toScVal(),
          StellarSdk.nativeToScVal(stroops, { type: "i128" }),
        ],
        signTransaction: signWithConnectedWallet,
      });
      await refetch();
      setTxBanner({
        kind: "success",
        message: `Funded smart wallet with ${fundAmountUsdc} USDC.`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Funding transfer failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Approve or Deny Hold in Inbox
  const handleHoldDecision = async (hold: DashboardHold, decision: "approve" | "deny") => {
    const caller = requireConnectedOwner();
    if (!caller) return;
    const actionKey = `${decision}-${hold.id}`;
    try {
      setBusyAction(actionKey);
      const method = decision === "approve" ? "approve_hold" : "deny_hold";
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method,
        args: [StellarSdk.nativeToScVal(BigInt(hold.id), { type: "u64" })],
        signTransaction: signWithConnectedWallet,
      });
      await refetch();
      setTxBanner({
        kind: "success",
        message:
          decision === "approve"
            ? `Approved Hold #${hold.id} (${hold.amountUsdc} USDC to ${hold.sellerDisplayName}). Agent can now settle once.`
            : `Denied Hold #${hold.id} and released ${hold.amountUsdc} USDC back to available budget.`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : `Failed to ${decision} hold #${hold.id}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Validate Register Agent Form
  const validateRegisterForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!regName.trim()) {
      errs.name = "Enter a clear agent name (e.g., Research Agent).";
    }
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(regAgentPubKey.trim())) {
      errs.pubKey =
        "Paste a valid 56-character Stellar Ed25519 public key (starts with G...) generated by `kryptwarden keygen`.";
    }
    const budget = Number.parseFloat(regDailyBudget);
    const limit = Number.parseFloat(regAutoLimit);
    if (!Number.isFinite(budget) || budget <= 0) {
      errs.dailyBudget = "Daily budget must be greater than 0.00 USDC.";
    }
    if (!Number.isFinite(limit) || limit < 0 || limit > budget) {
      errs.autoLimit = "Auto-approve limit must be between 0.00 USDC and the daily budget.";
    }
    const customTrimmed = regCustomSeller.trim();
    const sellers = [
      ...regSelectedSellers,
      ...(customTrimmed ? [customTrimmed] : []),
    ];
    if (sellers.length === 0) {
      errs.sellers = "Select at least one allowed seller address.";
    } else if (customTrimmed && !StellarSdk.StrKey.isValidEd25519PublicKey(customTrimmed)) {
      errs.sellers = "Custom seller must be a valid Stellar G... public key.";
    }
    setRegErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleRegisterAgent = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateRegisterForm()) return;
    const caller = requireConnectedOwner();
    if (!caller) return;

    const cleanKey = regAgentPubKey.trim();
    const customTrimmed = regCustomSeller.trim();
    const finalSellers = Array.from(
      new Set([...regSelectedSellers, ...(customTrimmed ? [customTrimmed] : [])])
    );

    try {
      setBusyAction("register-agent");
      const rawKeyBytes = StellarSdk.StrKey.decodeEd25519PublicKey(cleanKey);
      const policyScVal = buildPolicyScVal({
        dailyBudgetUsdc: regDailyBudget,
        autoApproveLimitUsdc: regAutoLimit,
        allowedSellers: finalSellers,
        expiryDays: Math.max(1, Number.parseInt(regExpiryDays, 10) || 30),
        approvalTimeoutSecs: Math.max(1, Number.parseInt(regTimeoutMins, 10) || 10) * 60,
      });

      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method: "register_agent",
        args: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(rawKeyBytes)), policyScVal],
        signTransaction: signWithConnectedWallet,
      });

      await saveAgentMetadata({
        walletAddress: activeWalletId,
        agentPublicKey: cleanKey,
        name: regName.trim(),
        purpose: regPurpose.trim(),
      });

      setRegAgentPubKey("");
      await refetch();
      setActiveTab("overview");
      setTxBanner({
        kind: "success",
        message: `Registered "${regName.trim()}" with on-chain policy (${regDailyBudget} USDC/day).`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Agent registration failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateBrowserAgentKey = () => {
    const kp = StellarSdk.Keypair.random();
    setRegAgentPubKey(kp.publicKey());
    setRegErrors((prev) => {
      const next = { ...prev };
      delete next.pubKey;
      return next;
    });
    setTxBanner({
      kind: "info",
      message: `Generated local test agent keypair in browser! Public: ${kp.publicKey().slice(0, 10)}... | Copy Secret now for .env.agent: ${kp.secret()}`,
    });
  };

  // Pause / Resume / Revoke / Update Policy
  const handleToggleAgentPause = async (agent: DashboardAgent) => {
    const caller = requireConnectedOwner();
    if (!caller) return;
    const method = agent.status === "Paused" ? "resume_agent" : "pause_agent";
    try {
      setBusyAction(`${method}-${agent.agentPublicKey}`);
      const rawKey = StellarSdk.StrKey.decodeEd25519PublicKey(agent.agentPublicKey);
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method,
        args: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(rawKey))],
        signTransaction: signWithConnectedWallet,
      });
      await refetch();
      setTxBanner({
        kind: "success",
        message: `${method === "pause_agent" ? "Paused" : "Resumed"} ${agent.name}.`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Failed to update agent status",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRevokeAgent = async () => {
    if (!revokingAgent) return;
    const caller = requireConnectedOwner();
    if (!caller) return;
    try {
      setBusyAction(`revoke-${revokingAgent.agentPublicKey}`);
      const rawKey = StellarSdk.StrKey.decodeEd25519PublicKey(revokingAgent.agentPublicKey);
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method: "revoke_agent",
        args: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(rawKey))],
        signTransaction: signWithConnectedWallet,
      });
      setRevokingAgent(null);
      await refetch();
      setTxBanner({
        kind: "success",
        message: `Permanently revoked ${revokingAgent.name} and cancelled any pending holds.`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Agent revocation failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveEditedPolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAgent) return;
    const caller = requireConnectedOwner();
    if (!caller) return;
    try {
      setBusyAction("update-policy");
      const rawKey = StellarSdk.StrKey.decodeEd25519PublicKey(editingAgent.agentPublicKey);
      const remainingDays = Math.max(
        1,
        Math.ceil((editingAgent.expiresAt - Date.now() / 1000) / 86_400)
      );
      const policyScVal = buildPolicyScVal({
        dailyBudgetUsdc: editBudget,
        autoApproveLimitUsdc: editAutoLimit,
        allowedSellers: editingAgent.allowedSellers.map((s) => s.address),
        expiryDays: remainingDays,
        approvalTimeoutSecs: editingAgent.approvalTimeoutSecs,
      });
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method: "update_policy",
        args: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(rawKey)), policyScVal],
        signTransaction: signWithConnectedWallet,
      });
      setEditingAgent(null);
      await refetch();
      setTxBanner({
        kind: "success",
        message: `Updated on-chain policy for ${editingAgent.name} (v${editingAgent.policyVersion + 1}).`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Policy update failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Global OpenZeppelin Pausable Kill Switch & Withdraw Unreserved USDC
  const handleGlobalKillSwitch = async () => {
    const caller = requireConnectedOwner();
    if (!caller) return;
    const isPaused = Boolean(overview?.paused);
    const method = isPaused ? "unpause" : "pause";
    try {
      setBusyAction("kill-switch");
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method,
        args: [StellarSdk.Address.fromString(caller).toScVal()],
        signTransaction: signWithConnectedWallet,
      });
      setConfirmKillSwitchOpen(false);
      await refetch();
      setTxBanner({
        kind: "success",
        message: isPaused
          ? "Global emergency pause lifted — active agents resumed."
          : "GLOBAL KILL SWITCH ENGAGED — all agent payments and hold requests are frozen on-chain.",
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Kill switch action failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWithdrawUnreserved = async (e: FormEvent) => {
    e.preventDefault();
    const caller = requireConnectedOwner();
    if (!caller) return;
    try {
      setBusyAction("withdraw");
      const stroops = usdcToStroops(withdrawAmountUsdc);
      const { txHash } = await signAndSubmitSorobanCall({
        callerAddress: caller,
        contractId: activeWalletId,
        method: "withdraw",
        args: [
          StellarSdk.Address.fromString(caller).toScVal(),
          StellarSdk.nativeToScVal(stroops, { type: "i128" }),
        ],
        signTransaction: signWithConnectedWallet,
      });
      await refetch();
      setTxBanner({
        kind: "success",
        message: `Withdrew ${withdrawAmountUsdc} unreserved USDC back to ${caller.slice(0, 6)}...`,
        txHash,
      });
    } catch (err) {
      setTxBanner({
        kind: "error",
        message: err instanceof Error ? err.message : "Withdrawal failed",
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Filtered Spend Ledger rows
  const filteredLedger = useMemo(() => {
    const rows = overview?.recentPayments ?? [];
    return rows.filter((r) => {
      if (filterAgent !== "all" && r.agentPublicKey !== filterAgent) return false;
      if (filterSeller !== "all" && r.sellerDisplayName !== filterSeller) return false;
      if (filterDecision !== "all" && r.decision !== filterDecision) return false;
      return true;
    });
  }, [overview?.recentPayments, filterAgent, filterSeller, filterDecision]);

  const pendingHolds = useMemo(
    () => (overview?.holds ?? []).filter((h) => h.status === "Pending"),
    [overview?.holds]
  );

  const selectedAgent = useMemo(
    () => (overview?.agents ?? []).find((a) => a.agentPublicKey === selectedAgentKey) ?? null,
    [overview?.agents, selectedAgentKey]
  );

  const uniqueSellerNames = useMemo(() => {
    const s = new Set<string>(["search.demo", "llm.demo", "data.demo", "scrape.xyz"]);
    for (const r of overview?.recentPayments ?? []) s.add(r.sellerDisplayName);
    return Array.from(s);
  }, [overview?.recentPayments]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Executive Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-emerald-400 shadow-sm">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold tracking-tight text-slate-900">KryptWarden</span>
                <span className="rounded-md border border-amber-700/30 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  Stellar Testnet · Phase 1
                </span>
              </div>
              <p className="text-xs text-slate-600">
                Policy-enforced Soroban smart wallets &amp; owner-approved x402 payments for AI agents
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`/overview?wallet=${activeWalletId}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              Overview
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
            {overview?.reconciliation ? (
              <ReconciliationBadge
                matched={overview.reconciliation.matched}
                checkedAt={overview.reconciliation.checkedAt}
              />
            ) : null}

            {ownerAddress ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-900">
                <Wallet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span className="font-mono">
                  {ownerAddress.slice(0, 6)}...{ownerAddress.slice(-4)}
                </span>
                <button
                  type="button"
                  onClick={handleDisconnectWallet}
                  className="ml-1 rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleConnectWallet}
                disabled={busyAction === "connect"}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
              >
                <Wallet className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                {busyAction === "connect" ? "Connecting..." : "Connect Stellar Wallet"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Global Emergency Pause Banner */}
        {overview?.paused ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-red-700 bg-red-50 px-5 py-4 text-red-950"
          >
            <div className="flex items-center gap-3">
              <AlertOctagon className="h-6 w-6 shrink-0 text-red-700" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold">
                  OpenZeppelin Emergency Kill Switch Active — All Agent Payments Frozen
                </p>
                <p className="text-xs text-red-900">
                  Every `__check_auth` transfer and hold request on this wallet is rejected on-chain until unpaused by the owner.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleGlobalKillSwitch}
              disabled={busyAction === "kill-switch"}
              className="rounded-lg bg-red-800 px-4 py-2 text-xs font-semibold text-white hover:bg-red-900"
            >
              Sign to Resume Wallet
            </button>
          </div>
        ) : null}

        {/* Live Action Status Banner */}
        {txBanner ? (
          <div
            role="status"
            aria-live="polite"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              txBanner.kind === "success"
                ? "border-emerald-700/40 bg-emerald-50 text-emerald-950"
                : txBanner.kind === "error"
                  ? "border-rose-700/40 bg-rose-50 text-rose-950"
                  : "border-slate-300 bg-white text-slate-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {txBanner.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : txBanner.kind === "error" ? (
                <XCircle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
              )}
              <span>{txBanner.message}</span>
            </div>
            <div className="flex items-center gap-3">
              {txBanner.txHash ? (
                <a
                  href={`https://stellar.expert/explorer/testnet/tx/${txBanner.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-xs font-semibold underline"
                >
                  View Tx {txBanner.txHash.slice(0, 8)}...
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setTxBanner(null)}
                className="text-xs font-medium underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {/* Active Smart Wallet Selector Bar */}
        <section
          aria-label="Active Smart Wallet Context"
          className="kw-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Smart Wallet Contract
            </span>
            <code className="rounded bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-900">
              {activeWalletId}
            </code>
            <a
              href={`https://stellar.expert/explorer/testnet/contract/${activeWalletId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
            >
              Stellar Expert
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (StellarSdk.StrKey.isValidContract(walletInputDraft.trim())) {
                setActiveWalletId(walletInputDraft.trim());
                void trackWalletInIndexer(walletInputDraft.trim());
              } else {
                setTxBanner({
                  kind: "error",
                  message: "Enter a valid Soroban C... smart wallet contract address.",
                });
              }
            }}
            className="flex items-center gap-2"
          >
            <label htmlFor="switch-wallet-input" className="sr-only">
              Inspect another KryptWarden C... contract
            </label>
            <input
              id="switch-wallet-input"
              name="walletContractId"
              type="text"
              value={walletInputDraft}
              onChange={(e) => setWalletInputDraft(e.target.value)}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="C... wallet contract ID"
              className="h-9 w-56 rounded-lg border border-slate-400 px-2.5 font-mono text-xs text-slate-900"
            />
            <button
              type="submit"
              className="h-9 rounded-lg border border-slate-300 bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200"
            >
              Load Wallet
            </button>
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Refresh on-chain data"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* Executive KPI Summary Strip */}
        <section aria-label="Wallet Key Metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="kw-card rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Smart Wallet Balance
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900">
              {overview ? `${overview.walletBalanceUsdc} USDC` : "—"}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Unreserved: <span className="font-mono font-semibold">{overview?.unreservedBalanceUsdc ?? "—"} USDC</span>
            </p>
          </div>

          <div className="kw-card rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Registered AI Agents
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900">
              {overview ? overview.agents.filter((a) => a.status === "Active").length : "—"}{" "}
              <span className="text-sm font-normal text-slate-500">
                active / {overview?.agents.length ?? 0} total
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Scoped per-agent ed25519 keys (0 XLM on agents)
            </p>
          </div>

          <div
            className={`kw-card rounded-xl border p-5 shadow-xs ${
              pendingHolds.length > 0
                ? "border-amber-600/50 bg-amber-50/60"
                : "border-slate-200 bg-white"
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Pending Approvals Inbox
            </p>
            <div className="mt-2 flex items-baseline justify-between">
              <p className="font-mono text-2xl font-bold text-slate-900">{pendingHolds.length}</p>
              {pendingHolds.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("inbox")}
                  className="text-xs font-semibold text-amber-900 underline"
                >
                  Review Holds →
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Silence means no — unapproved holds auto-deny on timeout
            </p>
          </div>

          <div className="kw-card rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Ledger Events Today
            </p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900">
              {overview ? overview.recentPayments.filter((p) => p.decision === "Settled").length : "—"}{" "}
              <span className="text-sm font-normal text-slate-500">
                settled ·{" "}
                {overview ? overview.recentPayments.filter((p) => p.decision === "Rejected").length : 0}{" "}
                rejected
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Every decision verifiable from Soroban events &amp; XDR
            </p>
          </div>
        </section>

        {/* Primary Workspace Tabs */}
        <nav
          aria-label="Dashboard Sections"
          className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
        >
          {(
            [
              ["overview", "1. Agents & Overview"],
              [
                "inbox",
                `2. Approvals Inbox${pendingHolds.length > 0 ? ` (${pendingHolds.length})` : ""}`,
              ],
              ["register", "3. Register Agent & Policy Planner"],
              ["ledger", "4. Spend Ledger"],
              ["setup", "5. Wallet Setup, Kill Switch & SDK"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={activeTab === id ? "page" : undefined}
              className={`min-h-[42px] rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeTab === id
                  ? "bg-slate-900 text-white shadow-xs"
                  : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
            Syncing live Soroban contract state &amp; indexed USDC events from Stellar Testnet...
          </div>
        ) : overviewError ? (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-6 text-sm text-rose-950">
            <p className="font-semibold">Unable to reach Indexer / Spend API ({String(overviewError)})</p>
            <p className="mt-1 text-xs">
              Ensure `pnpm dev` is running (`packages/indexer` on port 4022).
            </p>
          </div>
        ) : null}

        {/* ================================================================= */}
        {/* TAB 1: OVERVIEW & AGENT DETAIL                                    */}
        {/* ================================================================= */}
        {activeTab === "overview" && overview ? (
          <div className="space-y-6">
            <PolicyPlannerCard
              existingAgents={overview.agents}
              walletBalanceUsdc={overview.walletBalanceUsdc}
            />

            <section aria-labelledby="agents-section-heading" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 id="agents-section-heading" className="text-lg font-bold text-slate-900">
                  Agent Policies &amp; Real-Time Budget Utilization
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("register")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  Register New Agent
                </button>
              </div>

              {overview.agents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <p className="text-sm font-semibold text-slate-800">No agents registered yet</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Generate a local agent key with `npx @kryptwarden/sdk keygen` and sign its first spending policy.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {overview.agents.map((agent) => {
                    const budget = Number.parseFloat(agent.dailyBudgetUsdc) || 1;
                    const spentPct = Math.min(
                      100,
                      ((Number.parseFloat(agent.spentTodayUsdc) || 0) / budget) * 100
                    );
                    const heldPct = Math.min(
                      100 - spentPct,
                      ((Number.parseFloat(agent.reservedHoldsUsdc) || 0) / budget) * 100
                    );

                    return (
                      <article
                        key={agent.agentPublicKey}
                        className="kw-card flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-base font-bold text-slate-900">{agent.name}</h3>
                                <StatusBadge status={agent.status} />
                                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                                  Policy v{agent.policyVersion}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-slate-600">{agent.purpose}</p>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                            <KeyRound className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                            <code className="font-mono">
                              {agent.agentPublicKey.slice(0, 10)}...{agent.agentPublicKey.slice(-6)}
                            </code>
                          </div>

                          {/* Stacked Spend + Held + Remaining Bar */}
                          <div className="mt-4">
                            <div className="flex justify-between text-xs font-medium text-slate-700">
                              <span>
                                Spent: <strong className="font-mono">{agent.spentTodayUsdc} USDC</strong>
                                {Number.parseFloat(agent.reservedHoldsUsdc) > 0 ? (
                                  <span className="ml-2 text-amber-800">
                                    · Held: <strong className="font-mono">{agent.reservedHoldsUsdc} USDC</strong>
                                  </span>
                                ) : null}
                              </span>
                              <span className="font-mono">
                                {agent.remainingBudgetUsdc} / {agent.dailyBudgetUsdc} USDC left
                              </span>
                            </div>
                            <div
                              className="mt-1.5 flex h-3 w-full overflow-hidden rounded-full bg-slate-200"
                              role="img"
                              aria-label={`Budget usage: ${agent.spentTodayUsdc} spent, ${agent.reservedHoldsUsdc} held, ${agent.remainingBudgetUsdc} remaining out of ${agent.dailyBudgetUsdc} USDC`}
                            >
                              <div
                                style={{ width: `${spentPct}%` }}
                                className="bg-emerald-600 transition-all"
                              />
                              <div
                                style={{ width: `${heldPct}%` }}
                                className="bg-amber-500 transition-all"
                              />
                            </div>
                          </div>

                          {/* Policy Chips */}
                          <dl className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
                            <div>
                              <dt className="text-slate-500">Auto-Approve Limit</dt>
                              <dd className="font-mono font-semibold text-slate-900">
                                ≤ {agent.autoApproveLimitUsdc} USDC
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Hold Timeout</dt>
                              <dd className="font-mono font-semibold text-slate-900">
                                {Math.round(agent.approvalTimeoutSecs / 60)} min → Deny
                              </dd>
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                              <dt className="text-slate-500">Allowed Sellers</dt>
                              <dd className="truncate font-medium text-slate-900">
                                {agent.allowedSellers.map((s) => s.displayName).join(", ")}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAgentKey(
                                selectedAgentKey === agent.agentPublicKey
                                  ? null
                                  : agent.agentPublicKey
                              )
                            }
                            className="text-xs font-semibold text-slate-800 underline"
                          >
                            {selectedAgentKey === agent.agentPublicKey
                              ? "Hide Agent History"
                              : "View Agent Detail & History"}
                          </button>

                          {agent.status !== "Revoked" ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAgent(agent);
                                  setEditBudget(agent.dailyBudgetUsdc);
                                  setEditAutoLimit(agent.autoApproveLimitUsdc);
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                              >
                                Edit Policy
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleAgentPause(agent)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                              >
                                {agent.status === "Paused" ? (
                                  <>
                                    <PlayCircle className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                                    Resume
                                  </>
                                ) : (
                                  <>
                                    <PauseCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                                    Pause
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRevokingAgent(agent)}
                                className="rounded-lg border border-rose-700/40 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                              >
                                Revoke
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Screen 4: Expanded Single-Agent Detail Panel */}
            {selectedAgent ? (
              <section
                aria-labelledby="agent-detail-heading"
                className="kw-card rounded-xl border-2 border-slate-900 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
                  <div>
                    <h3 id="agent-detail-heading" className="text-base font-bold text-slate-900">
                      Agent Detail: {selectedAgent.name}
                    </h3>
                    <p className="font-mono text-xs text-slate-600">
                      {selectedAgent.agentPublicKey} · Expires{" "}
                      {new Date(selectedAgent.expiresAt * 1000).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterAgent(selectedAgent.agentPublicKey);
                      setActiveTab("ledger");
                    }}
                    className="text-xs font-semibold text-emerald-800 underline"
                  >
                    Open Full Filtered Ledger →
                  </button>
                </div>

                <div className="mt-4 space-y-2">
                  {overview.recentPayments
                    .filter((r) => r.agentPublicKey === selectedAgent.agentPublicKey)
                    .slice(0, 8)
                    .map((row) => (
                      <div
                        key={row.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <StatusBadge status={row.decision} />
                          <span className="font-semibold text-slate-900">
                            {row.sellerDisplayName}
                          </span>
                          <span className="text-slate-600">{row.reason}</span>
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="font-mono font-bold text-slate-900">
                            {row.amountUsdc} USDC
                          </span>
                          <a
                            href={row.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-emerald-800 underline"
                          >
                            {row.decision === "Rejected" ? "Event Tx" : "Settlement Tx"}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {/* ================================================================= */}
        {/* TAB 2: APPROVALS INBOX                                            */}
        {/* ================================================================= */}
        {activeTab === "inbox" && overview ? (
          <section aria-labelledby="inbox-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="inbox-heading" className="text-lg font-bold text-slate-900">
                  Owner Approvals Inbox
                </h2>
                <p className="text-xs text-slate-600">
                  Over-limit x402 requests reserve budget immediately and wait for your wallet signature. Unanswered holds automatically expire and fail closed.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Clock className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Auto-refreshing every 3s
              </span>
            </div>

            {overview.holds.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-slate-900">Inbox Zero — No Held Payments</p>
                <p className="mt-1 text-xs text-slate-600">
                  When an agent requests an API above its auto-approve limit, it appears here in real time.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {overview.holds.map((hold) => {
                  const matchingAgent = overview.agents.find(
                    (a) => a.agentPublicKey === hold.agentPublicKey
                  );
                  const currentSpent = Number.parseFloat(matchingAgent?.spentTodayUsdc || "0");
                  const holdAmt = Number.parseFloat(hold.amountUsdc || "0");
                  const dailyCap = Number.parseFloat(matchingAgent?.dailyBudgetUsdc || "5");
                  const minsLeft = Math.floor(hold.secondsLeft / 60);
                  const secsLeft = hold.secondsLeft % 60;

                  return (
                    <article
                      key={hold.id}
                      className={`kw-card rounded-xl border p-5 shadow-xs ${
                        hold.status === "Pending"
                          ? "border-2 border-amber-600 bg-white"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-500">
                              HOLD #{hold.id}
                            </span>
                            <StatusBadge status={hold.status} />
                            {hold.status === "Pending" ? (
                              <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-xs font-semibold text-amber-950">
                                Auto-denies in {minsLeft}m {String(secsLeft).padStart(2, "0")}s
                              </span>
                            ) : null}
                          </div>
                          <h3 className="text-base font-bold text-slate-900">
                            {hold.agentName} →{" "}
                            <span className="text-emerald-900">{hold.sellerDisplayName}</span>
                          </h3>
                          <p className="font-mono text-xs text-slate-600">
                            Seller: {hold.sellerAddress}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="font-mono text-2xl font-bold text-slate-900">
                            {hold.amountUsdc} USDC
                          </p>
                          <p className="text-xs text-slate-600">
                            Budget impact: {currentSpent.toFixed(2)} →{" "}
                            <strong>{(currentSpent + holdAmt).toFixed(2)}</strong> /{" "}
                            {dailyCap.toFixed(2)} USDC
                          </p>
                        </div>
                      </div>

                      {hold.status === "Pending" ? (
                        <div className="mt-5 flex flex-wrap items-center justify-end gap-4 border-t border-slate-200 pt-4">
                          {/* Impossible-to-confuse Approve vs. Deny buttons (Section 5 Brief) */}
                          <button
                            type="button"
                            onClick={() => void handleHoldDecision(hold, "deny")}
                            disabled={busyAction !== null}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-lg border-2 border-rose-700 bg-white px-5 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            {busyAction === `deny-${hold.id}`
                              ? "Signing Denial..."
                              : "Deny & Release Budget"}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleHoldDecision(hold, "approve")}
                            disabled={busyAction !== null}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-emerald-700 px-6 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            {busyAction === `approve-${hold.id}`
                              ? "Awaiting Wallet Signature..."
                              : `Approve ${hold.amountUsdc} USDC (Sign)`}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* ================================================================= */}
        {/* TAB 3: REGISTER AGENT & POLICY PLANNER                            */}
        {/* ================================================================= */}
        {activeTab === "register" ? (
          <div className="space-y-6">
            <PolicyPlannerCard
              existingAgents={overview?.agents ?? []}
              walletBalanceUsdc={overview?.walletBalanceUsdc ?? "0.00"}
              draftDailyBudgetUsdc={regDailyBudget}
              draftAutoLimitUsdc={regAutoLimit}
              includeDraft={true}
            />

            <section
              aria-labelledby="register-agent-heading"
              className="kw-card rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div className="border-b border-slate-200 pb-4">
                <h2 id="register-agent-heading" className="text-lg font-bold text-slate-900">
                  Register AI Agent &amp; Sign On-Chain Policy
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Generate the agent keypair locally (`npx @kryptwarden/sdk keygen`) so its private key never touches any server.
                </p>
              </div>

              <form
                onSubmit={(e) => void handleRegisterAgent(e)}
                aria-labelledby="register-agent-heading"
                className="mt-5 space-y-6"
                noValidate
              >
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="agent-name" className="text-sm font-semibold text-slate-900">
                      Agent Name <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="agent-name"
                      name="agentName"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => {
                        setRegName(e.target.value);
                        if (regErrors.name) setRegErrors((p) => ({ ...p, name: "" }));
                      }}
                      onBlur={() => {
                        if (!regName.trim()) {
                          setRegErrors((p) => ({ ...p, name: "Agent name is required." }));
                        }
                      }}
                      aria-invalid={Boolean(regErrors.name)}
                      aria-describedby="agent-name-help"
                      className="kw-input"
                    />
                    <span id="agent-name-help" className="text-xs text-slate-600">
                      {regErrors.name ? (
                        <strong className="text-rose-800">{regErrors.name}</strong>
                      ) : (
                        "Human-readable label shown in your Approvals Inbox and Spend Ledger."
                      )}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="agent-purpose" className="text-sm font-semibold text-slate-900">
                      Purpose / Mandate
                    </label>
                    <input
                      id="agent-purpose"
                      name="agentPurpose"
                      type="text"
                      value={regPurpose}
                      onChange={(e) => setRegPurpose(e.target.value)}
                      className="kw-input"
                    />
                    <span className="text-xs text-slate-600">
                      What APIs or data this agent is authorized to purchase.
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="agent-pubkey" className="text-sm font-semibold text-slate-900">
                      Agent Ed25519 Public Key (G...) <span aria-hidden="true">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateBrowserAgentKey}
                      className="text-xs font-semibold text-emerald-800 underline"
                    >
                      Generate Local Test Keypair in Browser
                    </button>
                  </div>
                  <input
                    id="agent-pubkey"
                    name="agentPublicKey"
                    type="text"
                    required
                    value={regAgentPubKey}
                    onChange={(e) => {
                      setRegAgentPubKey(e.target.value);
                      if (regErrors.pubKey) setRegErrors((p) => ({ ...p, pubKey: "" }));
                    }}
                    onBlur={() => {
                      if (
                        regAgentPubKey.trim() &&
                        !StellarSdk.StrKey.isValidEd25519PublicKey(regAgentPubKey.trim())
                      ) {
                        setRegErrors((p) => ({
                          ...p,
                          pubKey: "Must be a valid 56-character Stellar G... public key.",
                        }));
                      }
                    }}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="GA5AJS25Q4JXCYFCRZOSC4JF2CBTWTPLLJHCIY2BQYC4O7RGTFQUP57J"
                    aria-invalid={Boolean(regErrors.pubKey)}
                    aria-describedby="agent-pubkey-help"
                    className="kw-input font-mono text-sm"
                  />
                  <span id="agent-pubkey-help" className="text-xs text-slate-600">
                    {regErrors.pubKey ? (
                      <strong className="text-rose-800">{regErrors.pubKey}</strong>
                    ) : (
                      "Requires 0 XLM. Used solely inside Soroban __check_auth to verify x402 payment signatures."
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="daily-budget" className="text-sm font-semibold text-slate-900">
                      Daily Budget (USDC) <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="daily-budget"
                      name="dailyBudget"
                      type="text"
                      inputMode="decimal"
                      required
                      value={regDailyBudget}
                      onChange={(e) => {
                        setRegDailyBudget(e.target.value);
                        if (regErrors.dailyBudget) setRegErrors((p) => ({ ...p, dailyBudget: "" }));
                      }}
                      className="kw-input font-mono"
                    />
                    {regErrors.dailyBudget ? (
                      <span className="text-xs font-semibold text-rose-800">
                        {regErrors.dailyBudget}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="auto-limit" className="text-sm font-semibold text-slate-900">
                      Auto-Approve Limit (USDC) <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="auto-limit"
                      name="autoApproveLimit"
                      type="text"
                      inputMode="decimal"
                      required
                      value={regAutoLimit}
                      onChange={(e) => {
                        setRegAutoLimit(e.target.value);
                        if (regErrors.autoLimit) setRegErrors((p) => ({ ...p, autoLimit: "" }));
                      }}
                      className="kw-input font-mono"
                    />
                    <span className="text-xs text-slate-600">
                      {regErrors.autoLimit ? (
                        <strong className="text-rose-800">{regErrors.autoLimit}</strong>
                      ) : (
                        "Set 0.00 to hold every payment for approval."
                      )}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="expiry-days" className="text-sm font-semibold text-slate-900">
                      Key Expiry (Days)
                    </label>
                    <input
                      id="expiry-days"
                      name="expiryDays"
                      type="text"
                      inputMode="numeric"
                      value={regExpiryDays}
                      onChange={(e) => setRegExpiryDays(e.target.value)}
                      className="kw-input font-mono"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="timeout-mins" className="text-sm font-semibold text-slate-900">
                      Hold Timeout (Minutes)
                    </label>
                    <input
                      id="timeout-mins"
                      name="timeoutMins"
                      type="text"
                      inputMode="numeric"
                      value={regTimeoutMins}
                      onChange={(e) => setRegTimeoutMins(e.target.value)}
                      className="kw-input font-mono"
                    />
                  </div>
                </div>

                <fieldset className="rounded-xl border border-slate-300 p-4">
                  <legend className="px-2 text-sm font-semibold text-slate-900">
                    Allowed Seller Addresses (On-Chain Allowlist)
                  </legend>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {STELLAR_CONFIG.defaultSellers.map((seller) => {
                      const checked = regSelectedSellers.includes(seller.address);
                      const cbId = `seller-${seller.alias}`;
                      return (
                        <div
                          key={seller.address}
                          className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3"
                        >
                          <input
                            id={cbId}
                            name="allowedSellers"
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setRegSelectedSellers((p) => [...p, seller.address]);
                              } else {
                                setRegSelectedSellers((p) =>
                                  p.filter((x) => x !== seller.address)
                                );
                              }
                            }}
                            className="h-5 w-5 accent-slate-900"
                          />
                          <label htmlFor={cbId} className="cursor-pointer text-xs">
                            <span className="block font-bold text-slate-900">{seller.alias}</span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {seller.address.slice(0, 8)}...{seller.address.slice(-4)}
                            </span>
                          </label>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3">
                    <label
                      htmlFor="custom-seller-addr"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Additional Seller Stellar Address (Optional G...)
                    </label>
                    <input
                      id="custom-seller-addr"
                      name="customSeller"
                      type="text"
                      value={regCustomSeller}
                      onChange={(e) => setRegCustomSeller(e.target.value)}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="G..."
                      className="kw-input mt-1 font-mono text-xs"
                    />
                  </div>
                  {regErrors.sellers ? (
                    <p className="mt-2 text-xs font-semibold text-rose-800">{regErrors.sellers}</p>
                  ) : null}
                </fieldset>

                {/* Plain-Language Policy Summary (Required by Section 5 Screen 3) */}
                <div className="rounded-xl border border-emerald-700/30 bg-emerald-50/70 p-4 text-sm text-slate-900">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                    Plain-Language On-Chain Policy Summary
                  </p>
                  <p className="mt-1">
                    <strong>{regName || "This agent"}</strong> may spend at most{" "}
                    <strong className="font-mono">{regDailyBudget || "0.00"} USDC</strong> per UTC day across{" "}
                    <strong>
                      {regSelectedSellers.length + (regCustomSeller.trim() ? 1 : 0)} approved seller(s)
                    </strong>
                    . Payments at or under{" "}
                    <strong className="font-mono">{regAutoLimit || "0.00"} USDC</strong> settle immediately via x402; larger payments are held up to{" "}
                    <strong>{regTimeoutMins || "10"} minutes</strong> for your wallet signature and denied automatically if unanswered. This agent key expires automatically in{" "}
                    <strong>{regExpiryDays || "30"} days</strong>.
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyAction === "register-agent"}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
                  >
                    <Shield className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    {busyAction === "register-agent"
                      ? "Awaiting Owner Signature..."
                      : `Sign & Register (${regDailyBudget || "0.00"} USDC/day Cap)`}
                  </button>
                </div>
              </form>
            </section>
          </div>
        ) : null}

        {/* ================================================================= */}
        {/* TAB 4: SPEND LEDGER & RECONCILIATION                              */}
        {/* ================================================================= */}
        {activeTab === "ledger" && overview ? (
          <section aria-labelledby="ledger-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="ledger-heading" className="text-lg font-bold text-slate-900">
                  On-Chain Spend Ledger &amp; Audit Proofs
                </h2>
                <p className="text-xs text-slate-600">
                  Settled USDC transfers and signed rejection events ("Event only" — rejected attempts never count toward spent budget).
                </p>
              </div>
              <ReconciliationBadge
                matched={overview.reconciliation.matched}
                checkedAt={overview.reconciliation.checkedAt}
              />
            </div>

            {/* Semantic <search> filter controls (modern-web-guidance: forms) */}
            <search className="kw-card rounded-xl border border-slate-200 bg-white p-4">
              <form
                onSubmit={(e) => e.preventDefault()}
                className="grid grid-cols-1 gap-4 sm:grid-cols-4"
              >
                <div>
                  <label htmlFor="filter-agent" className="block text-xs font-semibold text-slate-700">
                    Filter by Agent
                  </label>
                  <select
                    id="filter-agent"
                    name="agent"
                    value={filterAgent}
                    onChange={(e) => setFilterAgent(e.target.value)}
                    className="kw-select mt-1 text-sm"
                  >
                    <option value="all">All Agents</option>
                    {overview.agents.map((a) => (
                      <option key={a.agentPublicKey} value={a.agentPublicKey}>
                        {a.name} ({a.agentPublicKey.slice(0, 6)}...)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="filter-seller" className="block text-xs font-semibold text-slate-700">
                    Filter by Seller
                  </label>
                  <select
                    id="filter-seller"
                    name="seller"
                    value={filterSeller}
                    onChange={(e) => setFilterSeller(e.target.value)}
                    className="kw-select mt-1 text-sm"
                  >
                    <option value="all">All Sellers</option>
                    {uniqueSellerNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="filter-decision"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Filter by Decision
                  </label>
                  <select
                    id="filter-decision"
                    name="decision"
                    value={filterDecision}
                    onChange={(e) => setFilterDecision(e.target.value)}
                    className="kw-select mt-1 text-sm"
                  >
                    <option value="all">All Decisions</option>
                    <option value="Settled">Settled Only</option>
                    <option value="Rejected">Rejected Attempts Only</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterAgent("all");
                      setFilterSeller("all");
                      setFilterDecision("all");
                    }}
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-slate-100 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                  >
                    Reset Filters
                  </button>
                </div>
              </form>
            </search>

            {/* Responsive @container table (modern-web-guidance: responsive-table) */}
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="spend-ledger-caption"
              className="ledger-table-wrapper"
            >
              <table className="ledger-table text-left text-sm">
                <caption id="spend-ledger-caption" className="sr-only">
                  Agent payments, holds, and on-chain policy decisions
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <th className="px-4 py-3">Time &amp; Agent</th>
                    <th className="px-4 py-3">Seller</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Decision</th>
                    <th className="px-4 py-3">Reason &amp; Policy</th>
                    <th className="px-4 py-3">On-Chain Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredLedger.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-600">
                        No matching spend or rejection events found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredLedger.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <th scope="row" className="px-4 py-3 font-medium text-slate-900">
                          <div className="text-xs font-bold">{row.agentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {new Date(row.timestamp * 1000).toLocaleTimeString()} · L#{row.ledgerSeq}
                          </div>
                        </th>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-slate-900">
                            {row.sellerDisplayName}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs uppercase text-slate-700">
                          {row.paymentMethod}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {row.amountUsdc} USDC
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={row.decision} />
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {row.reason}{" "}
                          <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                            v{row.policyVersion}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <a
                            href={row.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-800 underline"
                          >
                            {row.decision === "Rejected" ? "Event Only" : `${row.txHash.slice(0, 8)}...`}
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {/* ================================================================= */}
        {/* TAB 5: WALLET SETUP, KILL SWITCH & SDK QUICKSTART                 */}
        {/* ================================================================= */}
        {activeTab === "setup" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Screen 2: Set Up & Fund Wallet */}
            <section
              aria-labelledby="setup-wallet-heading"
              className="kw-card space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div>
                <h2 id="setup-wallet-heading" className="text-lg font-bold text-slate-900">
                  Set Up &amp; Fund KryptWarden Smart Wallet
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Deploy your own isolated Soroban Custom Account via `KryptWardenFactory` in one wallet signature and fund it with Circle Testnet USDC.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">Step 1: Deploy Smart Wallet</p>
                <p className="mt-1 text-xs text-slate-600">
                  Factory Contract:{" "}
                  <code className="font-mono">{STELLAR_CONFIG.factoryContractId.slice(0, 12)}...</code>
                </p>
                <button
                  type="button"
                  onClick={() => void handleDeploySmartWallet()}
                  disabled={busyAction === "deploy-wallet"}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <PlusCircle className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  {busyAction === "deploy-wallet"
                    ? "Deploying on Stellar Testnet..."
                    : "Deploy New KryptWarden Wallet (1 Signature)"}
                </button>
              </div>

              <form onSubmit={(e) => void handleFundWalletUsdc(e)} className="space-y-3">
                <label htmlFor="fund-usdc-input" className="block text-sm font-semibold text-slate-900">
                  Step 2: Deposit Testnet USDC into Smart Wallet
                </label>
                <div className="flex gap-2">
                  <input
                    id="fund-usdc-input"
                    name="fundAmountUsdc"
                    type="text"
                    inputMode="decimal"
                    value={fundAmountUsdc}
                    onChange={(e) => setFundAmountUsdc(e.target.value)}
                    className="kw-input font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busyAction === "fund-wallet"}
                    className="min-h-[48px] shrink-0 rounded-lg bg-emerald-700 px-5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    Fund {fundAmountUsdc} USDC
                  </button>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <a
                    href="https://faucet.circle.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                  >
                    Get Testnet USDC (Circle Official Faucet)
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <a
                    href="https://lab.stellar.org/account/fund?network=test"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 underline"
                  >
                    Stellar Lab Account &amp; Trustline Helper
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </form>
            </section>

            {/* Screen 8: Emergency Kill Switch & Withdraw Unreserved USDC */}
            <section
              aria-labelledby="security-controls-heading"
              className="kw-card space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div>
                <h2 id="security-controls-heading" className="text-lg font-bold text-slate-900">
                  Treasury Recovery &amp; Emergency Kill Switch
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Powered by OpenZeppelin `Ownable` (2-step) and `Pausable` (`v0.8.0`). Only your owner wallet can move unreserved funds or toggle global pause.
                </p>
              </div>

              <div className="rounded-xl border border-red-700/35 bg-red-50/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-red-950">
                      Global Agent Kill Switch (`Pausable`)
                    </h3>
                    <p className="mt-1 text-xs text-red-900">
                      Freezes every registered agent on this smart wallet in one signed transaction while keeping owner withdrawals enabled.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      overview?.paused
                        ? void handleGlobalKillSwitch()
                        : setConfirmKillSwitchOpen(true)
                    }
                    className="shrink-0 rounded-lg bg-red-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-900"
                  >
                    {overview?.paused ? "Resume All Agents" : "Pause All Agents"}
                  </button>
                </div>
              </div>

              <form onSubmit={(e) => void handleWithdrawUnreserved(e)} className="space-y-3">
                <label
                  htmlFor="withdraw-usdc-input"
                  className="block text-sm font-semibold text-slate-900"
                >
                  Withdraw Unreserved USDC ({overview?.unreservedBalanceUsdc ?? "0.00"} USDC Available)
                </label>
                <div className="flex gap-2">
                  <input
                    id="withdraw-usdc-input"
                    name="withdrawAmountUsdc"
                    type="text"
                    inputMode="decimal"
                    value={withdrawAmountUsdc}
                    onChange={(e) => setWithdrawAmountUsdc(e.target.value)}
                    className="kw-input font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busyAction === "withdraw"}
                    className="min-h-[48px] shrink-0 rounded-lg border border-slate-900 bg-white px-5 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60"
                  >
                    Withdraw {withdrawAmountUsdc} USDC
                  </button>
                </div>
                <p className="text-xs text-slate-600">
                  Pending holds stay 1:1 reserved on-chain until approved, denied, or expired.
                </p>
              </form>
            </section>

            {/* Developer SDK One-Function Quickstart */}
            <section
              aria-labelledby="sdk-quickstart-heading"
              className="kw-card rounded-xl border border-slate-200 bg-slate-900 p-6 text-slate-100 lg:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  <h2 id="sdk-quickstart-heading" className="text-base font-bold text-white">
                    One-Call Agent Integration (`@kryptwarden/sdk`)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `npx @kryptwarden/sdk keygen --out .env.agent`
                    );
                    setTxBanner({
                      kind: "info",
                      message: "Copied SDK keygen CLI command to clipboard.",
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy CLI Keygen
                </button>
              </div>

              <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
{`// 1. Generate local agent keypair (0 XLM needed — secret stays on agent machine):
// $ npx @kryptwarden/sdk keygen --out .env.agent

import { createKryptWarden } from "@kryptwarden/sdk";

const kw = createKryptWarden({
  walletAddress: "${activeWalletId}",
  agentSecretKey: process.env.KW_AGENT_SECRET_KEY!,
  network: "stellar:testnet",
});

// 2. Drop-in fetch replacement: auto-settles <= limit, waits on owner hold > limit!
const response = await kw.fetch("https://demo.kryptwarden.xyz/paid/search?q=stellar");
const data = await response.json();`}
              </pre>
            </section>
          </div>
        ) : null}
      </main>

      {/* Modal 1: Edit Agent Policy */}
      <ModalDialog
        open={Boolean(editingAgent)}
        onClose={() => setEditingAgent(null)}
        title={`Edit Policy — ${editingAgent?.name ?? ""}`}
        subtitle="Requires owner wallet signature; increments on-chain policy_version."
      >
        <form onSubmit={(e) => void handleSaveEditedPolicy(e)} className="space-y-4">
          <div>
            <label htmlFor="edit-budget" className="block text-sm font-semibold text-slate-900">
              New Daily Budget (USDC)
            </label>
            <input
              id="edit-budget"
              name="editBudget"
              type="text"
              inputMode="decimal"
              autoFocus
              value={editBudget}
              onChange={(e) => setEditBudget(e.target.value)}
              className="kw-input mt-1 font-mono"
            />
          </div>

          <div>
            <label htmlFor="edit-auto-limit" className="block text-sm font-semibold text-slate-900">
              New Auto-Approve Limit per Payment (USDC)
            </label>
            <input
              id="edit-auto-limit"
              name="editAutoLimit"
              type="text"
              inputMode="decimal"
              value={editAutoLimit}
              onChange={(e) => setEditAutoLimit(e.target.value)}
              className="kw-input mt-1 font-mono"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditingAgent(null)}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction === "update-policy"}
              className="min-h-[44px] rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Sign Policy Update
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal 2: Destructive Revoke Agent Confirmation (autoFocus on safe Cancel button!) */}
      <ModalDialog
        open={Boolean(revokingAgent)}
        onClose={() => setRevokingAgent(null)}
        title={`Revoke ${revokingAgent?.name ?? "Agent"}?`}
        subtitle="Permanent on-chain credential revocation"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <p>
            Revoking this agent permanently blocks its `ed25519` key inside `__check_auth` and immediately cancels any pending holds, releasing reserved USDC back to your wallet.
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              autoFocus
              onClick={() => setRevokingAgent(null)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              Keep Active (Cancel)
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmRevokeAgent()}
              className="min-h-[44px] rounded-lg bg-rose-700 px-5 text-sm font-semibold text-white hover:bg-rose-800"
            >
              Sign &amp; Permanently Revoke
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Modal 3: Emergency Global Kill Switch Confirmation (autoFocus on safe Cancel button!) */}
      <ModalDialog
        open={confirmKillSwitchOpen}
        onClose={() => setConfirmKillSwitchOpen(false)}
        title="Engage Global Agent Kill Switch?"
        subtitle="OpenZeppelin Pausable emergency stop"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-600/40 bg-amber-50 p-3 text-xs text-amber-950">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              Every agent registered on this smart wallet will be unable to settle x402 payments or open holds until you sign `unpause`.
            </span>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              autoFocus
              onClick={() => setConfirmKillSwitchOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleGlobalKillSwitch()}
              className="min-h-[44px] rounded-lg bg-red-800 px-5 text-sm font-semibold text-white hover:bg-red-900"
            >
              Sign &amp; Pause All Agents
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
