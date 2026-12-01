# KryptWarden — Architecture & Build Design Deep Dive

> **Engineering Reference (Phase 1 Implementation)**
> Combines high-resolution visual architecture diagrams with detailed protocol sequence, state-machine, storage-layout, and cryptographic verification diagrams so judges, security auditors, and contributors can understand every boundary in minutes.

---

## 1. System Trust Boundary & Zero-Trust Payment Architecture

![KryptWarden System Trust Boundary & Zero-Trust Payment Architecture](./assets/system-architecture.png)

### Why This Architecture Is Uniquely Safe

Most "AI agent wallets" today wrap a raw private key inside a backend policy proxy. If the agent runtime or the policy server is compromised, the attacker extracts the key or spoofs the server and drains 100% of the treasury.

KryptWarden inverts the trust boundary completely by placing **cryptographic authority inside a Soroban Custom Account (`CustomAccountInterface`)**:

1. **Untrusted Agent Runtime (`@kryptwarden/sdk`, Zero XLM):**
   - Holds only a locally generated `ed25519` keypair (`32-byte` public key, `64-byte` signature).
   - Holds **0 XLM** and **0 USDC**. Its key is *not* a funded Stellar account; it is a scoped capability credential recognized solely by the owner's `KryptWardenWallet` contract.
   - Cannot call `withdraw`, `update_policy`, `approve_hold`, `pause`, or `upgrade` — those entrypoints require the human owner's `Address::require_auth()` via OpenZeppelin `Ownable`.
2. **Paid Seller API Layer (`@x402/express`):**
   - Standard HTTP 402 endpoints advertising `scheme: "exact"`, `network: "stellar:testnet"`, `asset: USDC_SAC`, and `payTo: Seller_G`.
   - Zero KryptWarden-specific server code is required on the seller side: any x402-compliant Stellar API works natively.
3. **Fee Sponsorship Layer (`packages/facilitator` — Facilitator + Hold Relayer):**
   - Runs **unmodified `@x402/stellar@2.32.0` `ExactStellarScheme`** to verify and settle agent x402 payments while sponsoring Stellar XLM network fees.
   - Exposes rate-limited `/relayer/hold` and `/relayer/rejection` endpoints that pre-simulate agent-signed intents for free before sponsoring Soroban transaction fees, keeping agents 100% XLM-free.
   - Even if compromised, the facilitator/relayer **cannot forge an agent's `ed25519` signature or an owner's wallet signature**. Its worst-case failure mode is liveness denial (which fails closed with zero payment).
4. **Stellar / Soroban On-Chain Truth (`KryptWardenWallet`, `KryptWardenFactory`, `USDC SAC`):**
   - Whenever `USDC_SAC.transfer(wallet, seller, amount)` executes, the Soroban host automatically invokes `KryptWardenWallet::__check_auth(signature_payload, sig, auth_contexts)`.
   - Built on **OpenZeppelin Stellar Contracts `v0.8.0`** (`Ownable` 2-step transfer, `Pausable` emergency kill switch, gated `Upgradeable`, and `verifiers::ed25519`).
5. **Read-Only Event & XDR Indexer (`packages/indexer` + PostgreSQL):**
   - Polls Soroban RPC `getEvents` for USDC SAC transfers (`from == wallet`) and wallet lifecycle events (`HoldCreated`, `HoldApproved`, `HoldDenied`, `PaymentRejected`, `PolicyUpdated`), decoding the confirmed transaction's `SorobanAuthorizationEntry` XDR (`KwSignature`) to attribute every cent to the exact `agent_key` and `hold_id`.
   - Continuously reconciles indexed database totals against live Soroban contract storage (`get_agent_summary`).

### Detailed Trust-Zone & Data-Flow Diagram

