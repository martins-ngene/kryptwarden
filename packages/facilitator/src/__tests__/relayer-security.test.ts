import { describe, expect, it } from "vitest";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { buildSignedAgentIntent } from "@kryptwarden/sdk";
import { createFacilitatorApp } from "../server.js";

describe("@kryptwarden/facilitator relayer security & rate-limit guards", () => {
  it("exposes /supported, rejects tampered signatures (401), and rate-limits spam (429)", async () => {
    const facKp = Keypair.random();
    const app = createFacilitatorApp({
      signerSecret: facKp.secret(),
      maxHoldsPerAgentPerMin: 2,
    });
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Standard x402 /supported endpoint works out-of-the-box
      const supRes = await fetch(`${baseUrl}/supported`);
      expect(supRes.status).toBe(200);
      const supJson = (await supRes.json()) as { kinds: Array<{ network: string }> };
      expect(supJson.kinds.some((k) => k.network === "stellar:testnet")).toBe(true);

      // 2. Tampered Ed25519 signature on /relayer/hold is rejected off-chain (401) at 0 XLM cost
      const agentKp = Keypair.random();
      const sellerKp = Keypair.random();
      const validIntent = buildSignedAgentIntent({
        domain: "KW_HOLD1",
        networkPassphrase: Networks.TESTNET,
        walletAddress: "CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO",
        agentSecretKey: agentKp.secret(),
        sellerAddress: sellerKp.publicKey(),
        amountStroops: 30_000_000n,
        maxLedger: 999_999,
      });

      const forged = { ...validIntent, amountStroops: "99000000" };
      const r1 = await fetch(`${baseUrl}/relayer/hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(forged),
      });
      expect(r1.status).toBe(401);

      // 2nd request within window (also forged -> 401)
      const r2 = await fetch(`${baseUrl}/relayer/hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(forged),
      });
      expect(r2.status).toBe(401);

      // 3rd request within 1 minute exceeds RELAYER_MAX_HOLDS_PER_AGENT_PER_MIN=2 -> 429!
      const r3 = await fetch(`${baseUrl}/relayer/hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(forged),
      });
      expect(r3.status).toBe(429);
    } finally {
      server.close();
    }
  });
});
