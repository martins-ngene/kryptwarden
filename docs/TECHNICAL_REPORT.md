# KryptWarden — Phase 1 Technical Report, Verification Evidence & Known Limitations

## 1. Executive Summary

KryptWarden is a **Soroban Custom Account (`CustomAccountInterface`)** smart wallet and **HTTP 402 (`x402`)** payment stack on Stellar Testnet built for autonomous AI agents. Every payment an agent makes in USDC is cryptographically verified on-chain against an owner-signed policy:

- **Under-limit payments to allowlisted sellers** settle in ~5 seconds with **zero XLM** required on the agent.
- **Over-limit payments within the daily cap** create an on-chain budget-reserving **Hold** and pause until the human owner signs `approve_hold` from their Stellar wallet (or automatically fail closed on timeout).
- **Out-of-policy attempts** (unlisted seller, budget overflow, paused/revoked/expired agent, replayed hold) are deterministically rejected on-chain and logged to the Spend Ledger.

---

## 2. Live Stellar Testnet Deployment & Build Metrics

| Artifact | Value / Metric |
| :--- | :--- |
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Settlement Token** | Circle Testnet USDC SEP-41 SAC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) |
| **`kryptwarden_wallet.wasm`** | `35,070 bytes` (`34.2 KB` — 27% of Soroban's 128 KB ceiling) · Hash: `987a855c28281980c78a009a199efbbcd04690b21f624b0bca413af2a3210090` |
| **`kryptwarden_factory.wasm`** | `6,661 bytes` (`6.5 KB`) · Hash: `a9808f096806af2af66f271178ea9dee9f7429476b1943e2715779b6386ba23a` |
| **Deployed `KryptWardenFactory`** | [`CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR`](https://stellar.expert/explorer/testnet/contract/CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR) |
| **Deployed Demo `KryptWardenWallet`** | [`CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO`](https://stellar.expert/explorer/testnet/contract/CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO) |

---

## 3. Section 9 Verification Matrix (Tests 1–23 — All Passing)

### 3.1 Automated Soroban Smart Contract Tests (`cargo test`)

All **21 mandatory contract scenarios** from Section 9 plus factory deployment and OpenZeppelin kill-switch/replay hardening pass natively in `0.64s`:

| # | Test Scenario | Contract Test Function | Result |
| :- | :--- | :--- | :--- |
| 1 | Owner deploys KryptWarden wallet | `test_01_owner_deploys_wallet` | **PASS** |
| 2 | Owner registers agent with policy | `test_02_owner_registers_agent_with_policy` | **PASS** |
| 3 | Non-owner tries to register agent or change policy | `test_03_non_owner_register_or_update_rejected` | **PASS** |
| 4 | Agent pays allowed seller under auto-approve limit | `test_04_agent_pays_allowed_seller_under_limit` | **PASS** |
| 5 | Unregistered key signs a payment | `test_05_unregistered_key_rejected` | **PASS** |
| 6 | Agent pays seller not on allowlist | `test_06_unlisted_seller_rejected` | **PASS** |
| 7 | Payment would exceed daily budget | `test_07_exceed_daily_budget_rejected` | **PASS** |
| 8 | Payment above limit with no approved hold | `test_08_over_limit_without_hold_rejected` | **PASS** |
| 9 | Agent requests hold (amount reserved) | `test_09_agent_requests_hold_reserves_amount` | **PASS** |
| 10 | Owner approves hold, agent pays matching amount once | `test_10_owner_approves_hold_and_agent_settles` | **PASS** |
| 11 | Non-owner approves hold | `test_11_non_owner_approve_hold_rejected` | **PASS** |
| 12 | Approved hold used twice | `test_12_approved_hold_cannot_be_reused` | **PASS** |
| 13 | Payment differs from approved hold (amount or seller) | `test_13_hold_mismatch_amount_or_seller_rejected` | **PASS** |
| 14 | Hold passes its timeout (expired, reservation released) | `test_14_hold_timeout_expires_and_releases_reservation` | **PASS** |
| 15 | Parallel holds & payments exceeding budget | `test_15_parallel_holds_and_payments_respect_budget_cap` | **PASS** |
| 16 | Payment after agent expiry | `test_16_payment_after_agent_expiry_rejected` | **PASS** |
| 17 | Agent paused, then pays | `test_17_paused_agent_rejected_until_resumed` | **PASS** |
| 18 | Agent revoked with pending hold (cancelled & released) | `test_18_revoke_agent_cancels_pending_holds_and_releases_amount` | **PASS** |
| 19 | UTC day rolls over (spent resets, active holds carried) | `test_19_day_rollover_resets_spent_and_carries_live_holds` | **PASS** |
| 20 | Failed token transfer (atomic rollback of state) | `test_20_failed_token_transfer_rolls_back_state_atomically` | **PASS** |
| 21 | Owner withdraws unreserved funds (holds untouched) | `test_21_owner_withdraws_unreserved_funds_preserving_holds` | **PASS** |

---

### 3.2 Live Stellar Testnet End-to-End Evidence (Tests 22 & 23)

Executed via `node --env-file=.env scripts/verify-e2e-testnet.mjs` using a **zero-XLM Research Agent** (`GC72VNLHJHRLYIP3S5M73YZ3YMNYLEU6C4Z6BZDF2SNEKTPDFDCZ733W`) against the unmodified `@x402/stellar@2.32.0` facilitator:

| Step | Action | Seller | Amount | Outcome & Cumulative Spend | Verifiable Stellar Testnet Transaction |
| :- | :--- | :--- | :--- | :--- | :--- |
| **1** | `GET /paid/search` (x402) | `search.demo` | `0.05 USDC` | **Settled (Auto-approved)** · `0.05 USDC` | [`b29fa508...`](https://stellar.expert/explorer/testnet/tx/b29fa5082cbd7601e15a1e14c7290a481b371d9198a0994a50f7ee772188102e) |
| **2** | `POST /paid/summarize` (x402) | `llm.demo` | `0.20 USDC` | **Settled (Auto-approved)** · `0.25 USDC` | [`17eecaed...`](https://stellar.expert/explorer/testnet/tx/17eecaed4515e14b273878759483091bfeda15cf8103622fe2b4f694609ce650) |
| **3a** | Relayer `request_hold` | `data.demo` | `3.00 USDC` | **Hold #3 Created** (`3.00 USDC` reserved) | [`d3b8e47d...`](https://stellar.expert/explorer/testnet/tx/d3b8e47dc7eab6a38d805937976a10c5f7c70c7b286abf9e36c45fa7f0538010) |
| **3b** | Owner Wallet `approve_hold(#3)` | `data.demo` | `3.00 USDC` | **Hold #3 Approved by Owner** | [`d8bf521f...`](https://stellar.expert/explorer/testnet/tx/d8bf521f8331c4ff4bc523877c0b4a2010f8a245cd63c6bf68b4962c5ea822cd) |
| **3c** | Fresh 402 + `GET /paid/dataset/market` | `data.demo` | `3.00 USDC` | **Settled (Owner Approved)** · `3.25 USDC` | [`3473d66d...`](https://stellar.expert/explorer/testnet/tx/3473d66d2bc73802cc59a7df2b8955b77be3ad3f6486fe882ce8b16165aa5905) |
| **4** | `GET /paid/scrape` | `scrape.xyz` | `0.10 USDC` | **Rejected (`REJECTED_SELLER`)** · `3.25 USDC` | [`451aa27a...`](https://stellar.expert/explorer/testnet/tx/451aa27aa34e5d9958ddc6dd13c6ec43f43286d372866775d2c2e44d599bebd4) |
| **5** | `POST /paid/summarize` (x402) | `llm.demo` | `0.20 USDC` | **Settled (Auto-approved)** · `3.45 USDC` | [`f468f9e0...`](https://stellar.expert/explorer/testnet/tx/f468f9e039ab1b54a46c4724103b1b757cae60a2c272a97fc4618beed351d580) |
| **6** | `GET /paid/dataset/secondary` | `data.demo` | `2.00 USDC` | **Rejected (`REJECTED_BUDGET`)** · `3.45 USDC` | [`1159cf06...`](https://stellar.expert/explorer/testnet/tx/1159cf0659a0eb2b74ea6419daaee6d50fc75394a32ee5a476bc9e0e9ed9c256) |
| **23** | **Dashboard & RPC Reconciliation** | All 3 Agents | `3.45 USDC` | **`matched: true` (`deltaStroops: "0"`)** | Verified via `/wallets/.../reconcile` |

---

## 4. Known Limitations & Honest Engineering Trade-Offs

1. **Soroban RPC 7-Day Event Retention Window:**
   - Public Soroban RPC endpoints retain `getEvents` and `getTransaction` history for ~7 days. `packages/indexer` persists every indexed event permanently into PostgreSQL so historical Spend Ledger entries survive past the 7-day RPC window, while live budget/hold enforcement always lives in persistent contract storage. If an indexer starts cold >7 days after a wallet's deployment, historical ledger backfill requires a Hubble / Galexie archive source.
2. **Third-Party Hosted Facilitator Fee Ceilings:**
   - While our smart wallet requires **zero fork** of `@x402/stellar` (because `__check_auth` emits no custom contract events), third-party hosted facilitators configured with the default `50,000`-stroop `maxTransactionFeeStroops` ceiling will reject custom-account simulations (`minResourceFee` ~120k–300k stroops). Running our self-hosted facilitator (`FACILITATOR_MAX_TX_FEE_STROOPS=2000000`) or an OpenZeppelin Relayer instance with raised resource-fee limits resolves this cleanly.
3. **Single-Account Facilitator Sequence Serialization in Phase 1:**
   - Phase 1 serializes facilitator/relayer submissions through an in-process mutex on one funded Stellar account (~1 tx per 4–5s ledger). High-throughput multi-tenant Mainnet traffic should use **OpenZeppelin Relayer Channel Accounts** (`FeeBumpTransaction` worker pool) for parallel per-ledger throughput.
4. **Public Amounts in Phase 1 (Confidential Tokens Deferred to Phase 2):**
   - All Phase 1 USDC balances and transfer amounts are publicly visible on Stellar Testnet. Phase 2 introduces OpenZeppelin's Confidential Token wrapper (clearly labelled as a testnet preview until Stellar's UltraHonk verifier provides full zero-knowledge privacy guarantees), followed by BN254/Poseidon ZK under-limit proofs in Phase 3.
5. **Best-Effort On-Chain Rejection Logging:**
   - Because Soroban reverts events if `__check_auth` returns `Err`, out-of-policy attempts intercepted by `@kryptwarden/sdk` log a signed `PaymentRejected` event via `/relayer/rejection`. If a compromised agent bypasses the SDK and submits a raw `USDC.transfer` directly to Stellar RPC, `__check_auth` still **blocks the payment 100% on-chain**, though that reverted raw transaction will not emit a `PaymentRejected` contract event.