```mermaid
flowchart TB
    subgraph AgentRuntime["1. Untrusted Agent Zone (Zero XLM, Zero Custody)"]
        CLI["kryptwarden keygen CLI"] -->|"Generates local ed25519 key"| Key[("Local Agent Secret Key (Never transmitted)")]
        Key --> SDK["AI Agent + kryptwarden.fetch()"]
    end

    subgraph CommerceLayer["2. HTTP 402 Commerce & Fee-Sponsorship Zone"]
        SellerAPI["x402 Seller APIs (search / llm / dataset)"]
        Facilitator["x402 Facilitator (Unmodified ExactStellarScheme)"]
        HoldRelayer["Rate-Limited Hold & Rejection Relayer"]
    end

    subgraph SorobanChain["3. Stellar Testnet / Soroban Consensus Zone (Source of Truth)"]
        Factory["KryptWardenFactory (1-Sig Browser Deploy)"]
        Wallet["KryptWardenWallet (__check_auth + OZ Ownable/Pausable/Upgradeable)"]
        SAC["Circle USDC Token Contract (SEP-41 SAC)"]
    end

    subgraph ControlAndAudit["4. Read-Only Audit & Human Control Zone"]
        Indexer["Event + Auth-XDR Indexer & Reconciler"]
        PG[("PostgreSQL Ledger")]
        Web["Next.js 15 Owner Dashboard"]
        WalletsKit["Stellar Wallets Kit v2 (Freighter / Varial / Lobstr)"]
    end

    SDK -->|"A1. GET /paid/resource"| SellerAPI
    SellerAPI -->|"A2. 402 Payment Required"| SDK
    SDK -->|"A3. Retry + PAYMENT-SIGNATURE (Signed Auth Entry)"| SellerAPI
    SellerAPI -->|"A4. POST /verify & /settle"| Facilitator
    Facilitator -->|"A5. Fee-Sponsored SAC.transfer()"| SAC
    SAC -->|"A6. Host __check_auth()"| Wallet

    SDK -.->|"B1. Over-Limit SignedAgentIntent"| HoldRelayer
    HoldRelayer -.->|"B2. Free Simulate -> Sponsor request_hold()"| Wallet

    SAC -->|"Transfer Events"| Indexer
    Wallet -->|"Hold / Policy / Rejection Events"| Indexer
    Indexer --> PG
    PG --> Web
    Wallet -.->|"Direct RPC State Read (Reconciliation)"| Indexer

    Web -->|"Unsigned Admin / Approval XDR"| WalletsKit
    WalletsKit -->|"Owner Signed Tx"| Factory
    Factory -->|"Deploys"| Wallet
    WalletsKit -->|"register_agent / approve_hold / pause / withdraw"| Wallet
```

---

## 2. On-Chain Policy Engine & Hold State Machine (`__check_auth`)

![KryptWarden On-Chain Policy Engine & Hold State Machine](./assets/policy-hold-engine.png)

### Step-by-Step Walkthrough of Every Payment Decision

Whenever an agent signs a Soroban authorization entry for `USDC.transfer(wallet, seller, amount)`, `KryptWardenWallet::__check_auth` evaluates **seven deterministic cryptographic and policy gates** in strict order:

1. **Global Circuit Breaker (`OpenZeppelin Pausable`):** If the owner triggered the emergency kill switch (`paused() == true`), reject immediately with `KwError::WalletPaused`.
2. **Replay Guard (`UsedRequestId`):** Verify `sig.request_id` has never been used before; mark it consumed in temporary storage (`7-day` ledger TTL). Combined with Soroban's host-enforced auth nonce and `signature_expiration_ledger`, replay is impossible.
3. **Cryptographic Signature Verification (`OpenZeppelin ed25519`):** Verify `ed25519::verify(&env, &signature_payload, &sig.agent_key, &sig.signature)` over the exact host-computed `Hash<32>` authorization digest.
4. **Single-Invocation Context Isolation:** Enforce `auth_contexts.len() == 1` (which also blocks nested `sub_invocations`), verify `Context::Contract` targets **only** `config.usdc_token`, function `"transfer"`, `from == current_contract_address()`, and `amount > 0`.
5. **Gate 1 — Agent Lifecycle & Expiry:** Verify `agent.status == AgentStatus::Active` (not `Paused` or `Revoked`) and `ledger.timestamp() < agent.policy.expires_at`.
6. **Gate 2 — Seller Allowlist:** Verify `seller` is explicitly listed in `agent.policy.allowed_sellers` (bounded to `<= 32` addresses for deterministic `O(1)` gas).
7. **Gate 3 & Gate 4 — UTC Day Rollover, Budget Reservation & Hold Branching:**
   - Compute `day_index = ledger.timestamp() / 86_400`. If a new UTC day began, reset `spent_today = 0` while carrying forward active non-expired holds (and lazily pruning expired holds).
   - **Fast Path (`hold_id == None`):** Verify `spent_today + active_reserved + amount <= daily_budget` **and** `amount <= auto_approve_limit`. Increment `spent_today` silently (no custom event inside `__check_auth`, keeping `@x402/stellar` 100% fork-free) and settle!
   - **Hold Path (`hold_id == Some(id)`):** Verify Hold `#id` belongs to `sig.agent_key`, status is `Approved` (not `Pending`, `Denied`, `Consumed`, `Expired`, or `Cancelled`), `now < hold.expires_at`, exact `(seller, amount)` match, and `spent_today + active_reserved <= daily_budget`. Transition Hold `#id -> Consumed`, remove from `active_hold_ids`, increment `spent_today`, and settle!

