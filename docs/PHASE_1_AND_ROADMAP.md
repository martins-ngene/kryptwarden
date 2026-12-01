# KryptWarden — Phase 1 Implementation Spec & Multi-Phase Product Roadmap

> **Document Status:** Canonical Engineering & Product Scope Baseline (Updated Nov 26, 2026)
> **Current Active Build Target:** **Phase 1 (7-Day Buildathon Implementation on Stellar Testnet)**
> **Long-Term Target:** Full Production Multi-Tenant Agentic Spend Control Platform on Stellar Mainnet (Phases 2 & 3)
> **Visual Deep Dive:** See [ARCHITECTURE_DEEP_DIVE.md](./ARCHITECTURE_DEEP_DIVE.md) for full trust-boundary, state-machine, and cryptographic domain diagrams.

![KryptWarden System Trust Boundary & Zero-Trust Payment Architecture](./assets/system-architecture.png)

---

## 1. Explicit Scope Boundary: What Phase 1 Ships vs. Product Roadmap

To ensure complete clarity and honesty for buildathon judges, auditors, and users, KryptWarden strictly separates **Phase 1 (shipped, live, and tested on Stellar Testnet)** from **Phases 2 and 3 (engineered into our storage/interface boundaries as the post-buildathon roadmap)**.

### Phase 1 Claims (Implemented & Verified in This Buildathon)
- **Soroban Custom Account Smart Wallet (`__check_auth`)** holding SEP-41 Circle Testnet USDC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).
- **OpenZeppelin Stellar Contracts (`v0.8.0`) Security Foundation:** Audited 2-step `Ownable`, `Pausable` global emergency kill switch, gated `Upgradeable`, and `ed25519` cryptographic verification.
- **1-Signature Smart Wallet Factory (`KryptWardenFactory`)** for instant browser deployment via Stellar Wallets Kit.
- **Per-Agent Local `ed25519` Capability Keys (Zero XLM Required):** Agents cannot withdraw funds or alter policies; keys never touch KryptWarden servers.
- **On-Chain Policy Enforcement & Hold State Machine:** Daily USDC budget with UTC day rollover, per-payment auto-approve threshold, seller `G...` allowlist, agent expiry, budget-reserving over-limit holds, single-use owner wallet approvals/denials, automatic timeout denial ("silence means no"), and instant agent pause/revocation.
- **Agent SDK (`@kryptwarden/sdk`) & Self-Hosted x402 Stack:** Drop-in `kryptwarden.fetch()`, CLI key generator, unmodified `@x402/stellar` facilitator settlement, rate-limited fee-sponsoring Hold/Rejection Relayer, 3 paid x402 Demo Seller APIs + 1 unlisted seller test API, and an end-to-end CLI Research Agent.
- **Event/XDR Indexer, Reconciliation & Owner Dashboard:** Live Approvals Inbox, Agent Policy Planner, filterable Spend Ledger with Stellar Explorer links, and on-chain vs. indexed state reconciliation.

### Roadmap Only (NOT Claimed in Phase 1 Buildathon Submission)
- **Phase 2:** Business model Plan 1 (hosted subscriptions: Free / Pro / Team) and Plan 2 (small settlement fee on agent payments, charged to sellers), WebAuthn Passkey (`secp256r1`) owner sign-in & mobile approvals, OpenZeppelin Relayer gas sponsorship for passkey-only owners, Web Push hold alerts, active-hours policy windows, CSV accounting export, Machine Payments Protocol (**MPP**) Charge mode, and **OpenZeppelin Confidential Tokens** (testnet preview with named auditor disclosure).
- **Phase 3 & Mainnet:** On-chain Zero-Knowledge under-limit proofs (**BN254 / Poseidon** on Stellar), high-frequency **MPP Session/Channel mode**, **MCP Tool Wrapper** for Claude/Cursor/agents, per-task/job-ID budgets, SEP-55 attested builds, and external third-party security audit prior to Stellar Mainnet launch.

---

## 2. Architectural Refinements & Security Decisions Adopted in Design Review

