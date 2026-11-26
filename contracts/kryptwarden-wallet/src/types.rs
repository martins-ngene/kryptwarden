use soroban_sdk::{contracttype, Address, BytesN, Symbol, Vec};

pub const SCHEMA_VERSION: u32 = 1;
pub const SECONDS_PER_DAY: u64 = 86_400;
pub const MAX_ALLOWED_SELLERS: u32 = 32;
pub const MAX_ACTIVE_HOLDS_PER_AGENT: u32 = 8;
pub const MIN_APPROVAL_TIMEOUT_SECS: u64 = 10;
pub const MAX_APPROVAL_TIMEOUT_SECS: u64 = 86_400;
pub const APPROVED_SETTLEMENT_GRACE_SECS: u64 = 300;

// Rent / TTL management (~5s per ledger -> 17,280 ledgers/day)
pub const INSTANCE_TTL_THRESHOLD: u32 = 60 * 17_280;
pub const INSTANCE_TTL_EXTEND: u32 = 120 * 17_280;
pub const PERSISTENT_TTL_THRESHOLD: u32 = 60 * 17_280;
pub const PERSISTENT_TTL_EXTEND: u32 = 120 * 17_280;
pub const REQUEST_ID_TTL_LEDGERS: u32 = 7 * 17_280;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    AgentKeys,
    Agent(BytesN<32>),
    Hold(u64),
    UsedRequestId(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletConfig {
    pub usdc_token: Address,
    pub next_hold_id: u64,
    pub schema_version: u32,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AgentStatus {
    Active = 0,
    Paused = 1,
    Revoked = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub daily_budget: i128,
    pub auto_approve_limit: i128,
    pub allowed_sellers: Vec<Address>,
    pub expires_at: u64,
    pub approval_timeout_secs: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendState {
    pub day_index: u64,
    pub spent_today: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentRecord {
    pub agent_key: BytesN<32>,
    pub status: AgentStatus,
    pub policy: Policy,
    pub policy_version: u32,
    pub spend: SpendState,
    pub active_hold_ids: Vec<u64>,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentSummary {
    pub agent_key: BytesN<32>,
    pub status: AgentStatus,
    pub is_expired: bool,
    pub policy: Policy,
    pub policy_version: u32,
    pub spent_today: i128,
    pub reserved_holds: i128,
    pub remaining_budget: i128,
    pub active_hold_count: u32,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum HoldStatus {
    Pending = 0,
    Approved = 1,
    Denied = 2,
    Consumed = 3,
    Expired = 4,
    Cancelled = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldRecord {
    pub id: u64,
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub status: HoldStatus,
    pub created_at: u64,
    pub expires_at: u64,
    pub request_id: BytesN<32>,
    pub policy_version: u32,
}

/// Custom account signature payload supplied inside `SorobanAddressCredentials.signature`
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KwSignature {
    pub agent_key: BytesN<32>,
    pub signature: BytesN<64>,
    pub request_id: BytesN<32>,
    pub hold_id: Option<u64>,
}

/// Domain-separated signed intent for relayer-submitted `request_hold` and `record_rejected_attempt`
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SignedAgentIntent {
    pub domain: Symbol,
    pub network_id: BytesN<32>,
    pub wallet: Address,
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub reason_code: u32,
    pub request_id: BytesN<32>,
    pub max_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HoldRequestInput {
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub request_id: BytesN<32>,
    pub max_ledger: u32,
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RejectionInput {
    pub agent_key: BytesN<32>,
    pub seller: Address,
    pub amount: i128,
    pub reason_code: u32,
    pub request_id: BytesN<32>,
    pub max_ledger: u32,
    pub signature: BytesN<64>,
}
