# KryptWarden — Security Architecture, Threat Model & Mainnet Readiness Checklist

> **Current Deployment Posture:** **Stellar Testnet Only** (Phase 1 Buildathon). No Mainnet funds should be deposited until all Pre-Mainnet Gate items in Section 3 are completed alongside an external smart-contract audit.

---

## 1. Defense-in-Depth Security Architecture

![KryptWarden System Trust Boundary](./assets/system-architecture.png)

KryptWarden enforces five non-overlapping security layers so no single component compromise can drain user funds:

```mermaid
flowchart LR
    A["Layer 1: Key Isolation (Agent holds 0 XLM, local ed25519 key)"] --> B["Layer 2: Domain-Separated Signatures (Host Auth Preimage vs KW_HOLD1 / KW_REJ1)"]
    B --> C["Layer 3: Soroban __check_auth Single-Op USDC Isolation"]
    C --> D["Layer 4: OpenZeppelin v0.8.0 Ownable (2-Step) + Pausable + Upgradeable"]
    D --> E["Layer 5: On-Chain vs. Indexer State Reconciliation"]
```

### OpenZeppelin Stellar Contracts (`v0.8.0`) Modules Active in `KryptWardenWallet`
1. **`stellar_access::ownable::Ownable` (2-Step Ownership Transfer):**
   - Admin actions (`register_agent`, `update_policy`, `approve_hold`, `deny_hold`, `pause_agent`, `resume_agent`, `revoke_agent`, `pause`, `unpause`, `withdraw`, `upgrade`) call `ownable::enforce_owner_auth(&env)`, reading the owner strictly from `Instance` storage.
   - Ownership rotation uses `transfer_ownership(new_owner, live_until_ledger)` + `accept_ownership()`, eliminating single-typo permanent lockout.
   - `renounce_ownership()` is **explicitly overridden to trap (`KwError::RenounceDisabled`)** so an owner can never permanently orphan USDC held in the smart wallet.
2. **`stellar_contract_utils::pausable::Pausable` (Emergency Kill Switch):**
   - `pause()` freezes `__check_auth` and `request_hold` across **all** registered agents in a single owner signature while deliberately leaving `withdraw()` and `revoke_agent()` available for safe treasury recovery.
3. **`stellar_contract_utils::upgradeable::Upgradeable`:**
   - Gated behind `ownable::enforce_owner_auth(&env)` with `SCHEMA_VERSION = 1` stored in `WalletConfig` and immutable `#[repr(u32)]` `KwError` codes (`100..128`).
4. **`stellar_accounts::verifiers::ed25519`:**
   - Verifies both Soroban host `signature_payload` digests inside `__check_auth` and domain-separated `SignedAgentIntent` SHA-256 XDR digests inside `request_hold` / `record_rejected_attempt`.

---

## 2. Adversarial Threat Model & Concrete Mitigations

