#![no_std]

pub mod errors;
pub mod events;
pub mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl, contractmeta,
    crypto::Hash,
    symbol_short,
    token::TokenClient,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Symbol, TryFromVal, Vec,
};
use stellar_access::ownable::{self as ownable, Ownable};
use stellar_accounts::verifiers::ed25519;
use stellar_contract_utils::{
    pausable::{self as pausable, Pausable},
    upgradeable::{self as upgradeable, Upgradeable},
};

use crate::{
    errors::KwError,
    events::{
        AgentRegistered, AgentStatusChanged, FundsWithdrawn, HoldApproved, HoldCancelled,
        HoldCreated, HoldDenied, HoldExpiredEvent, PaymentRejected, PolicyUpdated,
        WalletInitialized,
    },
    types::{
        AgentRecord, AgentStatus, AgentSummary, DataKey, HoldRecord, HoldRequestInput, HoldStatus,
        KwSignature, Policy, RejectionInput, SignedAgentIntent, SpendState, WalletConfig,
        APPROVED_SETTLEMENT_GRACE_SECS, INSTANCE_TTL_EXTEND, INSTANCE_TTL_THRESHOLD,
        MAX_ACTIVE_HOLDS_PER_AGENT, MAX_ALLOWED_SELLERS, MAX_APPROVAL_TIMEOUT_SECS,
        MIN_APPROVAL_TIMEOUT_SECS, PERSISTENT_TTL_EXTEND, PERSISTENT_TTL_THRESHOLD,
        REQUEST_ID_TTL_LEDGERS, SCHEMA_VERSION, SECONDS_PER_DAY,
    },
};

const MAX_AGENTS_PER_WALLET: u32 = 64;

contractmeta!(
    key = "Description",
    val = "KryptWarden — Policy-enforced Soroban custom-account smart wallet for AI agents"
);
contractmeta!(key = "binver", val = "0.1.0");

#[contract]
pub struct KryptWardenWallet;

#[contractimpl]
impl KryptWardenWallet {
    /// Initializes the KryptWarden smart wallet atomically on deployment.
    pub fn __constructor(env: Env, owner: Address, usdc_token: Address) {
        ownable::set_owner(&env, &owner);
        let cfg = WalletConfig {
            usdc_token: usdc_token.clone(),
            next_hold_id: 1,
            schema_version: SCHEMA_VERSION,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        let empty_agents: Vec<BytesN<32>> = Vec::new(&env);
        env.storage()
            .persistent()
            .set(&DataKey::AgentKeys, &empty_agents);
        extend_instance_ttl(&env);
        env.storage().persistent().extend_ttl(
            &DataKey::AgentKeys,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND,
        );

        WalletInitialized {
            owner,
            usdc_token,
            schema_version: SCHEMA_VERSION,
        }
        .publish(&env);
    }

    /// Owner registers a new AI agent capability key with an on-chain spending policy.
    pub fn register_agent(
        env: Env,
        agent_key: BytesN<32>,
        policy: Policy,
    ) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let now = env.ledger().timestamp();
        validate_policy(&policy, now)?;

        let storage_key = DataKey::Agent(agent_key.clone());
        if env.storage().persistent().has(&storage_key) {
            return Err(KwError::AgentAlreadyExists);
        }

        let mut agent_keys: Vec<BytesN<32>> = env
            .storage()
            .persistent()
            .get(&DataKey::AgentKeys)
            .unwrap_or_else(|| Vec::new(&env));
        if agent_keys.len() >= MAX_AGENTS_PER_WALLET {
            return Err(KwError::InvalidPolicy);
        }
        agent_keys.push_back(agent_key.clone());
        env.storage()
            .persistent()
            .set(&DataKey::AgentKeys, &agent_keys);
        env.storage().persistent().extend_ttl(
            &DataKey::AgentKeys,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND,
        );

        let record = AgentRecord {
            agent_key: agent_key.clone(),
            status: AgentStatus::Active,
            policy: policy.clone(),
            policy_version: 1,
            spend: SpendState {
                day_index: now / SECONDS_PER_DAY,
                spent_today: 0,
            },
            active_hold_ids: Vec::new(&env),
            created_at: now,
        };
        save_agent(&env, &record);

        AgentRegistered {
            agent_key,
            daily_budget: policy.daily_budget,
            auto_approve_limit: policy.auto_approve_limit,
            expires_at: policy.expires_at,
            policy_version: 1,
        }
        .publish(&env);

        Ok(())
    }