During pre-build architecture and security review, six critical engineering upgrades were incorporated into the Phase 1 specification:

| # | Refinement | Problem Solved | Phase 1 Engineering Solution |
| :- | :--- | :--- | :--- |
| **1** | **Relayer-Sponsored `request_hold` & `record_rejected_attempt`** | Agents hold **zero XLM** and use raw `ed25519` keys (not funded Stellar `G...` accounts), so an agent cannot pay Soroban gas fees directly to create a hold. | `packages/facilitator` exposes rate-limited `/relayer/hold` and `/relayer/rejection` endpoints that verify the agent's signature locally, run a **free `simulateTransaction`** first (so bad/replayed calls cost 0 XLM), and sponsor the Soroban fee. |
| **2** | **Domain-Separated `SignedAgentIntent` XDR Signatures** | Raw `BytesN<32>` agent keys cannot use `Address::require_auth()` when calling `request_hold`. | Contract verifies `ed25519_verify` over `SHA-256(SignedAgentIntent.to_xdr())` binding `(domain, network_id, wallet_address, agent_key, seller, amount, request_id, max_ledger)` + single-use `UsedRequestId` replay protection. |
| **3** | **Event-Free `__check_auth` (Zero Facilitator Fork)** | Upstream `@x402/stellar@2.32.0` rejects simulations if *any* contract other than the USDC SAC emits an event during `transfer`, and defaults `maxTransactionFeeStroops` to `50,000`. | `__check_auth` mutates `spent_today` and `HoldStatus::Consumed` silently without emitting events inside `__check_auth`. Unmodified `@x402/stellar` `ExactStellarScheme` runs natively with `{ maxTransactionFeeStroops: 2_000_000 }`. Indexer attributes payments from USDC `transfer` events + auth entry XDR (`KwSignature`). |
| **4** | **Fresh HTTP 402 Re-Negotiation After Hold Approval** | Waiting up to 10 minutes for human approval invalidates the initial 402 `maxTimeoutSeconds` (~60s) and opens a seller bait-and-switch vector. | Once `Hold.status == Approved`, `@kryptwarden/sdk` issues a fresh request to obtain a new 402 challenge and strictly verifies `fresh402.(payTo, amount, asset) == approvedHold` before signing with `hold_id`. |
| **5** | **Bounded Hold Griefing & Relayer Fee-Drain Controls** | A compromised agent could spam holds to lock budget or drain relayer XLM fees. | On-chain caps (`MAX_ACTIVE_HOLDS_PER_AGENT = 8`, `MAX_ALLOWED_SELLERS = 32`) + per-agent isolated budget reservation + 1-click `revoke_agent` hold release + off-chain relayer token-bucket rate limits and daily XLM circuit breaker. |
| **6** | **OpenZeppelin `v0.8.0` + Disciplined 7-Day Scope** | Custom access/pause/upgrade code increases bug risk; fragile extras (like Testnet SDEX swap UI or UI roadmap mockups) risk schedule slip. | Standardized on **OpenZeppelin Stellar Contracts `v0.8.0`** (`soroban-sdk 28.0.0`), standard `apps/` + `packages/` + `contracts/` layout, pre-funded Demo Wallet + Circle Faucet link, and strict Day 1–7 milestones. |

---

## 3. Multi-Phase Product Evolution Roadmap

### Visual Roadmap: Phase 1 Foundation -> Phase 2 UX & Privacy -> Phase 3 ZK & High-Frequency Scale

