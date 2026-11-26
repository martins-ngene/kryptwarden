import crypto from "node:crypto";
import {
  Address,
  FeeBumpTransaction,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export interface KwSignatureData {
  agentKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  requestIdBytes: Uint8Array;
  holdId?: bigint | number;
}

export interface DecodedKwSignature {
  agentKeyHex: string;
  agentPublicKey: string;
  requestIdHex: string;
  holdId: number | null;
}

/**
 * Encodes `KwSignature` into canonical Soroban `ScVal::scvMap` (keys strictly sorted UTF-8).
 * Matches `contracts/kryptwarden-wallet/src/types.rs::KwSignature`.
 */
export function encodeKwSignatureScVal(data: KwSignatureData): xdr.ScVal {
  const holdVal =
    data.holdId !== undefined && data.holdId !== null
      ? nativeToScVal(BigInt(data.holdId), { type: "u64" })
      : xdr.ScVal.scvVoid();

  // Alphabetical order: agent_key, hold_id, request_id, signature
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("agent_key"),
      val: xdr.ScVal.scvBytes(Buffer.from(data.agentKeyBytes)),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("hold_id"),
      val: holdVal,
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_id"),
      val: xdr.ScVal.scvBytes(Buffer.from(data.requestIdBytes)),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(Buffer.from(data.signatureBytes)),
    }),
  ]);
}

/**
 * Decodes `KwSignature` from a confirmed Soroban `TransactionEnvelope` XDR for indexer attribution.
 */
