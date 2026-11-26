#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { getNetworkPassphrase, getRpcUrl } from "@x402/stellar";
import type { Network } from "@x402/core/types";

import { readAgentSummary } from "./chain.js";
import { formatStroopsToUsdc } from "./errors.js";

async function main() {
  const [, , command, ...rest] = process.argv;

  if (command === "keygen") {
    const outIdx = rest.indexOf("--out");
    const outPath = outIdx !== -1 && rest[outIdx + 1] ? rest[outIdx + 1]! : ".env.agent";

    const kp = Keypair.random();
    const rawHex = Buffer.from(StrKey.decodeEd25519PublicKey(kp.publicKey())).toString("hex");
    const absPath = path.resolve(process.cwd(), outPath);

    const content = `# Generated locally by @kryptwarden/sdk CLI — NEVER share or commit KW_AGENT_SECRET_KEY
KW_AGENT_PUBLIC_KEY=${kp.publicKey()}
KW_AGENT_PUBLIC_KEY_HEX=${rawHex}
KW_AGENT_SECRET_KEY=${kp.secret()}
`;
    await fs.writeFile(absPath, content, { mode: 0o600 });

    console.log("✓ Generated local KryptWarden agent keypair (0 XLM needed):");
    console.log(`  Public Key (paste in Dashboard): ${kp.publicKey()}`);
    console.log(`  Raw 32-byte Hex:                 ${rawHex}`);
    console.log(`  Secret saved locally (0600):     ${absPath}`);
    return;
  }

  if (command === "inspect") {
    const walletIdx = rest.indexOf("--wallet");
    const agentIdx = rest.indexOf("--agent");
    const wallet = walletIdx !== -1 ? rest[walletIdx + 1] : process.env.KW_WALLET_ADDRESS;
    const agent = agentIdx !== -1 ? rest[agentIdx + 1] : process.env.KW_AGENT_PUBLIC_KEY;
    const network = (process.env.STELLAR_NETWORK || "stellar:testnet") as Network;

    if (!wallet || !agent) {
      console.error("Usage: kryptwarden inspect --wallet <C...> --agent <G...>");
      process.exit(1);
    }

    const summary = await readAgentSummary(
      getRpcUrl(network),
      getNetworkPassphrase(network),
      wallet,
      agent
    );
    console.log(JSON.stringify({
      wallet,
      agentPublicKey: summary.agentPublicKey,
      status: summary.status,
      isExpired: summary.isExpired,
      policyVersion: summary.policyVersion,
      dailyBudgetUsdc: formatStroopsToUsdc(summary.policy.dailyBudgetStroops),
      autoApproveLimitUsdc: formatStroopsToUsdc(summary.policy.autoApproveLimitStroops),
      spentTodayUsdc: formatStroopsToUsdc(summary.spentTodayStroops),
      reservedHoldsUsdc: formatStroopsToUsdc(summary.reservedHoldsStroops),
      remainingBudgetUsdc: formatStroopsToUsdc(summary.remainingBudgetStroops),
      allowedSellers: summary.policy.allowedSellers,
    }, null, 2));
    return;
  }

  console.log(`KryptWarden CLI (@kryptwarden/sdk)
Commands:
  kryptwarden keygen [--out .env.agent]          Generate a local ed25519 agent keypair
  kryptwarden inspect --wallet C... --agent G... Inspect live on-chain policy & spend`);
}

main().catch((err) => {
  console.error("CLI error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