```mermaid
flowchart TB
    subgraph P1["Phase 1: Buildathon MVP (Days 1-7 — Current Implementation)"]
        P1A["Soroban Custom Account (__check_auth) + OpenZeppelin v0.8.0"]
        P1B["USDC Budgets, Seller Allowlist, Holds & Wallet Approvals"]
        P1C["@kryptwarden/sdk + Zero-Fork x402 Facilitator + Hold Relayer"]
        P1D["Event/XDR Indexer, Reconciliation & Fintech Owner Dashboard"]
    end

    subgraph P2["Phase 2: Biometric UX, Multi-Protocol & Confidential Spend (Weeks 1-6 Post-Buildathon)"]
        P2M["Business Model: Plan 1 Hosted Subscriptions (Free / Pro / Team) + Plan 2 Settlement Fee"]
        P2A["Phase 2a (Wks 1-2): WebAuthn Passkey Signers (secp256r1) + Recovery Wallet + OZ Relayer"]
        P2B["Phase 2b (Wk 3): Mobile Web Push Alerts, Active Hours Policy & CSV Accounting Export"]
        P2C["Phase 2c (Wk 4): Machine Payments Protocol (MPP) Charge Mode in SDK & Contract"]
        P2D["Phase 2d (Wks 5-6): OpenZeppelin Confidential Token Wrapper + Named Auditor Access (Testnet Preview)"]
    end

    subgraph P3["Phase 3: Cryptographic Privacy Proofs, Streaming Scale & Mainnet (Week 7+)"]
        P3A["BN254 / Poseidon On-Chain ZK Proofs (Hidden Payment <= Per-Payment Limit)"]
        P3B["MPP Session / Channel Mode (Off-Chain Micro-Commits, Batched Settlement)"]
        P3C["MCP Server Tool Wrapper (Zero-Code Integration for Claude, Cursor & Agent Frameworks)"]
        P3D["Per-Task Budgets + External Smart Contract Audit + SEP-55 Mainnet Launch"]
    end

    P1 --> P2M
    P2M --> P2A
    P2A --> P2B
    P2B --> P2C
    P2C --> P2D
    P2D --> P3A
    P3A --> P3B
    P3B --> P3C
    P3C --> P3D
```

### Detailed Phase-by-Phase Technical Transition Plan

| Phase | Target Window | Capabilities Added | How Phase 1 Architecture Supports It Cleanly |
| :--- | :--- | :--- | :--- |
| **Phase 1** *(Current)* | Days 1–7 (Buildathon) | Custom account smart wallet, per-agent `ed25519` keys, daily USDC budgets, auto-approve limits, holds, Stellar Wallets Kit owner approvals, x402 payments, spend ledger, instant revoke & global kill switch. | Establishes `SchemaVersion = 1`, OpenZeppelin `Ownable` / `Pausable` / `Upgradeable`, modular `KwSignature` XDR enum, and clean separation between on-chain authority and off-chain indexing. |
| **Phase 2a** | Weeks 1–2 | **Passkey Owner Auth & Gasless Approvals** (Tests 24–27): Device passkey (`secp256r1`) registration, native Soroban `secp256r1` verification via OpenZeppelin `verifiers::webauthn`, classic Stellar wallet kept as recovery signer, OpenZeppelin Relayer fee sponsorship. | `Upgradeable` contract adds `OwnerSigner::PasskeySecp256r1` alongside the existing `Owner` recovery address without redeploying user wallets or moving USDC balances. |
| **Phase 2b** | Week 3 | **Mobile Push Approvals, Active Hours & CSV Export** (Tests 28, 34): Web Push notifications triggered on `HoldCreated`, 1-tap Face ID / Touch ID passkey approval on mobile, UTC time-of-day windows on `Policy`, accounting CSV export. | Indexer already captures `HoldCreated` in real time; adding a Web Push subscriber table and an `active_hours` field in `Policy` requires zero changes to the x402 payment flow. |
| **Phase 2c** | Week 4 | **MPP Charge Mode** (Test 29): Facilitator-free per-request SEP-41 SAC payments alongside x402. | Because `__check_auth` validates standard SEP-41 `USDC.transfer(wallet, seller, amount)` calls at the Soroban protocol layer, MPP Charge mode works against the **exact same on-chain `__check_auth` logic** with only an SDK transport adapter! |
| **Phase 2d** | Weeks 5–6 | **Confidential Agent Spending & Auditor View** (Tests 30–33, *labelled Testnet Preview*): Wrap agent period allowance into OpenZeppelin's Confidential Token wrapper; amounts hidden on public explorers while visible to owner + named auditor; single-payment disclosure & unwrap. | Added as an opt-in per-agent mode (`PrivacyMode::ConfidentialPreview`) while keeping public SEP-41 USDC as the default path until Stellar's UltraHonk verifier provides full ZK guarantees. |
| **Phase 3 & Mainnet** | Week 7+ | **ZK Limit Proofs, MPP Channels, MCP Server & External Audit** (Test 35): Stellar Protocol 25+ `BN254` & `Poseidon` ZK proof that a confidential payment is under `auto_approve_limit`; off-chain MPP payment channels; `@kryptwarden/mcp-server`; per-task budgets; third-party audit & Mainnet cutover. | Brings per-payment threshold holds to confidential balances, scales to thousands of sub-cent agent requests per minute, and passes our Pre-Mainnet Audit Gate Checklist before touching real funds. |

