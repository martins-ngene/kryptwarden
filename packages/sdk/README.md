# @kryptwarden/sdk

Spending limits for AI agents, enforced on-chain.

`@kryptwarden/sdk` lets an AI agent pay for [x402](https://www.x402.org/) APIs from a **KryptWarden smart wallet** on Stellar. The wallet's Soroban contract enforces the owner's policy on every payment:

- **Small payments settle on their own**, up to the agent's auto-approve limit.
- **Bigger ones wait for the owner's OK** in the dashboard. If nobody answers before the hold expires, the payment does not go through.
- **Daily budgets, seller allow-lists, expiry and a kill switch** are checked by the contract, not by the agent.
- **The agent key never needs XLM.** Hold and rejection transactions are fee-sponsored by the KryptWarden relayer.

Dashboard and live demo: **https://www.kryptwarden.xyz** · Source: [github.com/martins-ngene/kryptwarden](https://github.com/martins-ngene/kryptwarden)

> Phase 1 runs on **Stellar Testnet** with Circle Testnet USDC.

## Install

```bash
npm install @kryptwarden/sdk
```

Node.js 20 or newer. ESM only.

## 1. Create an agent key

```bash
npx @kryptwarden/sdk keygen --out .env.agent
```

This writes a fresh ed25519 keypair to `.env.agent` (file mode `0600`) and prints the public key. Paste the public key into **Register Agent** in the dashboard to set its budget, auto-approve limit, allowed sellers and expiry. The secret stays on your machine; never commit it.

## 2. Pay with `kw.fetch()`

```ts
import { createKryptWarden } from "@kryptwarden/sdk";

const kw = createKryptWarden({
  walletAddress: process.env.KW_WALLET_ADDRESS!, // your KryptWarden smart wallet (C…)
  agentSecretKey: process.env.KW_AGENT_SECRET_KEY!, // from keygen, needs 0 XLM
  network: "stellar:testnet",
});

// Use it exactly like fetch(). On a 402 it pays within policy and retries.
const res = await kw.fetch("https://api.example/paid/search?q=soroban");
```

- **At or under the auto-approve limit:** the payment settles immediately and `res` is the paid response.
- **Over the limit, within budget:** the SDK opens a hold, waits for the owner's decision, then completes or fails.
- **Against policy:** it throws a `KryptWardenPaymentError` (below). The attempt is also recorded on-chain for the owner's audit log.

### Handling outcomes

```ts
import { KryptWardenPaymentError } from "@kryptwarden/sdk";

try {
  const res = await kw.fetch(url);
} catch (err) {
  if (err instanceof KryptWardenPaymentError) {
    console.log(err.code, err.amountUsdc, err.seller, err.holdId);
  }
  throw err;
}
```

| `err.code` | Meaning |
|---|---|
| `REJECTED_BUDGET` | Would exceed the agent's daily budget |
| `REJECTED_SELLER` | Seller is not on the agent's allow-list |
| `HOLD_DENIED` | The owner denied the hold |
| `HOLD_EXPIRED` | Nobody approved the hold in time |
| `AGENT_PAUSED` / `AGENT_REVOKED` / `AGENT_EXPIRED` | The agent cannot spend right now |
| `WALLET_PAUSED` | The owner hit the kill switch |
| `BAIT_AND_SWITCH_DETECTED` | After a hold was approved, the seller asked for a different amount, recipient or asset; the SDK refuses to pay |
| `FACILITATOR_ERROR` | Network or relayer failure |

### Check the live policy

```ts
const summary = await kw.getSummary(); // budget, limits, spent today, reserved holds, allowed sellers
```

Or from the terminal:

```bash
npx @kryptwarden/sdk inspect --wallet C... --agent G...
```

## Configuration

| Option | Default | |
|---|---|---|
| `walletAddress` | required | KryptWarden smart wallet contract ID (`C…`) |
| `agentSecretKey` | required | Agent ed25519 secret (`S…`) |
| `network` | `stellar:testnet` | CAIP-2 network ID |
| `rpcUrl` | network default | Soroban RPC URL |
| `relayerUrl` | `FACILITATOR_URL` env, else `https://pay.kryptwarden.xyz` on Testnet | Hold & rejection relayer. Required on other networks |
| `usdcAssetAddress` | Circle USDC for the network | Expected SEP-41 asset |
| `holdPollIntervalMs` | `2000` | How often to check a pending hold |
| `maxHoldWaitMs` | until the hold expires | Stop waiting on a hold sooner (fails closed) |
| `onHoldCreated` | | Callback when a payment enters a hold |
| `fetchImpl` | `globalThis.fetch` | Custom fetch |

## License

MIT
