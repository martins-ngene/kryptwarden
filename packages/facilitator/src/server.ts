import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import cors from "cors";
import express from "express";
import { z } from "zod";
import {
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { x402Facilitator } from "@x402/core/facilitator";
import { createEd25519Signer, getNetworkPassphrase, getRpcUrl } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/facilitator";
import type { Network, PaymentPayload, PaymentRequirements } from "@x402/core/types";

import {
  encodeHoldRequestInputScVal,
  encodeRejectionInputScVal,
  readHold,
  verifySignedAgentIntentOffChain,
  type SignedAgentIntentPayload,
} from "@kryptwarden/sdk";

/**
 * CORS: in production set ALLOWED_ORIGINS (comma-separated) so only the dashboard's origins
 * can call this API from a browser. Unset = allow all, for local development.
 * Server-to-server callers (agents, the facilitator client) send no Origin and are unaffected.
 */
function corsOptions(): cors.CorsOptions | undefined {
  const origins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return origins.length ? { origin: origins } : undefined;
}


const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const PORT = Number(process.env.FACILITATOR_PORT || 4020);
const NETWORK = (process.env.STELLAR_NETWORK || "stellar:testnet") as Network;
const RPC_URL = process.env.STELLAR_RPC_URL || getRpcUrl(NETWORK);
const PASSPHRASE = getNetworkPassphrase(NETWORK);
const MAX_TX_FEE_STROOPS = Number(process.env.FACILITATOR_MAX_TX_FEE_STROOPS || 2_000_000);
const INCLUSION_FEE_STROOPS = Number(process.env.FACILITATOR_INCLUSION_FEE_STROOPS || 1_000);
const MAX_HOLDS_PER_AGENT_PER_MIN = Number(process.env.RELAYER_MAX_HOLDS_PER_AGENT_PER_MIN || 8);
const DAILY_XLM_BUDGET_STROOPS = Number(process.env.RELAYER_DAILY_XLM_BUDGET_STROOPS || 500_000_000);

const SignedIntentSchema = z.object({
  domain: z.enum(["KW_HOLD1", "KW_REJ1"]),
  walletAddress: z.string().refine((v) => StrKey.isValidContract(v), "Invalid C... wallet"),
  agentPublicKey: z.string().refine((v) => StrKey.isValidEd25519PublicKey(v), "Invalid G... agent key"),
  agentKeyHex: z.string().regex(/^[0-9a-f]{64}$/i),
  sellerAddress: z.string().refine(
    (v) => StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v),
    "Invalid seller address"
  ),
  amountStroops: z.string().regex(/^[1-9][0-9]*$/),
  reasonCode: z.number().int().min(0),
  requestIdHex: z.string().regex(/^[0-9a-f]{64}$/i),
  maxLedger: z.number().int().positive(),
  signatureHex: z.string().regex(/^[0-9a-f]{128}$/i),
});

export interface FacilitatorServerOptions {
  signerSecret?: string;
  maxHoldsPerAgentPerMin?: number;
}

