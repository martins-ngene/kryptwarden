import crypto from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { getNetworkPassphrase, getRpcUrl, getUsdcAddress } from "@x402/stellar";
import type { Network } from "@x402/core/types";

import {
  readAgentSummary,
  readHold,
  readWalletPaused,
  type OnChainAgentSummary,
} from "./chain.js";
import {
  KryptWardenPaymentError,
  KwContractErrorCode,
  extractContractErrorCode,
  formatStroopsToUsdc,
  mapContractErrorToSdkCode,
  type KryptWardenErrorCode,
} from "./errors.js";
import { KryptWardenStellarClientScheme } from "./scheme.js";
import { buildSignedAgentIntent } from "./xdr.js";

export interface HoldLifecycleNotification {
  holdId: number;
  seller: string;
  amountStroops: string;
  amountUsdc: string;
  expiresAt: number;
  txHash?: string;
}

export interface KryptWardenConfig {
  /** Deployed KryptWarden custom-account contract ID (`C...`) */
  walletAddress: string;
  /** Agent's local Ed25519 secret key (`S...`) — never leaves this process */
  agentSecretKey: string;
  /** CAIP-2 Stellar network ID (`stellar:testnet` or `stellar:pubnet`) */
  network?: Network;
  /** Optional custom Soroban RPC URL */
  rpcUrl?: string;
  /**
   * Hold & Rejection Relayer base URL. Defaults to `FACILITATOR_URL` from the environment, then to
   * the hosted Testnet relayer (`https://pay.kryptwarden.xyz`). Required on any other network.
   */
  relayerUrl?: string;
  /** Expected SEP-41 USDC SAC contract ID (defaults to network Circle USDC SAC) */
  usdcAssetAddress?: string;
  /** Polling interval while waiting on an owner-approved hold (ms, default 2000) */
  holdPollIntervalMs?: number;
  /** Optional max client wait time on a hold before failing closed (ms) */
  maxHoldWaitMs?: number;
  /** Optional underlying fetch implementation */
  fetchImpl?: typeof globalThis.fetch;
  /** Optional lifecycle hook invoked when an over-limit payment enters Hold state */
  onHoldCreated?: (info: HoldLifecycleNotification) => void;
}

interface Parsed402Challenge {
  payTo: string;
  amount: string;
  asset: string;
  network: string;
}

function parse402Requirements(res: Response, bodyText: string, targetNetwork: string): Parsed402Challenge {
  // x402 v2 encodes PaymentRequired in `PAYMENT-REQUIRED` base64 header or JSON body
  const headerVal = res.headers.get("payment-required") || res.headers.get("x-payment-required");
  let parsed: any = null;
  if (headerVal) {
    try {
      parsed = JSON.parse(Buffer.from(headerVal, "base64").toString("utf8"));
    } catch {
      try {
        parsed = JSON.parse(headerVal);
      } catch {
        // fall through to body
      }
    }
  }
  if (!parsed && bodyText) {
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // ignore
    }
  }

  const accepts: any[] = Array.isArray(parsed?.accepts) ? parsed.accepts : [];
  const matching =
    accepts.find((a) => a?.network === targetNetwork && a?.scheme === "exact") ?? accepts[0];
  if (!matching || !matching.payTo || !matching.amount || !matching.asset) {
    throw new Error("Unable to parse valid Stellar x402 PaymentRequirements from 402 response");
  }
  return {
    payTo: String(matching.payTo),
    amount: String(matching.amount),
    asset: String(matching.asset),
    network: String(matching.network),
  };
}

export function extractSettlementTxHash(res: Response): string | undefined {
  const header = res.headers.get("payment-response") || res.headers.get("x-payment-response");
  if (!header) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    return decoded?.transaction || decoded?.txHash || undefined;
  } catch {
    try {
      const decoded = JSON.parse(header);
      return decoded?.transaction || decoded?.txHash || undefined;
    } catch {
      return undefined;
    }
  }
}

export interface KryptWardenClient {
  readonly walletAddress: string;
  readonly agentPublicKey: string;
  readonly network: Network;
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  getSummary: () => Promise<OnChainAgentSummary>;
}

/** Hosted KryptWarden hold & rejection relayer for Stellar Testnet. */
export const DEFAULT_TESTNET_RELAYER_URL = "https://pay.kryptwarden.xyz";

/**
 * Relayer URL precedence: explicit config → `FACILITATOR_URL` env → hosted Testnet relayer.
 * There is no hosted relayer for other networks, so one must be configured explicitly there.
 */