### Complete Hold & Spend Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> Evaluating: Incoming Agent Payment Intent

    state "Gates 1-2: Identity & Counterparty" as G12 {
        Evaluating --> CheckStatus
        CheckStatus --> HardRejected:Wallet Paused / Agent Paused or Revoked / Past Expiry
        CheckStatus --> CheckAllowlist: Agent Active & Unexpired
        CheckAllowlist --> HardRejected: Seller Not in Allowlist
        CheckAllowlist --> SyncLedgerDay: Seller Allowed
    }

    state "Gate 3: UTC Rollover & Reservation Math" as G3 {
        SyncLedgerDay --> PruneExpiredHolds: Reset spent_today if UTC day advanced
        PruneExpiredHolds --> CheckDailyCap: Sum unexpired Pending + Approved holds
        CheckDailyCap --> HardRejected: spent_today + reserved + amount > daily_budget
    }

    CheckDailyCap --> ThresholdSplit: Within Daily Budget

    state "Gate 4: Auto-Approve vs. Human Checkpoint" as G4 {
        ThresholdSplit --> FastSettle: hold_id == None AND amount <= auto_approve_limit
        ThresholdSplit --> NeedsHold: hold_id == None AND amount > auto_approve_limit
        ThresholdSplit --> VerifyApprovedHold: hold_id == Some(id)

        NeedsHold --> PendingHold: Relayer submits signed request_hold() (Reserves budget)
        PendingHold --> ApprovedHold: Owner signs approve_hold(id)
        PendingHold --> DeniedHold: Owner signs deny_hold(id) (Releases budget)
        PendingHold --> TimedOutHold: now >= expires_at (Lazily releases budget — Silence = No)
        PendingHold --> CancelledHold: Owner calls revoke_agent() (Releases budget)

        ApprovedHold --> Fresh402Verify: SDK fetches fresh 402 & asserts (seller, amount) == Hold
        Fresh402Verify --> VerifyApprovedHold: Retries x402 with hold_id = Some(id)
        VerifyApprovedHold --> HardRejected: Wrong Agent/Seller/Amount, Expired, or Already Used
        VerifyApprovedHold --> HoldSettle: Exact Match -> Mark Hold Consumed & Add to spent_today
    }

    FastSettle --> AtomicUSDCTransfer: SEP-41 USDC.transfer()
    HoldSettle --> AtomicUSDCTransfer: SEP-41 USDC.transfer()
    AtomicUSDCTransfer --> [*]: Tx Confirmed (or Full State Rollback if SAC transfer traps)
    HardRejected --> [*]
    DeniedHold --> [*]
    TimedOutHold --> [*]
    CancelledHold --> [*]