| Threat / Attack Vector | Worst-Case Impact Without KryptWarden | How KryptWarden Neutralizes It |
| :--- | :--- | :--- |
| **Compromised AI Agent Runtime** | Attacker steals raw private key and drains 100% of wallet to attacker address. | Agent key cannot call `withdraw` or `update_policy`; `__check_auth` restricts it to `USDC.transfer` to `allowed_sellers` within `daily_budget` and `auto_approve_limit`. |
| **Compromised KryptWarden Backend / Indexer** | Backend silently approves rogue transfers or hides thefts from dashboard. | Backend holds **zero keys** and has **zero contract privilege**. Reconciliation engine (`Test 23`) cross-checks indexed totals directly against Soroban RPC contract storage (`get_agent_summary`). |
| **Seller Bait-and-Switch After Hold Approval** | Seller returns \$3.00 on 1st 402 to win approval, then swaps to \$50.00 or another `payTo` on retry. | Dual lock: `@kryptwarden/sdk` re-fetches a fresh 402 after approval and aborts with `BAIT_AND_SWITCH_DETECTED` if `(payTo, amount, asset)` changed; on-chain `__check_auth` independently enforces `hold.seller == to && hold.amount == amount`. |
| **Agent Hold-Spam / Relayer XLM Drain** | Compromised agent spams `request_hold` to lock budget or burn relayer XLM fees. | On-chain: `MAX_ACTIVE_HOLDS_PER_AGENT = 8`, per-agent isolated budget reservation, 1-click `revoke_agent` cancels all holds. Off-chain: Relayer verifies Ed25519 locally + runs **free `simulateTransaction`** before spending 1 stroop + sliding-window per-agent rate limit + daily XLM circuit breaker. |
| **Cross-Network / Cross-Wallet Signature Replay** | Attacker replays a Testnet hold signature on Mainnet or on another wallet. | `SignedAgentIntent` hashes `(domain, env.ledger().network_id(), env.current_contract_address(), agent_key, seller, amount, request_id, max_ledger)` + `UsedRequestId` temporary storage lock. |
| **Sub-Invocation Auth Hijacking** | Malicious contract embeds nested sub-invocations inside an authorized call tree. | `__check_auth` rejects `auth_contexts.len() != 1`, blocking all `sub_invocations` and non-`USDC.transfer` operations. |
| **Failed SAC Transfer State Desync** | Recipient lacks USDC trustline (`op_no_trust`), causing transfer failure after spend counter increments. | Soroban host atomicity rolls back all `__check_auth` writes (`spent_today`, `HoldStatus::Consumed`, `UsedRequestId`) if `USDC.transfer` traps (verified in `test_20`). |

---

## 3. Pre-Mainnet Security & Operational Cutover Checklist

Before deploying `KryptWardenFactory` and `KryptWardenWallet` to `stellar:pubnet`:

### 3.1 Smart Contract & Cryptographic Verification
- [x] `overflow-checks = true` enabled in `[profile.release]` + `.checked_add()` / `.checked_sub()` across all `i128` spend, reservation, and withdrawal paths.
- [x] All `i128` amounts strictly validated `> 0` (preventing negative-amount reverse-transfer exploits).
- [x] Explicit ledger timestamps (`env.ledger().timestamp()`) used for agent expiry and hold timeouts — **never** relying on storage TTL as a security boundary.
- [x] Bounded storage vectors (`MAX_ALLOWED_SELLERS = 32`, `MAX_ACTIVE_HOLDS_PER_AGENT = 8`, `MAX_AGENTS_PER_WALLET = 64`) preventing Soroban footprint/CPU DoS.
- [x] Proactive `extend_ttl` on Instance and Persistent storage entries across all state-mutating paths.
- [x] Zero warnings on `cargo clippy --all-targets -- -D warnings` and 23/23 unit + integration tests green.
- [ ] Run CoinFabrik **Scout** (`cargo scout-audit`) and property-based `proptest` fuzzing campaign (1M+ iterations on rollover + parallel hold sequences).
- [ ] Complete independent **third-party Soroban smart contract security audit** (e.g., via Stellar Audit Bank partners).

### 3.2 Build Provenance & Governance (`SEP-55`)
- [ ] Stamp `source_repo` and `home_domain` into WASM `contractmetav0` and publish a **SEP-55 GitHub Actions build attestation** from a public release tag so any user can verify the on-chain WASM hash against audited source.
- [ ] Configure `KryptWardenFactory` Mainnet `admin` as a **2-of-3+ multisig with timelock** rather than a single EOA key.

### 3.3 Mainnet Infrastructure, RPC & OpenZeppelin Relayer
- [ ] Switch `STELLAR_NETWORK=stellar:pubnet` and `USDC_SAC_CONTRACT_ID=CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` (Circle Mainnet USDC SAC).
- [ ] Migrate standalone single-key facilitator signer to **OpenZeppelin Relayer** (`@openzeppelin/relayer-plugin-x402-facilitator` + `@openzeppelin/relayer-plugin-channels`) backed by AWS KMS / Cloud HSM and multi-channel `FeeBumpTransaction` pools.
- [ ] Size `inclusionFeeStroops` dynamically from Mainnet RPC `getFeeStats().sorobanInclusionFee` (`p90`) so surge pricing never stalls settlements.
- [ ] Configure multi-provider Mainnet Soroban RPC failover + automated alerting on Reconciliation mismatches (`matched === false`) and Relayer XLM balances.