export function resolveRelayerUrl(network: Network, explicit?: string): string {
  const fromEnv = typeof process !== "undefined" ? process.env?.FACILITATOR_URL : undefined;
  const url =
    explicit?.trim() ||
    fromEnv?.trim() ||
    (network === ("stellar:testnet" as Network) ? DEFAULT_TESTNET_RELAYER_URL : "");
  if (!url) {
    throw new Error(
      `No KryptWarden relayer configured for ${network}. Pass \`relayerUrl\` to createKryptWarden() or set FACILITATOR_URL.`
    );
  }
  return url.replace(/\/+$/, "");
}

export function createKryptWarden(config: KryptWardenConfig): KryptWardenClient {
  if (!StrKey.isValidContract(config.walletAddress)) {
    throw new Error(`Invalid KryptWarden wallet contract address: ${config.walletAddress}`);
  }
  const agentKp = Keypair.fromSecret(config.agentSecretKey);
  const agentPublicKey = agentKp.publicKey();
  const network: Network = config.network ?? ("stellar:testnet" as Network);
  const networkPassphrase = getNetworkPassphrase(network);
  const rpcUrl = config.rpcUrl ?? getRpcUrl(network);
  const expectedUsdc = config.usdcAssetAddress ?? getUsdcAddress(network);
  const relayerUrl = resolveRelayerUrl(network, config.relayerUrl);
  const pollMs = config.holdPollIntervalMs ?? 2_000;
  const baseFetch = config.fetchImpl ?? globalThis.fetch;

  async function reportRejectionBestEffort(
    seller: string,
    amountStroops: bigint,
    reasonCode: KwContractErrorCode,
    requestIdBytes: Uint8Array
  ): Promise<string | undefined> {
    try {
      const rpcServer = new (await import("@stellar/stellar-sdk")).rpc.Server(rpcUrl, {
        allowHttp: rpcUrl.startsWith("http://"),
      });
      const latest = await rpcServer.getLatestLedger();
      const signed = buildSignedAgentIntent({
        domain: "KW_REJ1",
        networkPassphrase,
        walletAddress: config.walletAddress,
        agentSecretKey: config.agentSecretKey,
        sellerAddress: seller,
        amountStroops,
        reasonCode,
        requestIdBytes,
        maxLedger: latest.sequence + 30,
      });
      const resp = await baseFetch(`${relayerUrl}/relayer/rejection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signed),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { txHash?: string };
        return data.txHash;
      }
    } catch {
      // Best-effort audit telemetry; policy rejection itself ALWAYS fails closed regardless
    }
    return undefined;
  }

  function makeSingleAttemptPaidFetch(requestIdBytes: Uint8Array, holdId?: number) {
    const scheme = new KryptWardenStellarClientScheme({
      walletAddress: config.walletAddress,
      agentSecretKey: config.agentSecretKey,
      rpcUrl,
      getAuthMetadata: () => ({ requestIdBytes, holdId }),
    });
    return wrapFetchWithPaymentFromConfig(baseFetch, {
      schemes: [{ network, client: scheme }],
      spendControls: false,
    });
  }

  async function kwFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const requestIdBytes = crypto.randomBytes(32);
    const requestIdHex = Buffer.from(requestIdBytes).toString("hex");

    // Step 1: Probe endpoint — non-402 responses pass straight through untouched
    const initialRes = await baseFetch(input, init);
    if (initialRes.status !== 402) {
      return initialRes;
    }

    const initialBody = await initialRes.text();
    let challenge: Parsed402Challenge;
    try {
      challenge = parse402Requirements(initialRes, initialBody, network);
    } catch (err) {
      throw new KryptWardenPaymentError({
        code: "FACILITATOR_ERROR",
        message: err instanceof Error ? err.message : "Malformed 402 payment requirements",
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
      });
    }

    const amountStroops = BigInt(challenge.amount);
    const amountUsdc = formatStroopsToUsdc(amountStroops);

    if (challenge.asset !== expectedUsdc || amountStroops <= 0n) {
      throw new KryptWardenPaymentError({
        code: "FACILITATOR_ERROR",
        message: `Unsupported settlement asset (${challenge.asset}) or non-positive amount`,
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
        seller: challenge.payTo,
        amountStroops: challenge.amount,
        amountUsdc,
      });
    }

    // Step 2: Check on-chain policy state so out-of-policy attempts fail closed with exact typed errors
    const paused = await readWalletPaused(rpcUrl, networkPassphrase, config.walletAddress);
    if (paused) {
      throw new KryptWardenPaymentError({
        code: "WALLET_PAUSED",
        message: "KryptWarden wallet emergency kill switch is active",
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
        seller: challenge.payTo,
        amountStroops: challenge.amount,
        amountUsdc,
        contractErrorCode: KwContractErrorCode.WalletPaused,
      });
    }

    let summary: OnChainAgentSummary;
    try {
      summary = await readAgentSummary(
        rpcUrl,
        networkPassphrase,
        config.walletAddress,
        agentPublicKey
      );
    } catch {
      throw new KryptWardenPaymentError({
        code: "AGENT_REVOKED",
        message: "Agent public key is not registered on this KryptWarden wallet",
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
        seller: challenge.payTo,
        amountStroops: challenge.amount,
        amountUsdc,
        contractErrorCode: KwContractErrorCode.AgentNotFound,
      });
    }

    const failPolicy = async (
      code: KryptWardenErrorCode,
      contractCode: KwContractErrorCode,
      msg: string
    ): Promise<never> => {
      const rejTx = await reportRejectionBestEffort(
        challenge.payTo,
        amountStroops,
        contractCode,
        requestIdBytes
      );
      throw new KryptWardenPaymentError({
        code,
        message: msg,
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
        seller: challenge.payTo,
        amountStroops: challenge.amount,
        amountUsdc,
        txHash: rejTx,
        contractErrorCode: contractCode,
      });
    };

    if (summary.status === "Revoked") {
      return failPolicy("AGENT_REVOKED", KwContractErrorCode.AgentNotActive, "Agent has been revoked");
    }
    if (summary.status === "Paused") {
      return failPolicy("AGENT_PAUSED", KwContractErrorCode.AgentNotActive, "Agent is currently paused");
    }
    if (summary.isExpired) {
      return failPolicy("AGENT_EXPIRED", KwContractErrorCode.AgentExpired, "Agent key has passed its expiry timestamp");
    }
    if (!summary.policy.allowedSellers.includes(challenge.payTo)) {
      return failPolicy(
        "REJECTED_SELLER",
        KwContractErrorCode.SellerNotAllowed,
        `Seller ${challenge.payTo} is not on this agent's allowlist`
      );
    }
    if (amountStroops > summary.remainingBudgetStroops) {
      return failPolicy(
        "REJECTED_BUDGET",
        KwContractErrorCode.BudgetExceeded,
        `Payment of ${amountUsdc} USDC exceeds remaining daily budget (${formatStroopsToUsdc(summary.remainingBudgetStroops)} USDC)`
      );
    }

    // Step 3A: Fast Path — Auto-Approved Payment (amount <= auto_approve_limit)
    if (amountStroops <= summary.policy.autoApproveLimitStroops) {
      try {
        const paidFetch = makeSingleAttemptPaidFetch(requestIdBytes, undefined);
        const paidRes = await paidFetch(input, {
          ...init,
          headers: {
            ...(init?.headers ?? {}),
            "X-KW-Request-Id": requestIdHex,
          },
        });
        if (paidRes.status === 402) {
          throw new Error("x402 settlement rejected by facilitator or server");
        }
        return paidRes;
      } catch (err) {
        if (err instanceof KryptWardenPaymentError) throw err;
        const raw = err instanceof Error ? err.message : String(err);
        const parsedCode = extractContractErrorCode(raw);
        throw new KryptWardenPaymentError({
          code: parsedCode ? mapContractErrorToSdkCode(parsedCode) : "FACILITATOR_ERROR",
          message: raw,
          requestId: requestIdHex,
          agentPublicKey,
          walletAddress: config.walletAddress,
          seller: challenge.payTo,
          amountStroops: challenge.amount,
          amountUsdc,
          contractErrorCode: parsedCode,
        });
      }
    }

    // Step 3B: Over-Limit Hold Path — Submit signed `request_hold` via fee-sponsoring Hold Relayer
    const rpcServer = new (await import("@stellar/stellar-sdk")).rpc.Server(rpcUrl, {
      allowHttp: rpcUrl.startsWith("http://"),
    });
    const latestLedger = await rpcServer.getLatestLedger();
    const holdReqNonce = crypto.randomBytes(32);
    const signedHold = buildSignedAgentIntent({
      domain: "KW_HOLD1",
      networkPassphrase,
      walletAddress: config.walletAddress,
      agentSecretKey: config.agentSecretKey,
      sellerAddress: challenge.payTo,
      amountStroops,
      requestIdBytes: holdReqNonce,
      maxLedger: latestLedger.sequence + 30,
    });

    const holdResp = await baseFetch(`${relayerUrl}/relayer/hold`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(signedHold),
    });

    if (!holdResp.ok) {
      const errBody = await holdResp.text();
      const parsedCode = extractContractErrorCode(errBody);
      throw new KryptWardenPaymentError({
        code: parsedCode ? mapContractErrorToSdkCode(parsedCode) : "FACILITATOR_ERROR",
        message: `Hold request failed (${holdResp.status}): ${errBody}`,
        requestId: requestIdHex,
        agentPublicKey,
        walletAddress: config.walletAddress,
        seller: challenge.payTo,
        amountStroops: challenge.amount,
        amountUsdc,
        contractErrorCode: parsedCode,
      });
    }

    const holdData = (await holdResp.json()) as {
      holdId: number;
      expiresAt: number;
      txHash?: string;
    };
    const holdId = holdData.holdId;

    config.onHoldCreated?.({
      holdId,
      seller: challenge.payTo,
      amountStroops: challenge.amount,
      amountUsdc,
      expiresAt: holdData.expiresAt,
      txHash: holdData.txHash,
    });

    // Step 4: Poll on-chain Hold status until Approved, Denied, Cancelled, or Timeout ("Silence = No")
    const deadlineMs = config.maxHoldWaitMs
      ? Date.now() + config.maxHoldWaitMs
      : holdData.expiresAt * 1000 + 5_000;

    while (Date.now() < deadlineMs) {
      await new Promise((r) => setTimeout(r, pollMs));
      const hold = await readHold(rpcUrl, networkPassphrase, config.walletAddress, holdId);

      if (hold.status === "Denied") {
        throw new KryptWardenPaymentError({
          code: "HOLD_DENIED",
          message: `Owner denied hold #${holdId} for ${amountUsdc} USDC`,
          requestId: requestIdHex,
          agentPublicKey,
          walletAddress: config.walletAddress,
          seller: challenge.payTo,
          amountStroops: challenge.amount,
          amountUsdc,
          holdId,
        });
      }
      if (hold.status === "Cancelled") {
        throw new KryptWardenPaymentError({
          code: "AGENT_REVOKED",
          message: `Hold #${holdId} was cancelled because the agent was revoked`,
          requestId: requestIdHex,
          agentPublicKey,
          walletAddress: config.walletAddress,
          seller: challenge.payTo,
          amountStroops: challenge.amount,
          amountUsdc,
          holdId,
        });
      }
      if (hold.status === "Expired") {
        throw new KryptWardenPaymentError({
          code: "HOLD_EXPIRED",
          message: `Hold #${holdId} timed out without owner approval (fail-closed)`,
          requestId: requestIdHex,
          agentPublicKey,
          walletAddress: config.walletAddress,
          seller: challenge.payTo,
          amountStroops: challenge.amount,
          amountUsdc,
          holdId,
        });
      }

      if (hold.status === "Approved") {
        // Step 5: Re-fetch fresh 402 challenge & strictly verify seller/amount/asset match Hold!
        const freshProbe = await baseFetch(input, init);
        if (freshProbe.status !== 402) {
          return freshProbe;
        }
        const freshText = await freshProbe.text();
        const freshChallenge = parse402Requirements(freshProbe, freshText, network);

        if (
          freshChallenge.payTo !== hold.seller ||
          BigInt(freshChallenge.amount) !== hold.amountStroops ||
          freshChallenge.asset !== expectedUsdc
        ) {
          throw new KryptWardenPaymentError({
            code: "BAIT_AND_SWITCH_DETECTED",
            message: `Seller changed payment terms after hold approval (expected ${hold.amountStroops} to ${hold.seller}, got ${freshChallenge.amount} to ${freshChallenge.payTo})`,
            requestId: requestIdHex,
            agentPublicKey,
            walletAddress: config.walletAddress,
            seller: freshChallenge.payTo,
            amountStroops: freshChallenge.amount,
            amountUsdc: formatStroopsToUsdc(freshChallenge.amount),
            holdId,
          });
        }

        const settleReqIdBytes = crypto.randomBytes(32);
        const approvedPaidFetch = makeSingleAttemptPaidFetch(settleReqIdBytes, holdId);
        const settledRes = await approvedPaidFetch(input, {
          ...init,
          headers: {
            ...(init?.headers ?? {}),
            "X-KW-Request-Id": Buffer.from(settleReqIdBytes).toString("hex"),
            "X-KW-Hold-Id": String(holdId),
          },
        });
        if (settledRes.status === 402) {
          throw new KryptWardenPaymentError({
            code: "FACILITATOR_ERROR",
            message: `Approved hold #${holdId} settlement failed with 402`,
            requestId: requestIdHex,
            agentPublicKey,
            walletAddress: config.walletAddress,
            seller: challenge.payTo,
            amountStroops: challenge.amount,
            amountUsdc,
            holdId,
          });
        }
        return settledRes;
      }
    }

    throw new KryptWardenPaymentError({
      code: "HOLD_EXPIRED",
      message: `Hold #${holdId} timed out waiting for owner approval (fail-closed)`,
      requestId: requestIdHex,
      agentPublicKey,
      walletAddress: config.walletAddress,
      seller: challenge.payTo,
      amountStroops: challenge.amount,
      amountUsdc,
      holdId,
    });
  }

  return {
    walletAddress: config.walletAddress,
    agentPublicKey,
    network,
    fetch: kwFetch,
    getSummary: () =>
      readAgentSummary(rpcUrl, networkPassphrase, config.walletAddress, agentPublicKey),
  };
}