### Phase 2 Business Model

Open core: the Soroban contracts, `@kryptwarden/sdk`, the docs and self-hosting stay free and open source, because trust in a wallet that holds funds depends on open code. Revenue comes from the hosted service around them.

**Plan 1: Hosted subscriptions for wallet owners** (shown on the landing page as "coming soon")

| Tier | For | Includes |
| :--- | :--- | :--- |
| **Free** | Solo developers, hackathons | 1 wallet, a few agents, monthly volume cap, 30-day ledger history |
| **Pro** (monthly) | Startups running agents in production | More agents and volume, full ledger history, approval alerts by email / Slack / Telegram, mobile approvals, CSV and accounting export |
| **Team** (custom) | Companies with a finance team | Multiple approvers above a set amount, roles, SSO, audit reports, SLA, self-hosted licence |

Pro features build directly on Phase 2a (passkey and mobile approvals) and Phase 2b (push alerts and CSV export). Everything stays free while KryptWarden runs on Testnet; prices are announced at Mainnet launch.

**Plan 2: Settlement fee on agent payments**

The facilitator settles every x402 payment, so it can charge a small per-payment fee above the free tier: a percentage or a flat amount, charged to **sellers** (the APIs being paid) rather than agent owners. Sellers gain customers who couldn't pay them before. Phase 2 bills sellers off-chain from the facilitator's settlement records; an on-chain fee inside the wallet's transfer is a later option. Fee sponsorship (the relayer's XLM costs) is passed through at cost plus a margin, which also funds the free tier.

---

## 4. Complete Technology Stack & Engineering Rationale

Every technology below is categorized by whether it comes **directly from the Product Brief** or is an **engineering addition/refinement from our architecture & security review**, along with *why* it was chosen:

### A. On-Chain Smart Contracts (`contracts/`)
1. **Rust `1.98` + `wasm32v1-none` target** *(In Brief)* — Required native toolchain for deterministic, small (<128 KB), `#![no_std]` Stellar smart contracts.
2. **`soroban-sdk = "28.0.0"` + `stellar-cli 28.1.0`** *(In Brief, pinned to v28.0)* — Pinned to `28.0.0` so it matches both OpenZeppelin `0.8.0` and our local `stellar-cli 28.1.0` while executing natively on Stellar Testnet's Protocol 30 runtime.
3. **OpenZeppelin Stellar Contracts `v0.8.0`** (`stellar-contract-utils`, `stellar-access`, `stellar-accounts`, `stellar-macros`) *(Added in Session)* — Replaces hand-rolled admin/pause/upgrade boilerplate with battle-tested, audited 2-step `Ownable`, `Pausable` (`#[when_not_paused]`), `Upgradeable`, and `ed25519` verifier primitives.
4. **Circle Testnet USDC SEP-41 Stellar Asset Contract (`SAC`)** *(In Brief)* — Real, standard Circle USDC on Stellar Testnet (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).

