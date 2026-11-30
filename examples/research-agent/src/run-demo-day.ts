import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  KryptWardenPaymentError,
  createKryptWarden,
  extractSettlementTxHash,
  formatStroopsToUsdc,
  type Network,
} from "@kryptwarden/sdk";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const WALLET_ADDRESS = process.env.KW_WALLET_ADDRESS!;
const AGENT_SECRET = process.env.KW_AGENT_SECRET_KEY!;
const NETWORK = (process.env.STELLAR_NETWORK || "stellar:testnet") as Network;
// Hosted Testnet stack by default; the repo .env (local quickstart) points these at localhost
const FACILITATOR_URL = process.env.FACILITATOR_URL || undefined; // SDK default: https://pay.kryptwarden.xyz
const DEMO_APIS_URL = process.env.DEMO_APIS_URL || "https://demo-apis.kryptwarden.xyz";

if (!WALLET_ADDRESS || !AGENT_SECRET) {
  console.error("Missing KW_WALLET_ADDRESS or KW_AGENT_SECRET_KEY in .env");
  process.exit(1);
}

async function runExampleDay() {
  const kw = createKryptWarden({
    walletAddress: WALLET_ADDRESS,
    agentSecretKey: AGENT_SECRET,
    network: NETWORK,
    relayerUrl: FACILITATOR_URL,
    holdPollIntervalMs: 2_000,
    onHoldCreated: (hold) => {
      console.log(
        `\n  ⏳ [HOLD #${hold.holdId} CREATED] ${hold.amountUsdc} USDC to ${hold.seller.slice(0, 8)}...`
      );
      console.log(
        `     Waiting for human owner wallet signature in Dashboard Inbox (expires at ${new Date(
          hold.expiresAt * 1000
        ).toISOString()})...`
      );
      if (hold.txHash) {
        console.log(`     Hold Tx: https://stellar.expert/explorer/testnet/tx/${hold.txHash}`);
      }
    },
  });

  const initial = await kw.getSummary();
  console.log("======================================================================");
  console.log("  KryptWarden Research Agent — Section 3 Example Day Live Execution");
  console.log("======================================================================");
  console.log(`  Smart Wallet:       ${kw.walletAddress}`);
  console.log(`  Agent Public Key:   ${kw.agentPublicKey} (0 XLM balance!)`);
  console.log(
    `  Daily Budget:       ${formatStroopsToUsdc(initial.policy.dailyBudgetStroops)} USDC | Auto-Approve Limit: ${formatStroopsToUsdc(initial.policy.autoApproveLimitStroops)} USDC`
  );
  console.log("----------------------------------------------------------------------");

  const steps: Array<{
    num: number;
    label: string;
    sellerName: string;
    amountLabel: string;
    exec: () => Promise<Response>;
    expectError?: string;
  }> = [
    {
      num: 1,
      label: "Web search (x402)",
      sellerName: "search.demo",
      amountLabel: "0.05 USDC",
      exec: () => kw.fetch(`${DEMO_APIS_URL}/paid/search?q=soroban+smart+wallets`),
    },
    {
      num: 2,
      label: "LLM summary #1 (x402)",
      sellerName: "llm.demo",
      amountLabel: "0.20 USDC",
      exec: () =>
        kw.fetch(`${DEMO_APIS_URL}/paid/summarize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: "Agentic spend controls on Stellar" }),
        }),
    },
    {
      num: 3,
      label: "Market dataset (Over-limit -> Hold -> Owner Approval)",
      sellerName: "data.demo",
      amountLabel: "3.00 USDC",
      exec: () => kw.fetch(`${DEMO_APIS_URL}/paid/dataset/market`),
    },
    {
      num: 4,
      label: "Page scrape (Unlisted seller)",
      sellerName: "scrape.xyz",
      amountLabel: "0.10 USDC",
      expectError: "REJECTED_SELLER",
      exec: () => kw.fetch(`${DEMO_APIS_URL}/paid/scrape`),
    },
    {
      num: 5,
      label: "LLM summary #2 (x402)",
      sellerName: "llm.demo",
      amountLabel: "0.20 USDC",
      exec: () =>
        kw.fetch(`${DEMO_APIS_URL}/paid/summarize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: "Q4 dataset synthesis" }),
        }),
    },
    {
      num: 6,
      label: "Second dataset (Exceeds 5.00 USDC daily budget)",
      sellerName: "data.demo",
      amountLabel: "2.00 USDC",
      expectError: "REJECTED_BUDGET",
      exec: () => kw.fetch(`${DEMO_APIS_URL}/paid/dataset/secondary`),
    },
  ];

  for (const step of steps) {
    console.log(`\n[Step ${step.num}/6] ${step.label} -> ${step.sellerName} (${step.amountLabel})`);
    try {
      const res = await step.exec();
      const txHash = extractSettlementTxHash(res);
      const data = await res.json();
      const summary = await kw.getSummary();
      console.log(
        `  ✓ SETTLED (${res.status}) | Spent Today: ${formatStroopsToUsdc(summary.spentTodayStroops)} USDC`
      );
      if (txHash) {
        console.log(`    Explorer: https://stellar.expert/explorer/testnet/tx/${txHash}`);
      }
      console.log(`    Payload preview: ${JSON.stringify(data).slice(0, 110)}...`);
    } catch (err) {
      if (err instanceof KryptWardenPaymentError) {
        const summary = await kw.getSummary();
        console.log(
          `  ✗ REJECTED AS EXPECTED [${err.code}] | Spent Today: ${formatStroopsToUsdc(summary.spentTodayStroops)} USDC`
        );
        console.log(`    Reason: ${err.message}`);
        if (err.txHash) {
          console.log(`    Audit Event Tx: https://stellar.expert/explorer/testnet/tx/${err.txHash}`);
        }
        if (step.expectError && err.code !== step.expectError) {
          throw new Error(`Expected error ${step.expectError}, got ${err.code}`);
        }
      } else {
        throw err;
      }
    }
  }

  const finalSummary = await kw.getSummary();
  console.log("\n======================================================================");
  console.log(
    `  ✓ Example Day Complete | Final On-Chain Spent Today: ${formatStroopsToUsdc(finalSummary.spentTodayStroops)} USDC / ${formatStroopsToUsdc(finalSummary.policy.dailyBudgetStroops)} USDC`
  );
  console.log("======================================================================");
}

runExampleDay().catch((err) => {
  console.error("Research agent fatal error:", err);
  process.exit(1);
});
