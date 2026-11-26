import {
  Address,
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

// Dummy unfunded account used solely as simulation source for read-only Soroban RPC calls
const READONLY_SOURCE = Keypair.random().publicKey();

export type OnChainAgentStatus = "Active" | "Paused" | "Revoked";
export type OnChainHoldStatus =
  | "Pending"
  | "Approved"
  | "Denied"
  | "Consumed"
  | "Expired"
  | "Cancelled";

export interface OnChainPolicy {
  dailyBudgetStroops: bigint;
  autoApproveLimitStroops: bigint;
  allowedSellers: string[];
  expiresAt: number;
  approvalTimeoutSecs: number;
}

export interface OnChainAgentSummary {
  agentKeyHex: string;
  agentPublicKey: string;
  status: OnChainAgentStatus;
  isExpired: boolean;
  policy: OnChainPolicy;
  policyVersion: number;
  spentTodayStroops: bigint;
  reservedHoldsStroops: bigint;
  remainingBudgetStroops: bigint;
  activeHoldCount: number;
}

export interface OnChainHoldRecord {
  id: number;
  agentKeyHex: string;
  agentPublicKey: string;
  seller: string;
  amountStroops: bigint;
  status: OnChainHoldStatus;
  createdAt: number;
  expiresAt: number;
  requestIdHex: string;
  policyVersion: number;
}

async function simulateReadOnly(
  rpcUrl: string,
  networkPassphrase: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<xdr.ScVal> {
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
  const dummyAccount = new (await import("@stellar/stellar-sdk")).Account(READONLY_SOURCE, "0");
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    const errMsg = rpc.Api.isSimulationError(sim) ? sim.error : "Empty simulation result";
    throw new Error(`Read-only simulation failed for ${method}: ${errMsg}`);
  }
  return sim.result.retval;
}

function parseAgentStatus(raw: unknown): OnChainAgentStatus {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (val === 0 || val === "0" || val === "Active") return "Active";
  if (val === 1 || val === "1" || val === "Paused") return "Paused";
  return "Revoked";
}

function parseHoldStatus(raw: unknown): OnChainHoldStatus {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (val === 0 || val === "0" || val === "Pending") return "Pending";
  if (val === 1 || val === "1" || val === "Approved") return "Approved";
  if (val === 2 || val === "2" || val === "Denied") return "Denied";
  if (val === 3 || val === "3" || val === "Consumed") return "Consumed";
  if (val === 4 || val === "4" || val === "Expired") return "Expired";
  return "Cancelled";
}

export async function readWalletPaused(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string
): Promise<boolean> {
  const retval = await simulateReadOnly(rpcUrl, networkPassphrase, walletAddress, "paused");
  return Boolean(scValToNative(retval));
}

export async function readWalletOwner(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string
): Promise<string | null> {
  const retval = await simulateReadOnly(rpcUrl, networkPassphrase, walletAddress, "get_owner");
  if (retval.type === "scvVoid") return null;
  return String(scValToNative(retval));
}

export async function readWalletUsdcBalance(
  rpcUrl: string,
  networkPassphrase: string,
  usdcSacAddress: string,
  walletAddress: string
): Promise<bigint> {
  const retval = await simulateReadOnly(rpcUrl, networkPassphrase, usdcSacAddress, "balance", [
    Address.fromString(walletAddress).toScVal(),
  ]);
  return BigInt(scValToNative(retval));
}

export async function readUnreservedBalance(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string
): Promise<bigint> {
  const retval = await simulateReadOnly(
    rpcUrl,
    networkPassphrase,
    walletAddress,
    "get_unreserved_balance"
  );
  return BigInt(scValToNative(retval));
}

export async function readAgentKeys(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string
): Promise<string[]> {
  const retval = await simulateReadOnly(
    rpcUrl,
    networkPassphrase,
    walletAddress,
    "get_agent_keys"
  );
  if (retval.type !== "scvVec" || !retval.vec) return [];
  return retval.vec.map((item) => {
    if (item.type !== "scvBytes") {
      throw new Error(`Expected scvBytes agent key, got ${item.type}`);
    }
    return StrKey.encodeEd25519PublicKey(Buffer.from(scValToNative(item) as Uint8Array));
  });
}

export async function readAgentSummary(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string,
  agentPublicKeyOrHex: string
): Promise<OnChainAgentSummary> {
  const keyBytes = agentPublicKeyOrHex.startsWith("G")
    ? Buffer.from(StrKey.decodeEd25519PublicKey(agentPublicKeyOrHex))
    : Buffer.from(agentPublicKeyOrHex, "hex");

  const retval = await simulateReadOnly(
    rpcUrl,
    networkPassphrase,
    walletAddress,
    "get_agent_summary",
    [xdr.ScVal.scvBytes(keyBytes)]
  );
  const native = scValToNative(retval) as Record<string, any>;
  const agentKeyBuf = Buffer.from(native.agent_key);

  return {
    agentKeyHex: agentKeyBuf.toString("hex"),
    agentPublicKey: StrKey.encodeEd25519PublicKey(agentKeyBuf),
    status: parseAgentStatus(native.status),
    isExpired: Boolean(native.is_expired),
    policy: {
      dailyBudgetStroops: BigInt(native.policy.daily_budget),
      autoApproveLimitStroops: BigInt(native.policy.auto_approve_limit),
      allowedSellers: (native.policy.allowed_sellers as string[]).map(String),
      expiresAt: Number(native.policy.expires_at),
      approvalTimeoutSecs: Number(native.policy.approval_timeout_secs),
    },
    policyVersion: Number(native.policy_version),
    spentTodayStroops: BigInt(native.spent_today),
    reservedHoldsStroops: BigInt(native.reserved_holds),
    remainingBudgetStroops: BigInt(native.remaining_budget),
    activeHoldCount: Number(native.active_hold_count),
  };
}

export async function readHold(
  rpcUrl: string,
  networkPassphrase: string,
  walletAddress: string,
  holdId: number
): Promise<OnChainHoldRecord> {
  const retval = await simulateReadOnly(rpcUrl, networkPassphrase, walletAddress, "get_hold", [
    nativeToScVal(BigInt(holdId), { type: "u64" }),
  ]);
  const native = scValToNative(retval) as Record<string, any>;
  const agentKeyBuf = Buffer.from(native.agent_key);

  return {
    id: Number(native.id),
    agentKeyHex: agentKeyBuf.toString("hex"),
    agentPublicKey: StrKey.encodeEd25519PublicKey(agentKeyBuf),
    seller: String(native.seller),
    amountStroops: BigInt(native.amount),
    status: parseHoldStatus(native.status),
    createdAt: Number(native.created_at),
    expiresAt: Number(native.expires_at),
    requestIdHex: Buffer.from(native.request_id).toString("hex"),
    policyVersion: Number(native.policy_version),
  };
}