export function createFacilitatorApp(opts: FacilitatorServerOptions = {}): express.Express {
  const maxPerMin = opts.maxHoldsPerAgentPerMin ?? MAX_HOLDS_PER_AGENT_PER_MIN;
  const secret = (opts.signerSecret ?? process.env.FACILITATOR_SIGNER_SECRET ?? "").trim();
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) {
    throw new Error("FACILITATOR_SIGNER_SECRET is missing or invalid");
  }

  const facilitatorKp = Keypair.fromSecret(secret);
  const stellarSigner = createEd25519Signer(secret, NETWORK);
  const rpcServer = new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith("http://") });

  // Zero-fork official @x402/stellar ExactStellarScheme with configured Soroban resource fee ceiling
  const exactStellar = new ExactStellarScheme([stellarSigner], {
    rpcConfig: { url: RPC_URL },
    inclusionFeeStroops: INCLUSION_FEE_STROOPS,
    maxTransactionFeeStroops: MAX_TX_FEE_STROOPS,
  });

  const facilitator = new x402Facilitator().register(NETWORK, exactStellar);

  // Serialize sequence-consuming submissions on the single facilitator account
  let txMutex: Promise<unknown> = Promise.resolve();
  function enqueueStellarTx<T>(fn: () => Promise<T>): Promise<T> {
    const next = txMutex.then(fn, fn);
    txMutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  // Per-agent sliding-window rate limiter & daily XLM sponsorship circuit breaker
  const agentWindowMap = new Map<string, number[]>();
  let feeDayIndex = Math.floor(Date.now() / 86_400_000);
  let sponsoredStroopsToday = 0;

  function checkAndRecordRateLimit(agentKeyHex: string): boolean {
    const now = Date.now();
    const cutoff = now - 60_000;
    const prev = (agentWindowMap.get(agentKeyHex) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= maxPerMin) {
      agentWindowMap.set(agentKeyHex, prev);
      return false;
    }
    prev.push(now);
    agentWindowMap.set(agentKeyHex, prev);
    return true;
  }

  function chargeCircuitBreaker(estimatedStroops: number): boolean {
    const currentDay = Math.floor(Date.now() / 86_400_000);
    if (currentDay > feeDayIndex) {
      feeDayIndex = currentDay;
      sponsoredStroopsToday = 0;
    }
    if (sponsoredStroopsToday + estimatedStroops > DAILY_XLM_BUDGET_STROOPS) {
      return false;
    }
    sponsoredStroopsToday += estimatedStroops;
    return true;
  }

  async function sponsorWalletCall(
    walletAddress: string,
    method: "request_hold" | "record_rejected_attempt",
    inputScVal: ReturnType<typeof encodeHoldRequestInputScVal>
  ) {
    return enqueueStellarTx(async () => {
      const account = await rpcServer.getAccount(facilitatorKp.publicKey());
      const contract = new Contract(walletAddress);
      const rawTx = new TransactionBuilder(account, {
        fee: String(INCLUSION_FEE_STROOPS),
        networkPassphrase: PASSPHRASE,
      })
        .addOperation(contract.call(method, inputScVal))
        .setTimeout(60)
        .build();

      // Free pre-simulation: invalid signatures, expired intents, or replayed request_ids
      // fail right here BEFORE we spend a single stroop of XLM!
      const sim = await rpcServer.simulateTransaction(rawTx);
      if (!rpc.Api.isSimulationSuccess(sim)) {
        const errText = rpc.Api.isSimulationError(sim) ? sim.error : "Simulation failed";
        throw new Error(`Relayer pre-simulation rejected (${method}): ${errText}`);
      }

      const totalFee = Number.parseInt(sim.minResourceFee, 10) + INCLUSION_FEE_STROOPS;
      if (totalFee > MAX_TX_FEE_STROOPS) {
        throw new Error(`Simulation fee ${totalFee} exceeds ceiling ${MAX_TX_FEE_STROOPS}`);
      }
      if (!chargeCircuitBreaker(totalFee)) {
        throw new Error("Relayer daily XLM sponsorship circuit breaker reached");
      }

      const assembled = rpc.assembleTransaction(rawTx, sim).build();
      assembled.sign(facilitatorKp);

      let sendRes = await rpcServer.sendTransaction(assembled);
      for (let i = 0; sendRes.status === "TRY_AGAIN_LATER" && i < 4; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        sendRes = await rpcServer.sendTransaction(assembled);
      }
      if (sendRes.status !== "PENDING" && sendRes.status !== "DUPLICATE") {
        throw new Error(`sendTransaction rejected with ${sendRes.status}`);
      }

      const confirmed = await rpcServer.pollTransaction(sendRes.hash, { attempts: 25 });
      if (confirmed.status !== "SUCCESS") {
        throw new Error(`Relayed transaction ${sendRes.hash} failed on-chain: ${confirmed.status}`);
      }

      return {
        txHash: sendRes.hash,
        returnValue: confirmed.returnValue,
      };
    });
  }

  const app = express();
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: "128kb" }));

  app.get("/health", (_req, res) => {
    res.json({
      service: "kryptwarden-facilitator-and-relayer",
      status: "healthy",
      network: NETWORK,
      facilitatorAddress: facilitatorKp.publicKey(),
      maxTransactionFeeStroops: MAX_TX_FEE_STROOPS,
      sponsoredStroopsToday,
    });
  });

  // ===========================================================================
  // Standard x402 v2 Facilitator Endpoints (Zero-Fork @x402/stellar)
  // ===========================================================================

  app.get("/supported", (_req, res) => {
    res.json(facilitator.getSupported());
  });

  app.post("/verify", async (req, res) => {
    try {
      const { paymentPayload, paymentRequirements } = req.body as {
        paymentPayload: PaymentPayload;
        paymentRequirements: PaymentRequirements;
      };
      const result = await facilitator.verify(paymentPayload, paymentRequirements);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        isValid: false,
        invalidReason: "verify_exception",
        invalidMessage: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post("/settle", async (req, res) => {
    try {
      const { paymentPayload, paymentRequirements } = req.body as {
        paymentPayload: PaymentPayload;
        paymentRequirements: PaymentRequirements;
      };
      const result = await enqueueStellarTx(() =>
        facilitator.settle(paymentPayload, paymentRequirements)
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        success: false,
        network: NETWORK,
        transaction: "",
        errorReason: "settle_exception",
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ===========================================================================
  // Zero-XLM Agent Relayer Endpoints (Hold Creation & Rejection Audit Logging)
  // ===========================================================================

  app.post("/relayer/hold", async (req, res) => {
    const parsed = SignedIntentSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.domain !== "KW_HOLD1") {
      res.status(400).json({ error: "Invalid KW_HOLD1 intent payload" });
      return;
    }
    const payload = parsed.data as SignedAgentIntentPayload;

    if (!checkAndRecordRateLimit(payload.agentKeyHex)) {
      res.status(429).json({ error: "Rate limit exceeded for agent hold requests" });
      return;
    }

    // Verify Ed25519 signature locally before touching Soroban RPC
    if (!verifySignedAgentIntentOffChain(payload, PASSPHRASE)) {
      res.status(401).json({ error: "Invalid Ed25519 signature on SignedAgentIntent" });
      return;
    }

    try {
      const inputScVal = encodeHoldRequestInputScVal(payload);
      const { txHash, returnValue } = await sponsorWalletCall(
        payload.walletAddress,
        "request_hold",
        inputScVal
      );
      const holdId = Number(scValToNative(returnValue!));
      const holdRecord = await readHold(RPC_URL, PASSPHRASE, payload.walletAddress, holdId);

      res.status(201).json({
        holdId,
        expiresAt: holdRecord.expiresAt,
        txHash,
      });
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post("/relayer/rejection", async (req, res) => {
    const parsed = SignedIntentSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.domain !== "KW_REJ1") {
      res.status(400).json({ error: "Invalid KW_REJ1 rejection payload" });
      return;
    }
    const payload = parsed.data as SignedAgentIntentPayload;

    if (!checkAndRecordRateLimit(payload.agentKeyHex)) {
      res.status(429).json({ error: "Rate limit exceeded for agent rejection audit logs" });
      return;
    }
    if (!verifySignedAgentIntentOffChain(payload, PASSPHRASE)) {
      res.status(401).json({ error: "Invalid Ed25519 signature on rejection intent" });
      return;
    }

    try {
      const inputScVal = encodeRejectionInputScVal(payload);
      const { txHash } = await sponsorWalletCall(
        payload.walletAddress,
        "record_rejected_attempt",
        inputScVal
      );
      res.status(201).json({ recorded: true, txHash });
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createFacilitatorApp();
  app.listen(PORT, () => {
    console.log(
      `[facilitator] x402 Facilitator + Zero-XLM Hold Relayer listening on http://localhost:${PORT} (${NETWORK})`
    );
  });
}