### B. Agent SDK, Facilitator, Relayer & Demo APIs (`packages/` & `examples/`)
5. **TypeScript `5.8` (Strict ESM) + Node.js `22`** *(In Brief)* — Required by `@stellar/stellar-sdk v17+` (Node 22+ minimum) and provides end-to-end compile-time type safety across SDK, APIs, and frontend.
6. **`@stellar/stellar-sdk@^17.4.0`** *(In Brief)* — Official Stellar JS SDK for Soroban RPC simulation, `AssembledTransaction`, `SorobanAuthorizationEntry` ScVal signing, and XDR decoding.
7. **`@x402/core`, `@x402/stellar`, `@x402/fetch`, `@x402/express` (`v2.32.0`)** *(In Brief)* — Official multi-chain x402 v2 packages with native Stellar `exact` scheme support, used **unmodified** without risky forks.
8. **Express `5` + `zod`** *(In Brief for Demo APIs; extended to Facilitator/Relayer)* — `@x402/express` plugs natively into Express routes; `zod` validates every incoming relayer/API payload and environment variable fail-closed at startup.

### C. Event Indexer, Spend API & Database (`packages/indexer`)
9. **Fastify (or Express 5) + Drizzle ORM + PostgreSQL (`pg`)** *(Refined from Brief's "Node.js / NestJS, PostgreSQL")* —
   - **Why PostgreSQL:** Matches the brief (`PostgreSQL for the indexer`), reliable ACID transactions for idempotent `(tx_hash, event_index)` indexing, deploys cleanly on Fly.io Managed Postgres (production) or Neon/Supabase.
   - **Why Fastify/Express + Drizzle ORM instead of NestJS:** NestJS introduces heavy decorator/DI boilerplate and slower cold-starts in a 7-day solo/agent buildathon, whereas Fastify/Express + Drizzle ORM is pure TypeScript, shares types directly with `apps/web` and `packages/sdk` with zero codegen lag, and runs migrations in milliseconds. *(Note: Can be kept as NestJS if you specifically want NestJS decorators/modules!)*

### D. Owner Dashboard Web App (`apps/web`)
10. **Next.js `15` (App Router) + React `19`** *(In Brief)* — Industry-standard React framework with instant Vercel deployment (`kryptwarden.xyz`) and clean client/server boundary separation.
11. **Tailwind CSS `v4` + `shadcn/ui` + `lucide-react`** *(In Brief)* — Explicitly specified in Section 5 of the brief to deliver a calm, high-trust corporate card / fintech interface (Ramp/Brex style) without crypto clutter.
12. **`@creit-tech/stellar-wallets-kit` (`v2`)** *(In Brief)* — Official multi-wallet connector supporting Freighter, Varial, Lobstr, xBull, and WalletConnect through one unified `authModal()` and `signTransaction()` API.
13. **TanStack Query `v5`** *(Added for Reliability)* — Powers non-flickering 2-second polling on the Approvals Inbox, optimistic UI transitions after signing, and automatic cache invalidation on transaction confirmation.

- **Developer portal (`apps/docs`)** *(Added for Adoption & Judging)* — Fumadocs on Next.js 16 at `developers.kryptwarden.xyz`: a judge-ready quickstart, concepts, guides, and SDK / REST API / contract reference, with search, light/dark themes, Mermaid diagrams and `llms.txt`. Deployed through Vercel's Git integration.

### E. Monorepo, Quality Assurance & Security Tooling
14. **`pnpm` Workspaces + `Turborepo`** *(In Brief as Monorepo)* — Isolates `contracts/`, `packages/*`, `apps/web`, and `apps/docs` with cached parallel builds, typechecks, and tests so parallel coding agents never collide.
15. **`cargo test` (Soroban `testutils`) + `Vitest` + `Playwright`** *(Added/Standardized)* — `cargo test` verifies Contract Tests 1–21 natively against the Soroban host; `Vitest` covers SDK/Facilitator/Indexer unit & integration tests; `Playwright` runs our browser E2E smoke check.
16. **`cargo clippy` + CoinFabrik `cargo-scout-audit` + SEP-55 Metadata** *(Added for Security)* — Automated Rust lint and Soroban smart-contract vulnerability scanning to enforce Mainnet-grade hygiene from Day 1.