    /// Owner updates an existing agent's policy and increments its `policy_version`.
    pub fn update_policy(
        env: Env,
        agent_key: BytesN<32>,
        policy: Policy,
    ) -> Result<u32, KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let now = env.ledger().timestamp();
        validate_policy(&policy, now)?;

        let mut agent = load_agent(&env, &agent_key)?;
        if agent.status == AgentStatus::Revoked {
            return Err(KwError::AgentNotActive);
        }

        let next_version = agent
            .policy_version
            .checked_add(1)
            .ok_or(KwError::ArithmeticOverflow)?;
        agent.policy = policy.clone();
        agent.policy_version = next_version;
        save_agent(&env, &agent);

        PolicyUpdated {
            agent_key,
            daily_budget: policy.daily_budget,
            auto_approve_limit: policy.auto_approve_limit,
            expires_at: policy.expires_at,
            policy_version: next_version,
        }
        .publish(&env);

        Ok(next_version)
    }

    /// Owner temporarily pauses a single agent.
    pub fn pause_agent(env: Env, agent_key: BytesN<32>) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let mut agent = load_agent(&env, &agent_key)?;
        if agent.status == AgentStatus::Revoked {
            return Err(KwError::AgentNotActive);
        }
        agent.status = AgentStatus::Paused;
        save_agent(&env, &agent);

        AgentStatusChanged {
            agent_key,
            status: AgentStatus::Paused,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner resumes a previously paused agent.
    pub fn resume_agent(env: Env, agent_key: BytesN<32>) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let mut agent = load_agent(&env, &agent_key)?;
        if agent.status == AgentStatus::Revoked {
            return Err(KwError::AgentNotActive);
        }
        agent.status = AgentStatus::Active;
        save_agent(&env, &agent);

        AgentStatusChanged {
            agent_key,
            status: AgentStatus::Active,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner permanently revokes an agent and immediately cancels & releases all its pending/unused holds.
    pub fn revoke_agent(env: Env, agent_key: BytesN<32>) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let mut agent = load_agent(&env, &agent_key)?;
        let now = env.ledger().timestamp();

        for hold_id in agent.active_hold_ids.iter() {
            if let Ok(mut hold) = load_hold(&env, hold_id) {
                if hold.status == HoldStatus::Pending || hold.status == HoldStatus::Approved {
                    if now >= hold.expires_at {
                        hold.status = HoldStatus::Expired;
                        save_hold(&env, &hold);
                        HoldExpiredEvent {
                            hold_id,
                            agent_key: agent_key.clone(),
                            amount: hold.amount,
                        }
                        .publish(&env);
                    } else {
                        hold.status = HoldStatus::Cancelled;
                        save_hold(&env, &hold);
                        HoldCancelled {
                            hold_id,
                            agent_key: agent_key.clone(),
                            amount: hold.amount,
                        }
                        .publish(&env);
                    }
                }
            }
        }

        agent.active_hold_ids = Vec::new(&env);
        agent.status = AgentStatus::Revoked;
        save_agent(&env, &agent);

        AgentStatusChanged {
            agent_key,
            status: AgentStatus::Revoked,
        }
        .publish(&env);
        Ok(())
    }

    /// Relayer-sponsored entrypoint: creates a budget-reserving hold for an over-limit payment,
    /// verified against the agent's domain-separated Ed25519 signature.
    pub fn request_hold(env: Env, input: HoldRequestInput) -> Result<u64, KwError> {
        if pausable::paused(&env) {
            return Err(KwError::WalletPaused);
        }
        extend_instance_ttl(&env);

        if input.amount <= 0 {
            return Err(KwError::InvalidAmount);
        }
        if env.ledger().sequence() > input.max_ledger {
            return Err(KwError::IntentExpired);
        }

        let intent = SignedAgentIntent {
            domain: symbol_short!("KW_HOLD1"),
            network_id: env.ledger().network_id(),
            wallet: env.current_contract_address(),
            agent_key: input.agent_key.clone(),
            seller: input.seller.clone(),
            amount: input.amount,
            reason_code: 0,
            request_id: input.request_id.clone(),
            max_ledger: input.max_ledger,
        };
        verify_agent_intent_signature(&env, &intent, &input.signature);
        consume_request_id(&env, &input.request_id)?;

        let mut cfg = load_config(&env)?;
        let mut agent = load_agent(&env, &input.agent_key)?;
        let now = env.ledger().timestamp();

        if agent.status != AgentStatus::Active {
            return Err(KwError::AgentNotActive);
        }
        if now >= agent.policy.expires_at {
            return Err(KwError::AgentExpired);
        }
        if !agent.policy.allowed_sellers.contains(&input.seller) {
            return Err(KwError::SellerNotAllowed);
        }

        sync_agent_day_and_holds(&env, &mut agent, now, true)?;

        if agent.active_hold_ids.len() >= MAX_ACTIVE_HOLDS_PER_AGENT {
            return Err(KwError::TooManyActiveHolds);
        }

        let active_reserved = sum_active_holds(&env, &agent.active_hold_ids)?;
        let projected = agent
            .spend
            .spent_today
            .checked_add(active_reserved)
            .ok_or(KwError::ArithmeticOverflow)?
            .checked_add(input.amount)
            .ok_or(KwError::ArithmeticOverflow)?;
        if projected > agent.policy.daily_budget {
            return Err(KwError::BudgetExceeded);
        }

        let hold_id = cfg.next_hold_id;
        cfg.next_hold_id = cfg
            .next_hold_id
            .checked_add(1)
            .ok_or(KwError::ArithmeticOverflow)?;
        env.storage().instance().set(&DataKey::Config, &cfg);

        let expires_at = now
            .checked_add(agent.policy.approval_timeout_secs)
            .ok_or(KwError::ArithmeticOverflow)?;

        let hold = HoldRecord {
            id: hold_id,
            agent_key: input.agent_key.clone(),
            seller: input.seller.clone(),
            amount: input.amount,
            status: HoldStatus::Pending,
            created_at: now,
            expires_at,
            request_id: input.request_id.clone(),
            policy_version: agent.policy_version,
        };
        save_hold(&env, &hold);

        agent.active_hold_ids.push_back(hold_id);
        save_agent(&env, &agent);

        HoldCreated {
            hold_id,
            agent_key: input.agent_key,
            seller: input.seller,
            amount: input.amount,
            expires_at,
            request_id: input.request_id,
            policy_version: agent.policy_version,
        }
        .publish(&env);

        Ok(hold_id)
    }

    /// Owner approves a pending hold, allowing exactly one matching transfer before settlement timeout.
    pub fn approve_hold(env: Env, hold_id: u64) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let mut hold = load_hold(&env, hold_id)?;
        let now = env.ledger().timestamp();

        if hold.status != HoldStatus::Pending {
            return Err(KwError::HoldNotPending);
        }
        if now >= hold.expires_at {
            return Err(KwError::HoldExpired);
        }

        let agent = load_agent(&env, &hold.agent_key)?;
        if agent.status != AgentStatus::Active {
            return Err(KwError::AgentNotActive);
        }
        if now >= agent.policy.expires_at {
            return Err(KwError::AgentExpired);
        }

        let min_settle_expiry = now
            .checked_add(APPROVED_SETTLEMENT_GRACE_SECS)
            .ok_or(KwError::ArithmeticOverflow)?;
        if hold.expires_at < min_settle_expiry {
            hold.expires_at = min_settle_expiry;
        }
        hold.status = HoldStatus::Approved;
        save_hold(&env, &hold);

        HoldApproved {
            hold_id,
            agent_key: hold.agent_key,
            seller: hold.seller,
            amount: hold.amount,
            expires_at: hold.expires_at,
        }
        .publish(&env);

        Ok(())
    }

    /// Owner explicitly denies a pending or approved-unused hold and releases its reserved budget immediately.
    pub fn deny_hold(env: Env, hold_id: u64) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        let mut hold = load_hold(&env, hold_id)?;
        if hold.status != HoldStatus::Pending && hold.status != HoldStatus::Approved {
            return Err(KwError::HoldNotPending);
        }

        hold.status = HoldStatus::Denied;
        save_hold(&env, &hold);

        let mut agent = load_agent(&env, &hold.agent_key)?;
        remove_hold_id(&env, &mut agent.active_hold_ids, hold_id);
        save_agent(&env, &agent);

        HoldDenied {
            hold_id,
            agent_key: hold.agent_key,
            amount: hold.amount,
        }
        .publish(&env);

        Ok(())
    }

    /// Permissionless crank to explicitly mark an expired hold and emit `HoldExpiredEvent`.
    /// Note: Expired holds are also lazily excluded on-chain during payments, rollover, and withdrawals.
    pub fn expire_hold(env: Env, hold_id: u64) -> Result<(), KwError> {
        extend_instance_ttl(&env);
        let mut hold = load_hold(&env, hold_id)?;
        let now = env.ledger().timestamp();

        if (hold.status != HoldStatus::Pending && hold.status != HoldStatus::Approved)
            || now < hold.expires_at
        {
            return Err(KwError::HoldNotPending);
        }

        hold.status = HoldStatus::Expired;
        save_hold(&env, &hold);

        if let Ok(mut agent) = load_agent(&env, &hold.agent_key) {
            remove_hold_id(&env, &mut agent.active_hold_ids, hold_id);
            save_agent(&env, &agent);
        }

        HoldExpiredEvent {
            hold_id,
            agent_key: hold.agent_key,
            amount: hold.amount,
        }
        .publish(&env);

        Ok(())
    }

    /// Relayer-sponsored audit entrypoint: records a rejected payment attempt ("Event only" in Spend Ledger)
    /// verified by the agent's domain-separated Ed25519 signature, moving zero USDC.
    pub fn record_rejected_attempt(env: Env, input: RejectionInput) -> Result<(), KwError> {
        extend_instance_ttl(&env);
        if input.amount <= 0 {
            return Err(KwError::InvalidAmount);
        }
        if env.ledger().sequence() > input.max_ledger {
            return Err(KwError::IntentExpired);
        }

        let intent = SignedAgentIntent {
            domain: symbol_short!("KW_REJ1"),
            network_id: env.ledger().network_id(),
            wallet: env.current_contract_address(),
            agent_key: input.agent_key.clone(),
            seller: input.seller.clone(),
            amount: input.amount,
            reason_code: input.reason_code,
            request_id: input.request_id.clone(),
            max_ledger: input.max_ledger,
        };
        verify_agent_intent_signature(&env, &intent, &input.signature);
        consume_request_id(&env, &input.request_id)?;

        let agent = load_agent(&env, &input.agent_key)?;

        PaymentRejected {
            agent_key: input.agent_key,
            seller: input.seller,
            amount: input.amount,
            reason_code: input.reason_code,
            request_id: input.request_id,
            policy_version: agent.policy_version,
        }
        .publish(&env);

        Ok(())
    }

    /// Owner withdraws unreserved USDC back to a destination address, keeping live holds backed 1:1.
    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<(), KwError> {
        ownable::enforce_owner_auth(&env);
        extend_instance_ttl(&env);

        if amount <= 0 {
            return Err(KwError::InvalidAmount);
        }

        let cfg = load_config(&env)?;
        let now = env.ledger().timestamp();
        let total_reserved = prune_and_sum_all_wallet_holds(&env, now)?;

        let token = TokenClient::new(&env, &cfg.usdc_token);
        let wallet_addr = env.current_contract_address();
        let balance = token.balance(&wallet_addr);
        let unreserved = balance.checked_sub(total_reserved).unwrap_or(0);

        if amount > unreserved {
            return Err(KwError::InsufficientUnreservedBalance);
        }

        token.transfer(&wallet_addr, &to, &amount);

        FundsWithdrawn { to, amount }.publish(&env);
        Ok(())
    }

    // =========================================================================
    // Read-Only Inspection & Reconciliation Queries
    // =========================================================================

    pub fn get_config(env: Env) -> Result<WalletConfig, KwError> {
        load_config(&env)
    }

    pub fn get_agent(env: Env, agent_key: BytesN<32>) -> Result<AgentRecord, KwError> {
        load_agent(&env, &agent_key)
    }

    /// Computes live, rollover-adjusted spend, unexpired hold reservations, and remaining budget.
    pub fn get_agent_summary(env: Env, agent_key: BytesN<32>) -> Result<AgentSummary, KwError> {
        let agent = load_agent(&env, &agent_key)?;
        let now = env.ledger().timestamp();
        let current_day = now / SECONDS_PER_DAY;

        let spent_today = if agent.spend.day_index < current_day {
            0
        } else {
            agent.spend.spent_today
        };

        let mut reserved_holds: i128 = 0;
        let mut active_hold_count: u32 = 0;
        for hold_id in agent.active_hold_ids.iter() {
            if let Ok(hold) = load_hold(&env, hold_id) {
                if (hold.status == HoldStatus::Pending || hold.status == HoldStatus::Approved)
                    && now < hold.expires_at
                {
                    reserved_holds = reserved_holds
                        .checked_add(hold.amount)
                        .ok_or(KwError::ArithmeticOverflow)?;
                    active_hold_count += 1;
                }
            }
        }

        let used_plus_held = spent_today
            .checked_add(reserved_holds)
            .ok_or(KwError::ArithmeticOverflow)?;
        let remaining_budget = if used_plus_held >= agent.policy.daily_budget {
            0
        } else {
            agent.policy.daily_budget - used_plus_held
        };

        Ok(AgentSummary {
            agent_key: agent.agent_key,
            status: agent.status,
            is_expired: now >= agent.policy.expires_at,
            policy: agent.policy,
            policy_version: agent.policy_version,
            spent_today,
            reserved_holds,
            remaining_budget,
            active_hold_count,
        })
    }

    pub fn get_agent_keys(env: Env) -> Vec<BytesN<32>> {
        env.storage()
            .persistent()
            .get(&DataKey::AgentKeys)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn get_hold(env: Env, hold_id: u64) -> Result<HoldRecord, KwError> {
        let mut hold = load_hold(&env, hold_id)?;
        let now = env.ledger().timestamp();
        if (hold.status == HoldStatus::Pending || hold.status == HoldStatus::Approved)
            && now >= hold.expires_at
        {
            hold.status = HoldStatus::Expired;
        }
        Ok(hold)
    }

    pub fn get_unreserved_balance(env: Env) -> Result<i128, KwError> {
        let cfg = load_config(&env)?;
        let now = env.ledger().timestamp();
        let agent_keys = Self::get_agent_keys(env.clone());
        let mut total_reserved: i128 = 0;
        for key in agent_keys.iter() {
            if let Ok(agent) = load_agent(&env, &key) {
                for hold_id in agent.active_hold_ids.iter() {
                    if let Ok(hold) = load_hold(&env, hold_id) {
                        if (hold.status == HoldStatus::Pending
                            || hold.status == HoldStatus::Approved)
                            && now < hold.expires_at
                        {
                            total_reserved = total_reserved
                                .checked_add(hold.amount)
                                .ok_or(KwError::ArithmeticOverflow)?;
                        }
                    }
                }
            }
        }
        let balance = TokenClient::new(&env, &cfg.usdc_token).balance(&env.current_contract_address());
        Ok(balance.checked_sub(total_reserved).unwrap_or(0))
    }
}