export function decodeKwSignatureFromEnvelopeXdr(
  envelopeXdrBase64: string,
  walletAddress: string,
  networkPassphrase: string = Networks.TESTNET
): DecodedKwSignature | null {
  try {
    const parsed = TransactionBuilder.fromXDR(envelopeXdrBase64, networkPassphrase);
    const innerTx: Transaction =
      parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;

    for (const op of innerTx.operations) {
      if (op.type !== "invokeHostFunction") continue;
      const authEntries = op.auth ?? [];
      for (const auth of authEntries) {
        const cred = auth.credentials as any;
        let addrCred: any = null;
        if (cred.type === "sorobanCredentialsAddress") {
          addrCred = cred.address;
        } else if (cred.type === "sorobanCredentialsAddressV2") {
          addrCred = cred.addressV2;
        } else {
          continue;
        }
        const addrStr = Address.fromScAddress(addrCred.address).toString();
        if (addrStr !== walletAddress) continue;

        const sigScVal = addrCred.signature;
        if (sigScVal.type !== "scvMap") continue;
        const mapEntries = sigScVal.map ?? [];

        let agentKeyBuf: Buffer | null = null;
        let reqIdBuf: Buffer | null = null;
        let holdId: number | null = null;

        for (const item of mapEntries) {
          if (item.key.type !== "scvSymbol") continue;
          const k = item.key.sym.toString();
          const v = item.val;
          if (k === "agent_key" && v.type === "scvBytes") {
            agentKeyBuf = Buffer.from(scValToNative(v) as Uint8Array);
          } else if (k === "request_id" && v.type === "scvBytes") {
            reqIdBuf = Buffer.from(scValToNative(v) as Uint8Array);
          } else if (k === "hold_id" && v.type !== "scvVoid") {
            holdId = Number(scValToNative(v));
          }
        }

        if (agentKeyBuf && agentKeyBuf.length === 32 && reqIdBuf) {
          return {
            agentKeyHex: agentKeyBuf.toString("hex"),
            agentPublicKey: StrKey.encodeEd25519PublicKey(agentKeyBuf),
            requestIdHex: reqIdBuf.toString("hex"),
            holdId,
          };
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface SignAgentIntentParams {
  domain: "KW_HOLD1" | "KW_REJ1";
  networkPassphrase: string;
  walletAddress: string;
  agentSecretKey: string;
  sellerAddress: string;
  amountStroops: bigint;
  reasonCode?: number;
  requestIdBytes?: Uint8Array;
  maxLedger: number;
}

export interface SignedAgentIntentPayload {
  domain: "KW_HOLD1" | "KW_REJ1";
  walletAddress: string;
  agentPublicKey: string;
  agentKeyHex: string;
  sellerAddress: string;
  amountStroops: string;
  reasonCode: number;
  requestIdHex: string;
  maxLedger: number;
  signatureHex: string;
}

/**
 * Builds canonical `SignedAgentIntent` ScVal XDR matching `contracts/kryptwarden-wallet/src/types.rs`
 * and signs its SHA-256 digest with the agent's local Ed25519 keypair.
 */
export function buildSignedAgentIntent(params: SignAgentIntentParams): SignedAgentIntentPayload {
  const kp = Keypair.fromSecret(params.agentSecretKey);
  const agentKeyBuf = Buffer.from(StrKey.decodeEd25519PublicKey(kp.publicKey()));
  const networkIdBuf = crypto
    .createHash("sha256")
    .update(Buffer.from(params.networkPassphrase, "utf8"))
    .digest();
  const reqIdBuf = params.requestIdBytes
    ? Buffer.from(params.requestIdBytes)
    : crypto.randomBytes(32);
  const reasonCode = params.reasonCode ?? 0;

  const intentScVal = buildAgentIntentScVal({
    agentKeyBuf,
    amountStroops: params.amountStroops,
    domain: params.domain,
    maxLedger: params.maxLedger,
    networkIdBuf,
    reasonCode,
    requestIdBuf: reqIdBuf,
    sellerAddress: params.sellerAddress,
    walletAddress: params.walletAddress,
  });

  const digest = crypto.createHash("sha256").update(intentScVal.toXDR()).digest();
  const sigBuf = kp.sign(digest);

  return {
    domain: params.domain,
    walletAddress: params.walletAddress,
    agentPublicKey: kp.publicKey(),
    agentKeyHex: agentKeyBuf.toString("hex"),
    sellerAddress: params.sellerAddress,
    amountStroops: params.amountStroops.toString(),
    reasonCode,
    requestIdHex: reqIdBuf.toString("hex"),
    maxLedger: params.maxLedger,
    signatureHex: Buffer.from(sigBuf).toString("hex"),
  };
}

export function verifySignedAgentIntentOffChain(
  payload: SignedAgentIntentPayload,
  networkPassphrase: string
): boolean {
  try {
    const agentKeyBuf = Buffer.from(payload.agentKeyHex, "hex");
    const pubKey = StrKey.encodeEd25519PublicKey(agentKeyBuf);
    if (pubKey !== payload.agentPublicKey) return false;

    const networkIdBuf = crypto
      .createHash("sha256")
      .update(Buffer.from(networkPassphrase, "utf8"))
      .digest();
    const intentScVal = buildAgentIntentScVal({
      agentKeyBuf,
      amountStroops: BigInt(payload.amountStroops),
      domain: payload.domain,
      maxLedger: payload.maxLedger,
      networkIdBuf,
      reasonCode: payload.reasonCode,
      requestIdBuf: Buffer.from(payload.requestIdHex, "hex"),
      sellerAddress: payload.sellerAddress,
      walletAddress: payload.walletAddress,
    });
    const digest = crypto.createHash("sha256").update(intentScVal.toXDR()).digest();
    return Keypair.fromPublicKey(pubKey).verify(
      digest,
      Buffer.from(payload.signatureHex, "hex")
    );
  } catch {
    return false;
  }
}

function buildAgentIntentScVal(opts: {
  agentKeyBuf: Buffer;
  amountStroops: bigint;
  domain: string;
  maxLedger: number;
  networkIdBuf: Buffer;
  reasonCode: number;
  requestIdBuf: Buffer;
  sellerAddress: string;
  walletAddress: string;
}): xdr.ScVal {
  // Strictly sorted UTF-8 field names of `SignedAgentIntent`:
  // agent_key, amount, domain, max_ledger, network_id, reason_code, request_id, seller, wallet
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("agent_key"),
      val: xdr.ScVal.scvBytes(opts.agentKeyBuf),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: nativeToScVal(opts.amountStroops, { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("domain"),
      val: xdr.ScVal.scvSymbol(opts.domain),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_ledger"),
      val: nativeToScVal(opts.maxLedger, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("network_id"),
      val: xdr.ScVal.scvBytes(opts.networkIdBuf),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("reason_code"),
      val: nativeToScVal(opts.reasonCode, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_id"),
      val: xdr.ScVal.scvBytes(opts.requestIdBuf),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("seller"),
      val: Address.fromString(opts.sellerAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("wallet"),
      val: Address.fromString(opts.walletAddress).toScVal(),
    }),
  ]);
}

export function encodeHoldRequestInputScVal(payload: SignedAgentIntentPayload): xdr.ScVal {
  // Sorted field names of `HoldRequestInput`:
  // agent_key, amount, max_ledger, request_id, seller, signature
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("agent_key"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.agentKeyHex, "hex")),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: nativeToScVal(BigInt(payload.amountStroops), { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_ledger"),
      val: nativeToScVal(payload.maxLedger, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_id"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.requestIdHex, "hex")),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("seller"),
      val: Address.fromString(payload.sellerAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.signatureHex, "hex")),
    }),
  ]);
}

export function encodeRejectionInputScVal(payload: SignedAgentIntentPayload): xdr.ScVal {
  // Sorted field names of `RejectionInput`:
  // agent_key, amount, max_ledger, reason_code, request_id, seller, signature
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("agent_key"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.agentKeyHex, "hex")),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: nativeToScVal(BigInt(payload.amountStroops), { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_ledger"),
      val: nativeToScVal(payload.maxLedger, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("reason_code"),
      val: nativeToScVal(payload.reasonCode, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_id"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.requestIdHex, "hex")),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("seller"),
      val: Address.fromString(payload.sellerAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(Buffer.from(payload.signatureHex, "hex")),
    }),
  ]);
}
