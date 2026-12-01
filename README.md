# KryptWarden

**Policy-enforced Soroban smart wallets for AI agents: on-chain USDC spending rules, human-approved holds, instant kill switch, and zero-XLM x402 payments on Stellar.**

[![Stellar Testnet Protocol 30](./docs/assets/badges/stellar-testnet.svg)](https://stellar.expert/explorer/testnet/contract/CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO)
[![OpenZeppelin Stellar v0.8.0](./docs/assets/badges/openzeppelin.svg)](./docs/SECURITY_MAINNET_CHECKLIST.md)
[![Agentic Payments x402 v2.32](./docs/assets/badges/x402.svg)](./docs/ARCHITECTURE_DEEP_DIVE.md)
[![Verification 23/23 Passing](./docs/assets/badges/tests-passing.svg)](./docs/TECHNICAL_REPORT.md)

**Live:** [Dashboard & demo](https://www.kryptwarden.xyz) · [Developer docs](https://developers.kryptwarden.xyz) · [SDK on npm](https://www.npmjs.com/package/@kryptwarden/sdk) (`npm i @kryptwarden/sdk`) · [Releases (attested contract WASMs)](https://github.com/martins-ngene/kryptwarden/releases)

| Hosted service (Stellar Testnet) | URL |
| :--- | :--- |
| Owner dashboard | https://www.kryptwarden.xyz |
| Developer portal (docs, quickstart, API reference) | https://developers.kryptwarden.xyz |
| x402 facilitator & zero-XLM hold relayer | https://pay.kryptwarden.xyz |
| Indexer & spend API | https://api.kryptwarden.xyz |
| Paid demo seller APIs | https://demo-apis.kryptwarden.xyz |

![KryptWarden System Trust Boundary & Zero-Trust Payment Architecture](./docs/assets/system-architecture.png)

---

## Why KryptWarden Exists

AI agents now pay for APIs, LLM inference, and datasets autonomously over HTTP-native protocols like **x402**. Today, giving an agent purchasing power usually means handing its process a raw funded private key — creating three unacceptable risks:

1. **Unlimited Treasury Exposure:** A hallucinating, buggy, or prompt-injected agent can drain the entire wallet in seconds.
2. **Zero Human Checkpoint:** High-value or unusual purchases settle immediately with no human-in-the-loop gate.
3. **Mutable Off-Chain Logs:** Spending rules enforced only in an application server can be bypassed or edited if the backend is compromised.

**KryptWarden moves spend authority into a Soroban Custom Account (`__check_auth`) on Stellar:**
- Funds stay inside an owner-controlled smart wallet (`KryptWardenWallet`), built on **OpenZeppelin Stellar Contracts `v0.8.0`**.
- Each agent holds only a local `ed25519` capability key with **0 XLM** and **0 USDC**.
- Payments at or below the agent's threshold settle automatically via **x402**; payments above the threshold reserve budget on-chain and wait in the owner's **Approvals Inbox** for a wallet signature (**silence means no**).
- Developers add all of this to any TypeScript agent with **one drop-in `kw.fetch()` call**.

### Why Now: Agents With Wallets Are Already Losing Money

In each of these incidents, an AI agent's output, or a compromised dashboard, had direct authority to move funds. KryptWarden removes that link: a Soroban contract checks every payment against the owner's policy, and anything above the agent's limit waits for a human.

| Incident | What happened | How KryptWarden limits it |
| :--- | :--- | :--- |
| **Freysa** (Nov 2024) | A player talked the agent into releasing its ~$47,000 prize pool after 482 attempts, by convincing it that its payout function also handled incoming funds. ([The Block](https://www.theblock.co/post/328747/human-player-outwits-freysa-ai-agent-in-47000-crypto-challenge)) | The agent key can't move more than its daily budget; a large transfer becomes a hold only the owner can approve. |
| **AIXBT** (Mar 2025) | An attacker got into the agent's dashboard and queued two replies that sent 55.5 ETH (~$106,000) from its wallet. ([Cointelegraph](https://cointelegraph.com/news/hacker-breaches-ai-crypto-bot-aixbt-steals-55-eth)) | A compromised server or dashboard can't exceed the on-chain policy. The contract decides, not the backend. |
| **Grok × Bankr** (May 2026) | A gifted NFT unlocked transfer permissions, then a Morse-code post got the agents to send 3 billion DRB tokens (~$150,000–$200,000). ([OECD AI Incidents](https://oecd.ai/en/incidents/2026-05-04-4a73), [CryptoSlate](https://cryptoslate.com/how-one-trader-exploited-grok-and-morse-code-to-trick-ai-agent-into-sending-billions-of-crypto-tokens-from-a-verified-wallet/)) | Widening an agent's permissions needs the owner's signature (`update_policy`); an unknown recipient isn't on the seller allow-list, so the contract refuses. |
| **Bankr** (May 2026) | An attacker reached at least 14 user wallets; some users reported losing up to $150,000, and Bankr paused all transactions. ([Cointelegraph](https://cointelegraph.com/news/bankr-disables-transactions-after-14-wallets-hacked)) | Per-agent budgets cap the damage, and the owner's kill switch freezes every agent in one signature. |
| **OpenAI research agent** (disclosed Oct 2026) | An agent that ran out of test funds used a publicly known recovery phrase to spend from someone else's wallet to finish its task. ([CoinDesk](https://www.coindesk.com/tech/2026/10/16/an-openai-agent-ran-out-of-ethereum-funds-and-took-from-a-wallet-it-did-not-own)) | Agents improvise when blocked. KryptWarden gives them a sanctioned budget and sends anything beyond it to a human. Silence means no. |

**The industry is still working on it.** Coinbase launched [Agentic Wallets](https://www.coinbase.com/developer-platform/discover/launches/agentic-wallets) (Feb 2026) with session and per-transaction spending caps enforced inside its own secure enclaves, and Visa and Mastercard keep updating their agentic-commerce tools because agents can act outside their instructions ([American Banker](https://www.americanbanker.com/payments/news/mastercard-visa-launch-agentic-ai-risk-tools)). KryptWarden's difference: the limits live **on-chain**, in open-source contracts anyone can verify, with **human approval built in**, rather than inside one company's infrastructure.

*Figures are as reported by the linked sources at the time of each incident.*

---

## Live Stellar Testnet Deployment

Every contract and all 6 steps of our Section 3 Research Agent day are live and verifiable right now on Stellar Testnet:

| Component | Stellar Testnet Address / Transaction |
| :--- | :--- |
| **`KryptWardenFactory` Contract** | [`CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR`](https://stellar.expert/explorer/testnet/contract/CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR) |
| **Demo `KryptWardenWallet` (Funded w/ Circle USDC)** | [`CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO`](https://stellar.expert/explorer/testnet/contract/CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO) |
| **Circle Testnet USDC (SEP-41 SAC)** | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| **Auto-Approved x402 Payment (`0.05 USDC` → `search.demo`)** | [`b29fa508...102e`](https://stellar.expert/explorer/testnet/tx/b29fa5082cbd7601e15a1e14c7290a481b371d9198a0994a50f7ee772188102e) |
| **Zero-XLM Relayer `request_hold` (`3.00 USDC` → `data.demo`)** | [`d3b8e47d...8010`](https://stellar.expert/explorer/testnet/tx/d3b8e47dc7eab6a38d805937976a10c5f7c70c7b286abf9e36c45fa7f0538010) |
| **Owner Wallet `approve_hold(#3)` Signature** | [`d8bf521f...22cd`](https://stellar.expert/explorer/testnet/tx/d8bf521f8331c4ff4bc523877c0b4a2010f8a245cd63c6bf68b4962c5ea822cd) |
| **Approved-Hold x402 Settlement (`3.00 USDC` → `data.demo`)** | [`3473d66d...5905`](https://stellar.expert/explorer/testnet/tx/3473d66d2bc73802cc59a7df2b8955b77be3ad3f6486fe882ce8b16165aa5905) |
| **Policy Rejection (`REJECTED_SELLER` → `scrape.xyz`)** | [`451aa27a...ebd4`](https://stellar.expert/explorer/testnet/tx/451aa27aa34e5d9958ddc6dd13c6ec43f43286d372866775d2c2e44d599bebd4) |
| **Policy Rejection (`REJECTED_BUDGET` → `data.demo`)** | [`1159cf06...c256`](https://stellar.expert/explorer/testnet/tx/1159cf0659a0eb2b74ea6419daaee6d50fc75394a32ee5a476bc9e0e9ed9c256) |

---

## How KryptWarden Works Under the Hood

![On-Chain Policy Engine & Hold State Machine](./docs/assets/policy-hold-engine.png)

### End-to-End Payment & Hold Flow

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Human Owner (Dashboard + Wallet)
    participant Agent as AI Agent (@kryptwarden/sdk)
    participant API as Paid API (@x402/express)
    participant Fac as Facilitator + Hold Relayer
    participant Chain as KryptWardenWallet + USDC SAC

    Agent->>API: kw.fetch("GET /paid/dataset/market")
    API-->>Agent: 402 Payment Required ($3.00 USDC, payTo: data.demo)

    alt Fast Path (Amount <= Auto-Approve Limit)
        Agent->>Agent: Sign Soroban Auth Entry (hold_id: None)
        Agent->>API: Retry + PAYMENT-SIGNATURE header
        API->>Fac: /verify & /settle (unmodified @x402/stellar)
        Fac->>Chain: Fee-sponsored USDC.transfer() -> __check_auth() -> OK
        API-->>Agent: 200 OK + Paid Resource
    else Hold Path (Amount > Limit, within Daily Budget)
        Agent->>Fac: POST /relayer/hold (Signed KW_HOLD1 XDR Intent)
        Fac->>Chain: Free simulate -> Sponsor request_hold() ($3.00 reserved)
        Chain-->>Owner: Approvals Inbox shows Hold + countdown
        Owner->>Chain: Sign approve_hold(id) with Stellar Wallet
        Agent->>API: Fetch fresh 402 & verify (payTo, amount) == Hold
        Agent->>API: Retry + PAYMENT-SIGNATURE (hold_id: Some(id))
        API->>Fac: /verify & /settle
        Fac->>Chain: USDC.transfer() -> __check_auth consumes Hold once -> OK
        API-->>Agent: 200 OK + Paid Resource
    end
```

---

## Monorepo Architecture & Build Design

![Monorepo Build Design & Parallel Workstreams](./docs/assets/monorepo-build-design.png)

| Workspace | Description |
| :--- | :--- |
| `contracts/kryptwarden-wallet` | Soroban Custom Account (`__check_auth`), OpenZeppelin `Ownable` (2-step), `Pausable`, `Upgradeable`, holds, UTC rollover, and 22 unit tests (`34 KB` WASM). |
| `contracts/kryptwarden-factory` | 1-signature deterministic `KryptWardenWallet` factory (`6.5 KB` WASM). |
| `packages/sdk` (`@kryptwarden/sdk`) | Drop-in `kw.fetch()`, `kryptwarden keygen` & `inspect` CLI, custom-account ScVal auth signer, fresh-402 hold polling, and deterministic typed errors. |
| `packages/facilitator` | Zero-fork `@x402/stellar` `ExactStellarScheme` facilitator (`:4020`) + rate-limited `/relayer/hold` & `/relayer/rejection` gas sponsor. |
| `packages/demo-apis` | Paid x402 Stellar endpoints (`search.demo` \$0.05, `llm.demo` \$0.20, `data.demo` \$3.00 / \$2.00) + unlisted `scrape.xyz` (\$0.10) (`:4021`). |
| `packages/indexer` | Soroban RPC `getEvents` + CAP-71 `sorobanCredentialsAddressV2` XDR decoder, PostgreSQL / PGlite ledger, and on-chain state reconciliation (`:4022`). |
| `apps/docs` | Fumadocs developer portal: quickstart, concepts, guides, SDK / REST / contract reference (`:3001`, [developers.kryptwarden.xyz](https://developers.kryptwarden.xyz)). |
| `apps/web` | Next.js 15 + Tailwind v4 Owner Dashboard with Stellar Wallets Kit v2, Policy Planner, Live Approvals Inbox, Spend Ledger, and Kill Switch (`:3000`). |
| `examples/research-agent` | Standalone autonomous research agent executing the 6-step Section 3 day end-to-end. |

---

## One-Function SDK Integration

[`@kryptwarden/sdk`](https://www.npmjs.com/package/@kryptwarden/sdk) is published on npm with build provenance. Full API: [`packages/sdk/README.md`](./packages/sdk/README.md).

```bash
npm install @kryptwarden/sdk
npx @kryptwarden/sdk keygen --out .env.agent   # local agent key, needs 0 XLM
```

Register the printed public key under **Register Agent** at [kryptwarden.xyz](https://www.kryptwarden.xyz), then:

```typescript
import { createKryptWarden } from "@kryptwarden/sdk";

const kw = createKryptWarden({
  walletAddress: process.env.KW_WALLET_ADDRESS!, // C... Soroban smart wallet
  agentSecretKey: process.env.KW_AGENT_SECRET_KEY!, // Local ed25519 key (0 XLM!)
  network: "stellar:testnet",
});

// Auto-approves <= $1.00, pauses for owner approval > $1.00, throws typed errors out-of-policy
const res = await kw.fetch("https://demo-apis.kryptwarden.xyz/paid/search?q=soroban");
console.log(await res.json());
```

On Testnet the SDK uses the hosted hold & rejection relayer (`https://pay.kryptwarden.xyz`) by default. Set `relayerUrl` (or `FACILITATOR_URL`) to point at your own, as the local quickstart below does.

Full guides and reference: **[developers.kryptwarden.xyz](https://developers.kryptwarden.xyz)**. Judges can follow the [15-minute quickstart](https://developers.kryptwarden.xyz/docs/quickstart) end to end against the hosted Testnet stack.

---

## Local Quickstart (Zero Docker Required)

**Prerequisites:** Node.js `>= 22`, `pnpm >= 10`, Rust `>= 1.84` (`wasm32v1-none`), `stellar-cli >= 28`.

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Run all 23 Soroban contract & factory unit tests + TypeScript SDK tests
pnpm test:contracts
pnpm test

# 3. Provision fresh Stellar Testnet contracts + 50 USDC Demo Wallet (or use existing .env)
node scripts/deploy-testnet.mjs

# 4. Boot Facilitator (:4020), Demo APIs (:4021), Indexer (:4022), and Dashboard (:3000)
#    (.env points the SDK and dashboard at these local services instead of the hosted ones)
pnpm build
pnpm dev
```

Open **`http://localhost:3000`** to inspect the live Demo Wallet, connect Freighter / Varial / Lobstr, deploy a new wallet in one signature, or approve live holds.

To run the full automated 6-step Stellar Testnet x402 & Reconciliation verification (`Tests 22 & 23`):

```bash
node --env-file=.env scripts/verify-e2e-testnet.mjs
```

---

## Automated CI/CD & SEP-55 Attestation Pipeline

Every push, pull request, and version tag passes through a multi-stage GitHub Actions pipeline (`.github/workflows/ci.yml` and `.github/workflows/cd.yml`):

```mermaid
flowchart LR
    subgraph CI["CI Quality & Security Gate (.github/workflows/ci.yml)"]
        S1["Secret & Hygiene Scan (Blocks .env / S... seeds / RESUME.md)"]
        S2["Soroban Rust Gate (cargo fmt + clippy -D warnings + 23 TDD tests + WASM < 128 KB)"]
        S3["TypeScript Monorepo Gate (pnpm build + strict typecheck + Vitest suites)"]
    end

    subgraph CD["CD & Provenance Release (.github/workflows/cd.yml)"]
        D1["SEP-55 WASM Build Attestation + GitHub Release (on v* tags)"]
        D2["Vercel Dashboard Deploy (kryptwarden.xyz)"]
        D3["Fly.io Services Deploy (Facilitator + Demo APIs + Indexer, Managed Postgres)"]
    end

    S1 --> D1
    S2 --> D1
    S3 --> D1
    S1 --> D2
    S2 --> D2
    S3 --> D2
    D2 --> D3
```

The developer portal (`apps/docs`) deploys separately through Vercel's Git integration to [developers.kryptwarden.xyz](https://developers.kryptwarden.xyz), with a preview link on every pull request.

---

## Scope & Product Roadmap

- **Phase 1 (Shipped in Buildathon):** Soroban Custom Account smart wallets, per-agent `ed25519` keys, OpenZeppelin `v0.8.0` controls, USDC budgets & holds, wallet-signed approvals, x402 facilitator + hold relayer, Spend Ledger & reconciliation.
- **Phase 2 (Roadmap — Weeks 1–6):** WebAuthn Passkeys (`secp256r1`) + OpenZeppelin Relayer gasless mobile approvals, Web Push notifications, active hours, MPP Charge mode, and OpenZeppelin Confidential Tokens (*testnet preview* with named auditor access).
- **Phase 3 (Roadmap — Week 7+ & Mainnet):** BN254 / Poseidon on-chain ZK under-limit proofs for confidential payments, MPP Session/Channel mode, MCP server wrapper for Claude/Cursor, SEP-55 attested builds, and external security audit.

### Deep-Dive Documentation
- [Architecture & Build Design Deep Dive](./docs/ARCHITECTURE_DEEP_DIVE.md)
- [Phase 1 Baseline & Phases 2–3 Roadmap](./docs/PHASE_1_AND_ROADMAP.md)
- [Security Architecture, Threat Model & Mainnet Checklist](./docs/SECURITY_MAINNET_CHECKLIST.md)
- [Phase 1 Technical Report & Testnet Verification Evidence](./docs/TECHNICAL_REPORT.md)