// =============================================================================
// Soroban Custom Account Policy Engine (`__check_auth`)
// Deliberately emits ZERO custom events so unmodified @x402/stellar facilitators
// see only the single official SEP-41 USDC `transfer` event on simulation/settle.
// =============================================================================

#[contractimpl]
impl CustomAccountInterface for KryptWardenWallet {
    type Signature = KwSignature;
    type Error = KwError;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        sig: KwSignature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), KwError> {
        // 1. Global emergency circuit breaker (OpenZeppelin Pausable)
        if pausable::paused(&env) {
            return Err(KwError::WalletPaused);
        }
        extend_instance_ttl(&env);

        // 2. Single-use request_id replay lock
        consume_request_id(&env, &sig.request_id)?;

        // 3. Load agent & verify cryptographic Ed25519 signature over host payload
        let cfg = load_config(&env)?;
        let mut agent = load_agent(&env, &sig.agent_key)?;

        let payload_bytes = Bytes::from_slice(&env, &signature_payload.to_array());
        ed25519::verify(&env, &payload_bytes, &sig.agent_key, &sig.signature);

        // 4. Enforce single-operation SEP-41 USDC `transfer` context (zero sub-invocations)
        if auth_contexts.len() != 1 {
            return Err(KwError::SubInvocationsNotAllowed);
        }
        let ctx = auth_contexts
            .get(0)
            .ok_or(KwError::UnsupportedAuthContext)?;
        let c_ctx = match ctx {
            Context::Contract(c) => c,
            _ => return Err(KwError::UnsupportedAuthContext),
        };

        if c_ctx.contract != cfg.usdc_token {
            return Err(KwError::TokenNotAllowed);
        }
        if c_ctx.fn_name != Symbol::new(&env, "transfer") {
            return Err(KwError::UnsupportedAuthContext);
        }
        if c_ctx.args.len() != 3 {
            return Err(KwError::InvalidTransferArgs);
        }

        let from_val = c_ctx.args.get(0).ok_or(KwError::InvalidTransferArgs)?;
        let to_val = c_ctx.args.get(1).ok_or(KwError::InvalidTransferArgs)?;
        let amt_val = c_ctx.args.get(2).ok_or(KwError::InvalidTransferArgs)?;

        let from = Address::try_from_val(&env, &from_val).map_err(|_| KwError::InvalidTransferArgs)?;
        let to = Address::try_from_val(&env, &to_val).map_err(|_| KwError::InvalidTransferArgs)?;
        let amount = i128::try_from_val(&env, &amt_val).map_err(|_| KwError::InvalidTransferArgs)?;

        if from != env.current_contract_address() {
            return Err(KwError::InvalidTransferArgs);
        }
        if amount <= 0 {
            return Err(KwError::InvalidAmount);
        }

        // 5. Payment Decision Order (Section 4, Deliverable 2)
        // Gate 1: Reject if agent is not active or is past expiry
        if agent.status != AgentStatus::Active {
            return Err(KwError::AgentNotActive);
        }
        let now = env.ledger().timestamp();
        if now >= agent.policy.expires_at {
            return Err(KwError::AgentExpired);
        }

        // Gate 2: Reject if seller is not on the allowlist
        if !agent.policy.allowed_sellers.contains(&to) {
            return Err(KwError::SellerNotAllowed);
        }

        // Gate 3: Roll over UTC day if needed & prune expired holds silently
        sync_agent_day_and_holds(&env, &mut agent, now, false)?;

        // Gate 4: Auto-approve fast path vs. single-use approved hold consumption
        match sig.hold_id {
            None => {
                let active_reserved = sum_active_holds(&env, &agent.active_hold_ids)?;
                let projected = agent
                    .spend
                    .spent_today
                    .checked_add(active_reserved)
                    .ok_or(KwError::ArithmeticOverflow)?
                    .checked_add(amount)
                    .ok_or(KwError::ArithmeticOverflow)?;
                if projected > agent.policy.daily_budget {
                    return Err(KwError::BudgetExceeded);
                }
                if amount > agent.policy.auto_approve_limit {
                    return Err(KwError::HoldRequired);
                }

                agent.spend.spent_today = agent
                    .spend
                    .spent_today
                    .checked_add(amount)
                    .ok_or(KwError::ArithmeticOverflow)?;
                save_agent(&env, &agent);
                Ok(())
            }
            Some(hold_id) => {
                let mut hold = load_hold(&env, hold_id)?;
                if hold.agent_key != sig.agent_key {
                    return Err(KwError::HoldMismatch);
                }
                match hold.status {
                    HoldStatus::Consumed => return Err(KwError::HoldAlreadyUsed),
                    HoldStatus::Expired => return Err(KwError::HoldExpired),
                    HoldStatus::Pending | HoldStatus::Denied | HoldStatus::Cancelled => {
                        return Err(KwError::HoldNotApproved);
                    }
                    HoldStatus::Approved => {}
                }
                if now >= hold.expires_at {
                    return Err(KwError::HoldExpired);
                }
                if hold.seller != to || hold.amount != amount {
                    return Err(KwError::HoldMismatch);
                }

                // `hold.amount` is currently in `active_reserved`; verify total stays <= daily_budget
                // even if owner reduced `daily_budget` after hold creation.
                let active_reserved = sum_active_holds(&env, &agent.active_hold_ids)?;
                let other_reserved = active_reserved
                    .checked_sub(hold.amount)
                    .ok_or(KwError::ArithmeticOverflow)?;
                let projected = agent
                    .spend
                    .spent_today
                    .checked_add(other_reserved)
                    .ok_or(KwError::ArithmeticOverflow)?
                    .checked_add(amount)
                    .ok_or(KwError::ArithmeticOverflow)?;
                if projected > agent.policy.daily_budget {
                    return Err(KwError::BudgetExceeded);
                }

                hold.status = HoldStatus::Consumed;
                save_hold(&env, &hold);

                remove_hold_id(&env, &mut agent.active_hold_ids, hold_id);
                agent.spend.spent_today = agent
                    .spend
                    .spent_today
                    .checked_add(amount)
                    .ok_or(KwError::ArithmeticOverflow)?;
                save_agent(&env, &agent);
                Ok(())
            }
        }
    }
}

