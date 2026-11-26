use soroban_sdk::{contractevent, Address, BytesN};

use crate::types::AgentStatus;

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletInitialized {
    #[topic]
    pub owner: Address,
    pub usdc_token: Address,
    pub schema_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentRegistered {
    #[topic]
    pub agent_key: BytesN<32>,
    pub daily_budget: i128,
    pub auto_approve_limit: i128,
    pub expires_at: u64,
    pub policy_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyUpdated {
    #[topic]
    pub agent_key: BytesN<32>,
    pub daily_budget: i128,
    pub auto_approve_limit: i128,
    pub expires_at: u64,
    pub policy_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentStatusChanged {
    #[topic]
    pub agent_key: BytesN<32>,
    pub status: AgentStatus,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCreated {
    #[topic]
    pub hold_id: u64,
    #[topic]
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub expires_at: u64,
    pub request_id: BytesN<32>,
    pub policy_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldApproved {
    #[topic]
    pub hold_id: u64,
    #[topic]
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub expires_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldDenied {
    #[topic]
    pub hold_id: u64,
    #[topic]
    pub agent_key: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldExpiredEvent {
    #[topic]
    pub hold_id: u64,
    #[topic]
    pub agent_key: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldCancelled {
    #[topic]
    pub hold_id: u64,
    #[topic]
    pub agent_key: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentRejected {
    #[topic]
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub reason_code: u32,
    pub request_id: BytesN<32>,
    pub policy_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundsWithdrawn {
    #[topic]
    pub to: Address,
    pub amount: i128,
}