```

---

## 3. Cryptographic Domain Separation & Replay Defense Architecture

Because an agent key is a raw `ed25519` public key (`BytesN<32>`) rather than a classic Stellar `G...` account, KryptWarden uses two complementary, non-overlapping signature domains so a signature from one flow can **never** be replayed in another:

```mermaid
flowchart LR
    subgraph Domain1["Flow A: Direct x402 Payment Auth (__check_auth)"]
        Preimage1["Host HashIdPreimageSorobanAuthorization (network_id + host nonce + expiration_ledger + USDC.transfer args)"]
        Digest1["SHA-256 Digest (signature_payload: Hash<32>)"]
        Sig1["Agent ed25519 Signature + KwSignature { agent_key, sig, request_id, hold_id }"]
        Preimage1 --> Digest1 --> Sig1
    end

    subgraph Domain2["Flow B: Relayer-Sponsored Intent (request_hold / record_rejected_attempt)"]
        Preimage2["SignedAgentIntent XDR (domain: KW_HOLD1 | KW_REJ1 + network_id + wallet_addr + agent_key + seller + amount + request_id + max_ledger)"]
        Digest2["SHA-256 Digest of Canonical ScVal XDR"]
        Sig2["Agent ed25519 Signature + UsedRequestId Replay Lock"]
        Preimage2 --> Digest2 --> Sig2
    end
```

- **Cross-Network Replay Blocked:** Both flows bind `network_id` (`SHA-256("Test SDF Network ; September 2015")` vs. Mainnet).
- **Cross-Wallet Replay Blocked:** Flow A binds `wallet` in `transfer(from: wallet, ...)`; Flow B binds `wallet: env.current_contract_address()`.
- **Cross-Function Confusion Blocked:** Flow B prefixes canonical XDR with explicit domain tags (`KW_HOLD1` vs. `KW_REJ1`), which can never collide with Stellar's `ENVELOPE_TYPE_SOROBAN_AUTHORIZATION` preimage in Flow A.
- **Stale Intent Replay Blocked:** Flow A enforces `signature_expiration_ledger`; Flow B enforces `env.ledger().sequence() <= max_ledger` plus `DataKey::UsedRequestId(request_id)`.

---

## 4. Monorepo Build Design & Parallel Workstreams

![KryptWarden Monorepo Build Design & Parallel Workstreams](./assets/monorepo-build-design.png)

### Dependency & Build Pipeline Graph

```mermaid
flowchart BT
    subgraph L1["Layer 1: On-Chain Rust Workspace (contracts/)"]
        OZ["OpenZeppelin Stellar v0.8.0 (Ownable, Pausable, Upgradeable, Ed25519)"]
        Wallet["contracts/kryptwarden-wallet"]
        Factory["contracts/kryptwarden-factory"]
        OZ --> Wallet
        OZ --> Factory
    end

    subgraph L2["Layer 2: Protocol Services & Developer SDK (packages/)"]
        SDK["packages/sdk (@kryptwarden/sdk + CLI)"]
        Fac["packages/facilitator (x402 ExactStellarScheme + Hold Relayer)"]
        Demo["packages/demo-apis (search / summarize / dataset / scrape)"]
    end

    subgraph L3["Layer 3: Audit Data & Human Control Plane"]
        Idx["packages/indexer (RPC Event/XDR Poller + Drizzle + Reconciliation)"]
        Web["apps/web (Next.js 15 Owner Dashboard + Stellar Wallets Kit v2)"]
        Docs["apps/docs (Fumadocs Developer Portal, developers.kryptwarden.xyz)"]
        AgentEx["examples/research-agent (End-to-End Autonomous Buyer)"]
    end

    Wallet -.->|"Contract Spec & XDR Types"| SDK
    Wallet -.->|"Simulated & Settled via RPC"| Fac
    Wallet -.->|"Events & Ledger State"| Idx
    Factory -.->|"1-Sig Deploy XDR"| Web
    Fac --> Demo
    SDK --> AgentEx
    Demo --> AgentEx
    Idx --> Web
    SDK -.->|"Documented API & Quickstart"| Docs
```

Each package compiles, lints, and tests independently via **Turborepo** (`pnpm build`, `pnpm test`, `pnpm typecheck`) alongside Cargo (`pnpm test:contracts`, `pnpm build:contracts`), enabling fast incremental verification with zero circular dependencies.