// =============================================================================
// OpenZeppelin Audited Traits: Ownable (2-Step), Pausable, Upgradeable
// =============================================================================

#[contractimpl]
impl Ownable for KryptWardenWallet {
    fn get_owner(e: &Env) -> Option<Address> {
        ownable::get_owner(e)
    }

    fn transfer_ownership(e: &Env, new_owner: Address, live_until_ledger: u32) {
        ownable::transfer_ownership(e, &new_owner, live_until_ledger);
    }

    fn accept_ownership(e: &Env) {
        ownable::accept_ownership(e);
    }

    /// Deliberately disabled on value-holding smart wallets so owners cannot brick USDC funds.
    fn renounce_ownership(e: &Env) {
        soroban_sdk::panic_with_error!(e, KwError::RenounceDisabled);
    }
}

#[contractimpl]
impl Pausable for KryptWardenWallet {
    fn paused(e: &Env) -> bool {
        pausable::paused(e)
    }

    fn pause(e: &Env, _caller: Address) {
        ownable::enforce_owner_auth(e);
        pausable::pause(e);
    }

    fn unpause(e: &Env, _caller: Address) {
        ownable::enforce_owner_auth(e);
        pausable::unpause(e);
    }
}

#[contractimpl]
impl Upgradeable for KryptWardenWallet {
    fn upgrade(e: &Env, new_wasm_hash: BytesN<32>, _operator: Address) {
        ownable::enforce_owner_auth(e);
        upgradeable::upgrade(e, &new_wasm_hash);
    }
}

