import { describe, expect, it } from "vitest";
import { Keypair, Networks } from "@stellar/stellar-sdk";

import {
  KryptWardenPaymentError,
  KwContractErrorCode,
  buildSignedAgentIntent,
  encodeKwSignatureScVal,
  extractContractErrorCode,
  formatStroopsToUsdc,
  mapContractErrorToSdkCode,
  verifySignedAgentIntentOffChain,
} from "../index.js";

describe("@kryptwarden/sdk cryptographic & error invariants", () => {
  it("builds and verifies domain-separated SignedAgentIntent XDR payloads", () => {
    const walletAddress = "CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO";
    const seller = Keypair.random().publicKey();
    const agent = Keypair.random();

    const signed = buildSignedAgentIntent({
      domain: "KW_HOLD1",
      networkPassphrase: Networks.TESTNET,
      walletAddress,
      agentSecretKey: agent.secret(),
      sellerAddress: seller,
      amountStroops: 30_000_000n,
      maxLedger: 125_000,
    });

    expect(verifySignedAgentIntentOffChain(signed, Networks.TESTNET)).toBe(true);
    // Cross-network replay must fail verification!
    expect(verifySignedAgentIntentOffChain(signed, Networks.PUBLIC)).toBe(false);
    // Tampering with amount by 1 stroop must fail verification!
    expect(
      verifySignedAgentIntentOffChain({ ...signed, amountStroops: "30000001" }, Networks.TESTNET)
    ).toBe(false);
    // Cross-domain confusion (KW_HOLD1 -> KW_REJ1) must fail verification!
    expect(
      verifySignedAgentIntentOffChain({ ...signed, domain: "KW_REJ1" }, Networks.TESTNET)
    ).toBe(false);
  });

  it("encodes KwSignature ScMap keys in canonical alphabetical UTF-8 order", () => {
    const scVal = encodeKwSignatureScVal({
      agentKeyBytes: new Uint8Array(32).fill(1),
      signatureBytes: new Uint8Array(64).fill(2),
      requestIdBytes: new Uint8Array(32).fill(3),
      holdId: 7,
    });
    if (scVal.type !== "scvMap" || !scVal.map) {
      throw new Error("Expected scvMap");
    }
    const keys = scVal.map.map((entry) => {
      if (entry.key.type !== "scvSymbol") throw new Error("Expected scvSymbol");
      return entry.key.sym.toString();
    });
    expect(keys).toEqual(["agent_key", "hold_id", "request_id", "signature"]);
  });

  it("maps Soroban contract error codes to deterministic typed SDK errors and scrubs secrets", () => {
    const code = extractContractErrorCode("HostError: Error(Contract, #115)");
    expect(code).toBe(KwContractErrorCode.BudgetExceeded);
    expect(mapContractErrorToSdkCode(code!)).toBe("REJECTED_BUDGET");
    expect(formatStroopsToUsdc(34_500_000n)).toBe("3.45");

    const err = new KryptWardenPaymentError({
      code: "REJECTED_SELLER",
      message: "Seller unlisted",
      requestId: "abc",
      agentPublicKey: "GABC",
      walletAddress: "CXYZ",
    });
    expect(JSON.stringify(err.toJSON())).not.toContain("SECRET");
  });
});
