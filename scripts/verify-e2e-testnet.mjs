#!/usr/bin/env node
/**
 * KryptWarden — Live Stellar Testnet End-to-End Verification (Tests 22 & 23 + Full Section 3 Day)
 *
 * 1. Cleans up any leftover Pending holds on the Demo Wallet so the full 5.00 USDC daily budget is fresh.
 * 2. Boots the zero-fork @x402/stellar Facilitator + Hold Relayer (port 4020) and Paid Demo Seller APIs (port 4021).
 * 3. Watches on-chain for Pending holds and signs `approve_hold` with the Owner keypair.
 * 4. Runs `examples/research-agent` through all 6 steps of Section 3 (3 auto-approved x402 payments,
 *    1 over-limit hold -> owner approval -> fresh-402 verification & settlement, 1 unlisted seller rejection,
 *    1 over-budget rejection).
 * 5. Boots `packages/indexer` (`createIndexerBundle`), indexes the real Stellar Testnet events & XDR auth entries,
 *    and verifies Test 23 (`reconciliation.matched === true` & `3.45 USDC == 3.45 USDC`).
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const require = createRequire(new URL("../packages/sdk/package.json", import.meta.url));
const StellarSdk = require("@stellar/stellar-sdk");

import { createFacilitatorApp } from "../packages/facilitator/dist/server.js";
import { createDemoApisApp } from "../packages/demo-apis/dist/server.js";
import { createIndexerBundle } from "../packages/indexer/dist/server.js";
import { readAgentSummary, readHold, formatStroopsToUsdc } from "../packages/sdk/dist/index.js";

const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const WALLET_ID = process.env.KW_WALLET_ADDRESS;
const OWNER_SECRET = process.env.DEMO_OWNER_SECRET_KEY;
let AGENT_PUB = process.env.KW_AGENT_PUBLIC_KEY;
let AGENT_SECRET = process.env.KW_AGENT_SECRET_KEY;

async function ensureCleanDayAgent() {
  await clearStalePendingHolds();
  const current = await readAgentSummary(RPC_URL, PASSPHRASE, WALLET_ID, AGENT_PUB);
  if (current.spentTodayStroops === 0n && current.reservedHoldsStroops === 0n) {
    return;
  }

  console.log(
    `  [Pre-Flight] Existing agent spent ${formatStroopsToUsdc(current.spentTodayStroops)} USDC; registering fresh zero-XLM agent for clean Section 3 Example Day...`
  );
  const ownerKp = StellarSdk.Keypair.fromSecret(OWNER_SECRET);
  const freshAgentKp = StellarSdk.Keypair.random();
  const rawAgentKey = StellarSdk.StrKey.decodeEd25519PublicKey(freshAgentKp.publicKey());

  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
  const policyScVal = StellarSdk.xdr.ScVal.scvMap([
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("allowed_sellers"),
      val: StellarSdk.xdr.ScVal.scvVec([
        StellarSdk.Address.fromString(process.env.SELLER_SEARCH_PUBLIC_KEY).toScVal(),
        StellarSdk.Address.fromString(process.env.SELLER_LLM_PUBLIC_KEY).toScVal(),
        StellarSdk.Address.fromString(process.env.SELLER_DATA_PUBLIC_KEY).toScVal(),
      ]),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("approval_timeout_secs"),
      val: StellarSdk.nativeToScVal(600n, { type: "u64" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("auto_approve_limit"),
      val: StellarSdk.nativeToScVal(10_000_000n, { type: "i128" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("daily_budget"),
      val: StellarSdk.nativeToScVal(50_000_000n, { type: "i128" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("expires_at"),
      val: StellarSdk.nativeToScVal(expiresAt, { type: "u64" }),
    }),
  ]);

  const rpcServer = new StellarSdk.rpc.Server(RPC_URL);
  const acc = await rpcServer.getAccount(ownerKp.publicKey());
  const contract = new StellarSdk.Contract(WALLET_ID);
  const tx = new StellarSdk.TransactionBuilder(acc, {
    fee: "100000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      contract.call(
        "register_agent",
        StellarSdk.xdr.ScVal.scvBytes(rawAgentKey),
        policyScVal
      )
    )
    .setTimeout(60)
    .build();
  const prepared = await rpcServer.prepareTransaction(tx);
  prepared.sign(ownerKp);
  const sent = await rpcServer.sendTransaction(prepared);
  const confirmed = await rpcServer.pollTransaction(sent.hash, { attempts: 30 });
  if (confirmed.status !== "SUCCESS") {
    throw new Error(`Failed to register clean day agent: ${confirmed.status}`);
  }

  AGENT_PUB = freshAgentKp.publicKey();
  AGENT_SECRET = freshAgentKp.secret();
  process.env.KW_AGENT_PUBLIC_KEY = AGENT_PUB;
  process.env.KW_AGENT_SECRET_KEY = AGENT_SECRET;

  // Persist updated agent keys to local .env
  let envFile = await fs.readFile(path.join(ROOT_DIR, ".env"), "utf8");
  envFile = envFile
    .replace(/^KW_AGENT_PUBLIC_KEY=.*$/m, `KW_AGENT_PUBLIC_KEY=${AGENT_PUB}`)
    .replace(/^NEXT_PUBLIC_DEMO_AGENT_PUBLIC_KEY=.*$/m, `NEXT_PUBLIC_DEMO_AGENT_PUBLIC_KEY=${AGENT_PUB}`)
    .replace(
      /^KW_AGENT_PUBLIC_KEY_HEX=.*$/m,
      `KW_AGENT_PUBLIC_KEY_HEX=${Buffer.from(rawAgentKey).toString("hex")}`
    )
    .replace(/^KW_AGENT_SECRET_KEY=.*$/m, `KW_AGENT_SECRET_KEY=${AGENT_SECRET}`);
  await fs.writeFile(path.join(ROOT_DIR, ".env"), envFile, { mode: 0o600 });
  console.log(`  [Pre-Flight] ✓ Registered clean zero-XLM agent ${AGENT_PUB} (tx=${sent.hash})`);
}

async function invokeOwnerMethod(method, holdId) {
  const ownerKp = StellarSdk.Keypair.fromSecret(OWNER_SECRET);
  const rpcServer = new StellarSdk.rpc.Server(RPC_URL);
  const acc = await rpcServer.getAccount(ownerKp.publicKey());
  const contract = new StellarSdk.Contract(WALLET_ID);

  const tx = new StellarSdk.TransactionBuilder(acc, {
    fee: "100000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      contract.call(method, StellarSdk.nativeToScVal(BigInt(holdId), { type: "u64" }))
    )
    .setTimeout(60)
    .build();

  const prepared = await rpcServer.prepareTransaction(tx);
  prepared.sign(ownerKp);
  let sent = await rpcServer.sendTransaction(prepared);
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 4; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    sent = await rpcServer.sendTransaction(prepared);
  }
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    throw new Error(`Owner ${method}(#${holdId}) failed: ${sent.status}`);
  }
  const confirmed = await rpcServer.pollTransaction(sent.hash, { attempts: 30 });
  if (confirmed.status !== "SUCCESS") {
    throw new Error(`Owner ${method}(#${holdId}) tx failed: ${confirmed.status}`);
  }
  console.log(`  [Owner Wallet] ✓ Signed ${method}(#${holdId}) -> tx=${sent.hash}`);
  return sent.hash;
}

async function clearStalePendingHolds() {
  for (let id = 1; id <= 20; id++) {
    let hold;
    try {
      hold = await readHold(RPC_URL, PASSPHRASE, WALLET_ID, id);
    } catch {
      break;
    }
    if (hold.status === "Pending" || hold.status === "Approved") {
      console.log(`  [Pre-Flight] Releasing leftover Hold #${id} (${hold.status})...`);
      await invokeOwnerMethod("deny_hold", id);
    }
  }
}

async function main() {
  await ensureCleanDayAgent();

  const facServer = createFacilitatorApp().listen(4020);
  const demoServer = createDemoApisApp().listen(4021);
  await new Promise((r) => setTimeout(r, 2000));

  let stopWatcher = false;
  const approvedHolds = new Map();

  // Simulated Human Owner watching for Pending Holds on-chain and signing `approve_hold`
  const watcherPromise = (async () => {
    while (!stopWatcher) {
      for (let id = 1; id <= 25; id++) {
        if (approvedHolds.has(id)) continue;
        let hold;
        try {
          hold = await readHold(RPC_URL, PASSPHRASE, WALLET_ID, id);
        } catch {
          break;
        }
        if (hold.status === "Pending") {
          try {
            await new Promise((r) => setTimeout(r, 1500));
            const txHash = await invokeOwnerMethod("approve_hold", id);
            approvedHolds.set(id, txHash);
          } catch (err) {
            console.error(`  [Owner Wallet] Error approving hold #${id}:`, err);
          }
        }
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  })();

  let agentOutput = "";
  try {
    await new Promise((resolve, reject) => {
      const child = spawn("node", ["examples/research-agent/dist/run-demo-day.js"], {
        cwd: ROOT_DIR,
        env: process.env,
      });
      child.stdout.on("data", (chunk) => {
        const str = chunk.toString();
        agentOutput += str;
        process.stdout.write(str);
      });
      child.stderr.on("data", (chunk) => {
        const str = chunk.toString();
        agentOutput += str;
        process.stderr.write(str);
      });
      child.on("close", (code) => {
        if (code === 0) resolve(undefined);
        else reject(new Error(`research-agent exited with code ${code}`));
      });
    });

    const summary = await readAgentSummary(RPC_URL, PASSPHRASE, WALLET_ID, AGENT_PUB);
    const spentUsdc = formatStroopsToUsdc(summary.spentTodayStroops);
    if (spentUsdc !== "3.45") {
      throw new Error(`Expected final spentToday == 3.45 USDC, got ${spentUsdc} USDC`);
    }

    // Step 5: Verify Test 23 — Indexer Sync & On-Chain State Reconciliation!
    console.log("\n[Test 23] Running Event + Auth-XDR Indexer & On-Chain Reconciliation...");
    const indexer = await createIndexerBundle({
      pgliteDir: "memory://",
      enableBackgroundPoll: false,
    });
    const idxServer = indexer.app.listen(4022);
    try {
      const overviewRes = await fetch(`http://localhost:4022/wallets/${WALLET_ID}/overview`);
      const overview = await overviewRes.json();
      console.log(
        `  ✓ Reconciliation Matched: ${overview.reconciliation.matched} | On-Chain: ${overview.reconciliation.agents[0]?.onChainSpentTodayUsdc} USDC | Indexed: ${overview.reconciliation.agents[0]?.indexedSpentTodayUsdc} USDC`
      );
      console.log(`  ✓ Indexed Spend Ledger Rows: ${overview.recentPayments.length} events`);
      if (!overview.reconciliation.matched) {
        throw new Error(
          `Reconciliation mismatch: ${JSON.stringify(overview.reconciliation, null, 2)}`
        );
      }

      const txMatches = [
        ...agentOutput.matchAll(/https:\/\/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g),
      ].map((m) => m[1]);

      const evidence = {
        verifiedAt: new Date().toISOString(),
        walletAddress: WALLET_ID,
        agentPublicKey: AGENT_PUB,
        finalOnChainSpentTodayUsdc: spentUsdc,
        remainingDailyBudgetUsdc: formatStroopsToUsdc(summary.remainingBudgetStroops),
        reconciliation: overview.reconciliation,
        indexedLedgerSample: overview.recentPayments,
        ownerApprovalTxs: Object.fromEntries(approvedHolds.entries()),
        agentLifecycleTxHashes: txMatches,
      };
      await fs.writeFile(
        path.join(ROOT_DIR, "deployments/testnet-e2e-evidence.json"),
        JSON.stringify(evidence, null, 2) + "\n"
      );
      console.log("\n✓ Saved Tests 22 & 23 live Testnet evidence to deployments/testnet-e2e-evidence.json");
    } finally {
      indexer.stopPolling();
      await indexer.db.close();
      idxServer.close();
    }
  } finally {
    stopWatcher = true;
    await watcherPromise.catch(() => {});
    facServer.close();
    demoServer.close();
  }
}

main().catch((err) => {
  console.error("E2E Testnet verification failed:", err);
  process.exit(1);
});