// =============================================================================
// Internal Helpers
// =============================================================================

fn extend_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

fn load_config(env: &Env) -> Result<WalletConfig, KwError> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(KwError::NotInitialized)
}

fn load_agent(env: &Env, agent_key: &BytesN<32>) -> Result<AgentRecord, KwError> {
    let key = DataKey::Agent(agent_key.clone());
    let agent: AgentRecord = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(KwError::AgentNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
    Ok(agent)
}

fn save_agent(env: &Env, agent: &AgentRecord) {
    let key = DataKey::Agent(agent.agent_key.clone());
    env.storage().persistent().set(&key, agent);
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
}

fn load_hold(env: &Env, hold_id: u64) -> Result<HoldRecord, KwError> {
    let key = DataKey::Hold(hold_id);
    let hold: HoldRecord = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(KwError::HoldNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
    Ok(hold)
}

fn save_hold(env: &Env, hold: &HoldRecord) {
    let key = DataKey::Hold(hold.id);
    env.storage().persistent().set(&key, hold);
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
}

fn consume_request_id(env: &Env, request_id: &BytesN<32>) -> Result<(), KwError> {
    let key = DataKey::UsedRequestId(request_id.clone());
    if env.storage().temporary().has(&key) {
        return Err(KwError::RequestAlreadyUsed);
    }
    env.storage().temporary().set(&key, &true);
    env.storage()
        .temporary()
        .extend_ttl(&key, REQUEST_ID_TTL_LEDGERS, REQUEST_ID_TTL_LEDGERS);
    Ok(())
}

fn validate_policy(policy: &Policy, now: u64) -> Result<(), KwError> {
    if policy.daily_budget <= 0 {
        return Err(KwError::InvalidPolicy);
    }
    if policy.auto_approve_limit < 0 || policy.auto_approve_limit > policy.daily_budget {
        return Err(KwError::InvalidPolicy);
    }
    if policy.allowed_sellers.is_empty() {
        return Err(KwError::InvalidPolicy);
    }
    if policy.allowed_sellers.len() > MAX_ALLOWED_SELLERS {
        return Err(KwError::TooManyAllowedSellers);
    }
    if policy.expires_at <= now {
        return Err(KwError::InvalidPolicy);
    }
    if policy.approval_timeout_secs < MIN_APPROVAL_TIMEOUT_SECS
        || policy.approval_timeout_secs > MAX_APPROVAL_TIMEOUT_SECS
    {
        return Err(KwError::InvalidPolicy);
    }
    Ok(())
}

fn verify_agent_intent_signature(
    env: &Env,
    intent: &SignedAgentIntent,
    signature: &BytesN<64>,
) {
    let intent_xdr = intent.to_xdr(env);
    let digest_n = env.crypto().sha256(&intent_xdr).to_bytes();
    let digest_bytes = Bytes::from_slice(env, &digest_n.to_array());
    ed25519::verify(env, &digest_bytes, &intent.agent_key, signature);
}

fn sync_agent_day_and_holds(
    env: &Env,
    agent: &mut AgentRecord,
    now: u64,
    emit_events: bool,
) -> Result<(), KwError> {
    let current_day = now / SECONDS_PER_DAY;
    if agent.spend.day_index < current_day {
        agent.spend.day_index = current_day;
        agent.spend.spent_today = 0;
    }

    let mut retained: Vec<u64> = Vec::new(env);
    for hold_id in agent.active_hold_ids.iter() {
        if let Ok(mut hold) = load_hold(env, hold_id) {
            if hold.status == HoldStatus::Pending || hold.status == HoldStatus::Approved {
                if now >= hold.expires_at {
                    hold.status = HoldStatus::Expired;
                    save_hold(env, &hold);
                    if emit_events {
                        HoldExpiredEvent {
                            hold_id,
                            agent_key: agent.agent_key.clone(),
                            amount: hold.amount,
                        }
                        .publish(env);
                    }
                } else {
                    retained.push_back(hold_id);
                }
            }
        }
    }
    agent.active_hold_ids = retained;
    Ok(())
}

fn sum_active_holds(env: &Env, hold_ids: &Vec<u64>) -> Result<i128, KwError> {
    let mut total: i128 = 0;
    for hold_id in hold_ids.iter() {
        let hold = load_hold(env, hold_id)?;
        if hold.status == HoldStatus::Pending || hold.status == HoldStatus::Approved {
            total = total
                .checked_add(hold.amount)
                .ok_or(KwError::ArithmeticOverflow)?;
        }
    }
    Ok(total)
}

fn remove_hold_id(env: &Env, ids: &mut Vec<u64>, target: u64) {
    let mut updated: Vec<u64> = Vec::new(env);
    for id in ids.iter() {
        if id != target {
            updated.push_back(id);
        }
    }
    *ids = updated;
}

fn prune_and_sum_all_wallet_holds(env: &Env, now: u64) -> Result<i128, KwError> {
    let agent_keys: Vec<BytesN<32>> = env
        .storage()
        .persistent()
        .get(&DataKey::AgentKeys)
        .unwrap_or_else(|| Vec::new(env));

    let mut total_reserved: i128 = 0;
    for key in agent_keys.iter() {
        if let Ok(mut agent) = load_agent(env, &key) {
            sync_agent_day_and_holds(env, &mut agent, now, true)?;
            let agent_reserved = sum_active_holds(env, &agent.active_hold_ids)?;
            total_reserved = total_reserved
                .checked_add(agent_reserved)
                .ok_or(KwError::ArithmeticOverflow)?;
            save_agent(env, &agent);
        }
    }
    Ok(total_reserved)
}
