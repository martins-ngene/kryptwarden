export enum KwContractErrorCode {
  NotInitialized = 100,
  AlreadyInitialized = 101,
  InvalidAmount = 102,
  InvalidPolicy = 103,
  TooManyAllowedSellers = 104,
  AgentAlreadyExists = 105,
  AgentNotFound = 106,
  AgentNotActive = 107,
  AgentExpired = 108,
  WalletPaused = 109,
  UnsupportedAuthContext = 110,
  TokenNotAllowed = 111,
  SubInvocationsNotAllowed = 112,
  InvalidTransferArgs = 113,
  SellerNotAllowed = 114,
  BudgetExceeded = 115,
  HoldRequired = 116,
  HoldNotFound = 117,
  HoldNotApproved = 118,
  HoldAlreadyUsed = 119,
  HoldExpired = 120,
  HoldMismatch = 121,
  HoldNotPending = 122,
  TooManyActiveHolds = 123,
  RequestAlreadyUsed = 124,
  IntentExpired = 125,
  InsufficientUnreservedBalance = 126,
  ArithmeticOverflow = 127,
  RenounceDisabled = 128,
  OpenZeppelinEnforcedPause = 1000,
}

export type KryptWardenErrorCode =
  | "REJECTED_BUDGET"
  | "REJECTED_SELLER"
  | "HOLD_DENIED"
  | "HOLD_EXPIRED"
  | "AGENT_REVOKED"
  | "AGENT_PAUSED"
  | "AGENT_EXPIRED"
  | "WALLET_PAUSED"
  | "BAIT_AND_SWITCH_DETECTED"
  | "FACILITATOR_ERROR";

export interface KryptWardenErrorDetails {
  code: KryptWardenErrorCode;
  message: string;
  requestId: string;
  agentPublicKey: string;
  walletAddress: string;
  seller?: string;
  amountStroops?: string;
  amountUsdc?: string;
  holdId?: number;
  txHash?: string;
  contractErrorCode?: number;
}

export class KryptWardenPaymentError extends Error {
  public readonly code: KryptWardenErrorCode;
  public readonly requestId: string;
  public readonly agentPublicKey: string;
  public readonly walletAddress: string;
  public readonly seller?: string;
  public readonly amountStroops?: string;
  public readonly amountUsdc?: string;
  public readonly holdId?: number;
  public readonly txHash?: string;
  public readonly contractErrorCode?: number;

  constructor(details: KryptWardenErrorDetails) {
    super(`[${details.code}] ${details.message}`);
    this.name = "KryptWardenPaymentError";
    this.code = details.code;
    this.requestId = details.requestId;
    this.agentPublicKey = details.agentPublicKey;
    this.walletAddress = details.walletAddress;
    this.seller = details.seller;
    this.amountStroops = details.amountStroops;
    this.amountUsdc = details.amountUsdc;
    this.holdId = details.holdId;
    this.txHash = details.txHash;
    this.contractErrorCode = details.contractErrorCode;
  }

  /** Safe JSON representation guaranteed never to include secret keys. */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      requestId: this.requestId,
      agentPublicKey: this.agentPublicKey,
      walletAddress: this.walletAddress,
      seller: this.seller,
      amountStroops: this.amountStroops,
      amountUsdc: this.amountUsdc,
      holdId: this.holdId,
      txHash: this.txHash,
      contractErrorCode: this.contractErrorCode,
    };
  }
}

export function formatStroopsToUsdc(stroops: bigint | string | number): string {
  const raw = BigInt(stroops);
  const whole = raw / 10_000_000n;
  const frac = (raw % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac.padEnd(2, "0")}` : `${whole}.00`;
}

export function mapContractErrorToSdkCode(errCode: number): KryptWardenErrorCode {
  switch (errCode) {
    case KwContractErrorCode.BudgetExceeded:
      return "REJECTED_BUDGET";
    case KwContractErrorCode.SellerNotAllowed:
      return "REJECTED_SELLER";
    case KwContractErrorCode.HoldExpired:
      return "HOLD_EXPIRED";
    case KwContractErrorCode.HoldNotApproved:
      return "HOLD_DENIED";
    case KwContractErrorCode.AgentExpired:
      return "AGENT_EXPIRED";
    case KwContractErrorCode.AgentNotActive:
    case KwContractErrorCode.AgentNotFound:
      return "AGENT_REVOKED";
    case KwContractErrorCode.WalletPaused:
    case KwContractErrorCode.OpenZeppelinEnforcedPause:
      return "WALLET_PAUSED";
    default:
      return "FACILITATOR_ERROR";
  }
}

export function extractContractErrorCode(rawError: string): number | undefined {
  const match = rawError.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match && match[1]) {
    return Number.parseInt(match[1], 10);
  }
  return undefined;
}
