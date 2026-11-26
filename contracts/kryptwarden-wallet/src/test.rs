#![cfg(test)]
extern crate std;

use ed25519_dalek::{Signer as Ed25519Signer, SigningKey};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        Hash as XdrHash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs,
        Limits, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, ToXdr,
        WriteXdr,
    },
    Address, BytesN, Env, IntoVal, TryFromVal, Val,
};

use crate::{
    errors::KwError,
    types::{
        AgentStatus, HoldRequestInput, HoldStatus, KwSignature, Policy, RejectionInput,
        SignedAgentIntent, SECONDS_PER_DAY,
    },
    KryptWardenWallet, KryptWardenWalletClient,
};

// 7-decimal USDC helper (1.00 USDC = 10_000_000 stroops)
const fn usdc(units: i128, cents: i128) -> i128 {
    units * 10_000_000 + cents * 100_000
}

fn to_scval<T: IntoVal<Env, Val>>(env: &Env, value: T) -> ScVal {
    ScVal::try_from_val(env, &value.into_val(env)).unwrap()
}

struct TestFixture<'a> {
    env: Env,
    owner: Address,
    usdc_id: Address,
    usdc: TokenClient<'a>,
    wallet_id: Address,
    wallet: KryptWardenWalletClient<'a>,
    seller_search: Address,
    seller_llm: Address,
    seller_data: Address,
    seller_unlisted: Address,
    agent_sk: SigningKey,
    agent_pk: BytesN<32>,
    nonce_counter: i64,
}

impl<'a> TestFixture<'a> {
    fn setup() -> Self {
        let env = Env::default();
        env.ledger().set_timestamp(1_764_000_000);
        env.ledger().set_sequence_number(1_000);

        let owner = Address::generate(&env);
        let token_issuer = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(token_issuer.clone());
        let usdc_id = sac.address();
        let usdc_token = TokenClient::new(&env, &usdc_id);
        let usdc_admin = StellarAssetClient::new(&env, &usdc_id);

        let wallet_id = env.register(KryptWardenWallet, (owner.clone(), usdc_id.clone()));
        let wallet = KryptWardenWalletClient::new(&env, &wallet_id);

        // Fund wallet with 50.00 USDC
        env.mock_all_auths();
        usdc_admin.mint(&wallet_id, &usdc(50, 0));
        env.set_auths(&[]);

        let seller_search = Address::generate(&env);
        let seller_llm = Address::generate(&env);
        let seller_data = Address::generate(&env);
        let seller_unlisted = Address::generate(&env);

        let secret_bytes: [u8; 32] = [7u8; 32];
        let agent_sk = SigningKey::from_bytes(&secret_bytes);
        let agent_pk = BytesN::from_array(&env, &agent_sk.verifying_key().to_bytes());

        Self {
            env,
            owner,
            usdc_id,
            usdc: usdc_token,
            wallet_id,
            wallet,
            seller_search,
            seller_llm,
            seller_data,
            seller_unlisted,
            agent_sk,
            agent_pk,
            nonce_counter: 1,
        }
    }

    fn default_policy(&self) -> Policy {
        let now = self.env.ledger().timestamp();
        Policy {
            daily_budget: usdc(5, 0),
            auto_approve_limit: usdc(1, 0),
            allowed_sellers: vec![
                &self.env,
                self.seller_search.clone(),
                self.seller_llm.clone(),
                self.seller_data.clone(),
            ],
            expires_at: now + 30 * SECONDS_PER_DAY,
            approval_timeout_secs: 600, // 10 minutes
        }
    }

    fn register_default_agent(&self) {
        let policy = self.default_policy();
        self.auth_owner(
            "register_agent",
            (&self.agent_pk, &policy).into_val(&self.env),
        );
        self.wallet.register_agent(&self.agent_pk, &policy);
    }

    fn auth_owner(&self, fn_name: &str, args: soroban_sdk::Vec<Val>) {
        self.env.mock_auths(&[MockAuth {
            address: &self.owner,
            invoke: &MockAuthInvoke {
                contract: &self.wallet_id,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    }

    fn next_request_id(&mut self) -> BytesN<32> {
        let n = self.nonce_counter as u64;
        self.nonce_counter += 1;
        let mut arr = [0u8; 32];
        arr[0..8].copy_from_slice(&n.to_be_bytes());
        BytesN::from_array(&self.env, &arr)
    }

    /// Builds a REAL SorobanAuthorizationEntry signed by `signing_key` for `usdc.transfer(wallet, seller, amount)`
    /// and invokes `usdc.try_transfer` against the real Soroban `__check_auth` host engine!
    fn agent_pay_with_key(
        &mut self,
        signing_key: &SigningKey,
        claimed_agent_pk: &BytesN<32>,
        seller: &Address,
        amount: i128,
        request_id: BytesN<32>,
        hold_id: Option<u64>,
    ) -> Result<
        Result<(), soroban_sdk::ConversionError>,
        Result<soroban_sdk::Error, soroban_sdk::InvokeError>,
    > {
        let nonce = self.nonce_counter;
        self.nonce_counter += 1;
        let exp_ledger = self.env.ledger().sequence() + 100;

        let args_scval = std::vec![
            to_scval(&self.env, self.wallet_id.clone()),
            to_scval(&self.env, seller.clone()),
            to_scval(&self.env, amount),
        ];

        let root_invocation = SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: (&self.usdc_id).into(),
                function_name: "transfer".try_into().unwrap(),
                args: args_scval.try_into().unwrap(),
            }),
            sub_invocations: std::vec![].try_into().unwrap(),
        };

        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: XdrHash(self.env.ledger().get().network_id),
            nonce,
            signature_expiration_ledger: exp_ledger,
            invocation: root_invocation.clone(),
        });
        let preimage_xdr = preimage.to_xdr(Limits::none()).unwrap();
        let digest = self
            .env
            .crypto()
            .sha256(&soroban_sdk::Bytes::from_slice(&self.env, &preimage_xdr))
            .to_array();

        let ed_sig = signing_key.sign(&digest);
        let kw_sig = KwSignature {
            agent_key: claimed_agent_pk.clone(),
            signature: BytesN::from_array(&self.env, &ed_sig.to_bytes()),
            request_id,
            hold_id,
        };
        let sig_scval = to_scval(&self.env, kw_sig);

        let entry = SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: (&self.wallet_id).into(),
                nonce,
                signature_expiration_ledger: exp_ledger,
                signature: sig_scval,
            }),
            root_invocation,
        };

        self.env.set_auths(&[entry]);
        let res = self.usdc.try_transfer(&self.wallet_id, seller, &amount);
        self.env.set_auths(&[]);
        res
    }

    fn agent_pay(
        &mut self,
        seller: &Address,
        amount: i128,
        hold_id: Option<u64>,
    ) -> Result<
        Result<(), soroban_sdk::ConversionError>,
        Result<soroban_sdk::Error, soroban_sdk::InvokeError>,
    > {
        let req_id = self.next_request_id();
        let sk = self.agent_sk.clone();
        let pk = self.agent_pk.clone();
        self.agent_pay_with_key(&sk, &pk, seller, amount, req_id, hold_id)
    }

    fn sign_hold_intent(
        &self,
        seller: &Address,
        amount: i128,
        request_id: &BytesN<32>,
        max_ledger: u32,
    ) -> BytesN<64> {
        let intent = SignedAgentIntent {
            domain: symbol_short!("KW_HOLD1"),
            network_id: self.env.ledger().network_id(),
            wallet: self.wallet_id.clone(),
            agent_key: self.agent_pk.clone(),
            seller: seller.clone(),
            amount,
            reason_code: 0,
            request_id: request_id.clone(),
            max_ledger,
        };
        let xdr_bytes = intent.to_xdr(&self.env);
        let digest = self.env.crypto().sha256(&xdr_bytes).to_array();
        let sig = self.agent_sk.sign(&digest);
        BytesN::from_array(&self.env, &sig.to_bytes())
    }

    fn request_hold(&mut self, seller: &Address, amount: i128) -> Result<u64, KwError> {
        let req_id = self.next_request_id();
        let max_ledger = self.env.ledger().sequence() + 50;
        let sig = self.sign_hold_intent(seller, amount, &req_id, max_ledger);
        let input = HoldRequestInput {
            agent_key: self.agent_pk.clone(),
            seller: seller.clone(),
            amount,
            request_id: req_id,
            max_ledger,
            signature: sig,
        };
        match self.wallet.try_request_hold(&input) {
            Ok(Ok(id)) => Ok(id),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected invoke error: {:?}", other),
        }
    }
}

// =============================================================================
// Section 9 — Phase 1 Mandatory Contract Tests (Tests 1–21)
// =============================================================================

/// Test 1: Owner deploys KryptWarden wallet -> Wallet created, owner recorded
#[test]
fn test_01_owner_deploys_wallet() {
    let f = TestFixture::setup();
    assert_eq!(f.wallet.get_owner(), Some(f.owner.clone()));
    let cfg = f.wallet.get_config();
    assert_eq!(cfg.usdc_token, f.usdc_id);
    assert_eq!(cfg.next_hold_id, 1);
    assert_eq!(f.usdc.balance(&f.wallet_id), usdc(50, 0));
    assert!(!f.wallet.paused());
}

/// Test 2: Owner registers agent with policy -> Agent active, policy stored on-chain
#[test]
fn test_02_owner_registers_agent_with_policy() {
    let f = TestFixture::setup();
    f.register_default_agent();

    let agent = f.wallet.get_agent(&f.agent_pk);
    assert_eq!(agent.status, AgentStatus::Active);
    assert_eq!(agent.policy_version, 1);
    assert_eq!(agent.policy.daily_budget, usdc(5, 0));
    assert_eq!(agent.policy.auto_approve_limit, usdc(1, 0));
    assert_eq!(agent.spend.spent_today, 0);

    let keys = f.wallet.get_agent_keys();
    assert_eq!(keys.len(), 1);
    assert_eq!(keys.get(0).unwrap(), f.agent_pk);
}

/// Test 3: Non-owner tries to register agent or change policy -> Rejected
#[test]
fn test_03_non_owner_register_or_update_rejected() {
    let f = TestFixture::setup();
    let attacker = Address::generate(&f.env);
    let policy = f.default_policy();

    // Attacker signs instead of owner -> must fail
    f.env.mock_auths(&[MockAuth {
        address: &attacker,
        invoke: &MockAuthInvoke {
            contract: &f.wallet_id,
            fn_name: "register_agent",
            args: (&f.agent_pk, &policy).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);
    assert!(f.wallet.try_register_agent(&f.agent_pk, &policy).is_err());

    // Register properly as owner, then attacker attempts update_policy
    f.register_default_agent();
    let mut raised = policy.clone();
    raised.daily_budget = usdc(50, 0);

    f.env.mock_auths(&[MockAuth {
        address: &attacker,
        invoke: &MockAuthInvoke {
            contract: &f.wallet_id,
            fn_name: "update_policy",
            args: (&f.agent_pk, &raised).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);
    assert!(f.wallet.try_update_policy(&f.agent_pk, &raised).is_err());
    assert_eq!(
        f.wallet.get_agent(&f.agent_pk).policy.daily_budget,
        usdc(5, 0)
    );
}

/// Test 4: Agent pays allowed seller under auto-approve limit -> Settled, spend updated
/// Also verifies event-free `__check_auth` (only the single USDC SAC transfer event is emitted!).
#[test]
fn test_04_agent_pays_allowed_seller_under_limit() {
    let mut f = TestFixture::setup();
    f.register_default_agent();

    let res = f.agent_pay(&f.seller_search.clone(), usdc(0, 5), None);
    assert!(res.is_ok(), "auto-approved transfer failed: {:?}", res);

    // Crucial zero-fork facilitator invariant: ONLY 1 contract event (USDC SAC transfer) emitted!
    let events = f.env.events().all();
    assert_eq!(events.events().len(), 1);

    assert_eq!(f.usdc.balance(&f.seller_search), usdc(0, 5));
    assert_eq!(f.usdc.balance(&f.wallet_id), usdc(49, 95));

    let summary = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(summary.spent_today, usdc(0, 5));
    assert_eq!(summary.remaining_budget, usdc(4, 95));
}

/// Test 5: Unregistered key signs a payment -> Rejected
#[test]
fn test_05_unregistered_key_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();

    let rogue_sk = SigningKey::from_bytes(&[99u8; 32]);
    let rogue_pk = BytesN::from_array(&f.env, &rogue_sk.verifying_key().to_bytes());
    let req_id = f.next_request_id();
    let seller = f.seller_search.clone();

    let res = f.agent_pay_with_key(&rogue_sk, &rogue_pk, &seller, usdc(0, 5), req_id, None);
    assert!(res.is_err());
    assert_eq!(f.usdc.balance(&f.seller_search), 0);
}

/// Test 6: Agent pays seller not on allowlist -> Rejected
#[test]
fn test_06_unlisted_seller_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();

    let unlisted = f.seller_unlisted.clone();
    let res = f.agent_pay(&unlisted, usdc(0, 10), None);
    assert!(res.is_err());
    assert_eq!(f.usdc.balance(&unlisted), 0);
    assert_eq!(f.wallet.get_agent_summary(&f.agent_pk).spent_today, 0);
}

/// Test 7: Payment would exceed daily budget -> Rejected
#[test]
fn test_07_exceed_daily_budget_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_llm.clone();

    // Spend 5 * 0.90 = 4.50 USDC across 5 valid auto-approved payments
    for _ in 0..5 {
        assert!(f.agent_pay(&seller, usdc(0, 90), None).is_ok());
    }
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).spent_today,
        usdc(4, 50)
    );

    // 6th payment of 0.60 USDC would push total to 5.10 > 5.00 daily budget -> Rejected!
    assert!(f.agent_pay(&seller, usdc(0, 60), None).is_err());
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).spent_today,
        usdc(4, 50)
    );
}

/// Test 8: Payment above limit with no approved hold -> Rejected
#[test]
fn test_08_over_limit_without_hold_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    // 3.00 USDC > 1.00 USDC auto-approve limit (within 5.00 budget) -> Rejected without hold
    assert!(f.agent_pay(&seller, usdc(3, 0), None).is_err());
    assert_eq!(f.usdc.balance(&seller), 0);
}

/// Test 9: Agent requests hold -> Hold created, amount reserved
#[test]
fn test_09_agent_requests_hold_reserves_amount() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    let hold_id = f.request_hold(&seller, usdc(3, 0)).unwrap();
    assert_eq!(hold_id, 1);

    let hold = f.wallet.get_hold(&hold_id);
    assert_eq!(hold.status, HoldStatus::Pending);
    assert_eq!(hold.amount, usdc(3, 0));
    assert_eq!(hold.seller, seller);

    let summary = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(summary.spent_today, 0);
    assert_eq!(summary.reserved_holds, usdc(3, 0));
    assert_eq!(summary.remaining_budget, usdc(2, 0));
}

/// Test 10: Owner approves hold, agent pays matching amount -> Settled once, hold used
#[test]
fn test_10_owner_approves_hold_and_agent_settles() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    let hold_id = f.request_hold(&seller, usdc(3, 0)).unwrap();

    // Paying while still Pending must fail
    assert!(f.agent_pay(&seller, usdc(3, 0), Some(hold_id)).is_err());

    // Owner approves hold
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Approved);

    // Agent settles with approved hold_id
    assert!(f.agent_pay(&seller, usdc(3, 0), Some(hold_id)).is_ok());

    assert_eq!(f.usdc.balance(&seller), usdc(3, 0));
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Consumed);

    let summary = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(summary.spent_today, usdc(3, 0));
    assert_eq!(summary.reserved_holds, 0);
    assert_eq!(summary.remaining_budget, usdc(2, 0));
}

/// Test 11: Non-owner approves hold -> Rejected, hold unchanged
#[test]
fn test_11_non_owner_approve_hold_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();
    let hold_id = f.request_hold(&seller, usdc(3, 0)).unwrap();

    let attacker = Address::generate(&f.env);
    f.env.mock_auths(&[MockAuth {
        address: &attacker,
        invoke: &MockAuthInvoke {
            contract: &f.wallet_id,
            fn_name: "approve_hold",
            args: (hold_id,).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);
    assert!(f.wallet.try_approve_hold(&hold_id).is_err());
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Pending);
}

/// Test 12: Approved hold used twice -> Second payment rejected
#[test]
fn test_12_approved_hold_cannot_be_reused() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    let hold_id = f.request_hold(&seller, usdc(2, 0)).unwrap();
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);

    assert!(f.agent_pay(&seller, usdc(2, 0), Some(hold_id)).is_ok());
    // Second attempt with same hold_id must fail even though 2.00 + 2.00 <= 5.00 budget!
    assert!(f.agent_pay(&seller, usdc(2, 0), Some(hold_id)).is_err());
    assert_eq!(f.usdc.balance(&seller), usdc(2, 0));
}

/// Test 13: Payment differs from approved hold (amount or seller) -> Rejected
#[test]
fn test_13_hold_mismatch_amount_or_seller_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller_data = f.seller_data.clone();
    let seller_llm = f.seller_llm.clone();

    let hold_id = f.request_hold(&seller_data, usdc(3, 0)).unwrap();
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);

    // Different amount (2.50 != 3.00) -> Rejected
    assert!(f
        .agent_pay(&seller_data, usdc(2, 50), Some(hold_id))
        .is_err());
    // Different seller -> Rejected
    assert!(f.agent_pay(&seller_llm, usdc(3, 0), Some(hold_id)).is_err());

    // Hold remains Approved and untouched
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Approved);
}

/// Test 14: Hold passes its timeout -> Expired, reserved amount released
#[test]
fn test_14_hold_timeout_expires_and_releases_reservation() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    let hold_id = f.request_hold(&seller, usdc(4, 0)).unwrap();
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).reserved_holds,
        usdc(4, 0)
    );

    // Advance ledger past 10-minute (600s) timeout
    let now = f.env.ledger().timestamp();
    f.env.ledger().set_timestamp(now + 601);

    // Lazy release immediately reflected in summary without needing any transaction!
    let summary = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(summary.reserved_holds, 0);
    assert_eq!(summary.remaining_budget, usdc(5, 0));
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Expired);

    // Owner trying to approve after timeout fails closed
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    assert_eq!(
        f.wallet.try_approve_hold(&hold_id),
        Err(Ok(KwError::HoldExpired))
    );

    // Permissionless crank persists Expired & cleans active_hold_ids
    f.wallet.expire_hold(&hold_id);
    assert_eq!(f.wallet.get_agent(&f.agent_pk).active_hold_ids.len(), 0);
}

/// Test 15: Parallel holds and payments that together exceed budget -> Only those within budget succeed
#[test]
fn test_15_parallel_holds_and_payments_respect_budget_cap() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller_data = f.seller_data.clone();
    let seller_llm = f.seller_llm.clone();

    // Hold #1 reserves 3.00 USDC (2.00 remaining)
    let hold_1 = f.request_hold(&seller_data, usdc(3, 0)).unwrap();
    assert_eq!(hold_1, 1);

    // Auto-approve payment of 1.00 USDC succeeds (1.00 remaining)
    assert!(f.agent_pay(&seller_llm, usdc(1, 0), None).is_ok());

    // Parallel Hold #2 for 2.00 USDC would make 1.00 spent + 3.00 held + 2.00 = 6.00 > 5.00 -> Rejected!
    assert_eq!(
        f.request_hold(&seller_data, usdc(2, 0)),
        Err(KwError::BudgetExceeded)
    );

    // Parallel auto-approve payment of 1.00 USDC succeeds (1.00 + 3.00 + 1.00 == 5.00 exact cap)
    assert!(f.agent_pay(&seller_llm, usdc(1, 0), None).is_ok());

    // Any further 0.01 USDC payment fails while Hold #1 is still reserved!
    assert!(f.agent_pay(&seller_llm, usdc(0, 1), None).is_err());
}

/// Test 16: Payment after agent expiry -> Rejected
#[test]
fn test_16_payment_after_agent_expiry_rejected() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_search.clone();

    // Jump 31 days ahead (policy expires in 30 days)
    let now = f.env.ledger().timestamp();
    f.env.ledger().set_timestamp(now + 31 * SECONDS_PER_DAY);

    assert!(f.wallet.get_agent_summary(&f.agent_pk).is_expired);
    assert!(f.agent_pay(&seller, usdc(0, 5), None).is_err());
    assert_eq!(
        f.request_hold(&seller, usdc(2, 0)),
        Err(KwError::AgentExpired)
    );
}

/// Test 17: Agent paused, then pays -> Rejected (and works again if resumed)
#[test]
fn test_17_paused_agent_rejected_until_resumed() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_search.clone();

    f.auth_owner("pause_agent", (&f.agent_pk,).into_val(&f.env));
    f.wallet.pause_agent(&f.agent_pk);
    assert_eq!(f.wallet.get_agent(&f.agent_pk).status, AgentStatus::Paused);

    assert!(f.agent_pay(&seller, usdc(0, 5), None).is_err());
    assert_eq!(
        f.request_hold(&seller, usdc(2, 0)),
        Err(KwError::AgentNotActive)
    );

    // Resume agent -> payment succeeds again
    f.auth_owner("resume_agent", (&f.agent_pk,).into_val(&f.env));
    f.wallet.resume_agent(&f.agent_pk);
    assert!(f.agent_pay(&seller, usdc(0, 5), None).is_ok());
}

/// Test 18: Agent revoked with pending hold -> Hold cancelled, amount released
#[test]
fn test_18_revoke_agent_cancels_pending_holds_and_releases_amount() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    let hold_id = f.request_hold(&seller, usdc(4, 0)).unwrap();
    assert_eq!(f.wallet.get_unreserved_balance(), usdc(46, 0));

    f.auth_owner("revoke_agent", (&f.agent_pk,).into_val(&f.env));
    f.wallet.revoke_agent(&f.agent_pk);

    assert_eq!(f.wallet.get_agent(&f.agent_pk).status, AgentStatus::Revoked);
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Cancelled);
    assert_eq!(f.wallet.get_unreserved_balance(), usdc(50, 0));

    // Revoked agent cannot pay or be resumed
    assert!(f.agent_pay(&seller, usdc(0, 5), None).is_err());
    f.auth_owner("resume_agent", (&f.agent_pk,).into_val(&f.env));
    assert_eq!(
        f.wallet.try_resume_agent(&f.agent_pk),
        Err(Ok(KwError::AgentNotActive))
    );
}

/// Test 19: Day rolls over -> Spent resets, holds carried correctly
#[test]
fn test_19_day_rollover_resets_spent_and_carries_live_holds() {
    let mut f = TestFixture::setup();
    let mut policy = f.default_policy();
    policy.approval_timeout_secs = 7_200; // 2 hours across midnight boundary
    f.auth_owner("register_agent", (&f.agent_pk, &policy).into_val(&f.env));
    f.wallet.register_agent(&f.agent_pk, &policy);

    let seller_llm = f.seller_llm.clone();
    let seller_data = f.seller_data.clone();

    // Move timestamp to 23:50 UTC of current day
    let start_day = f.env.ledger().timestamp() / SECONDS_PER_DAY;
    let late_evening = (start_day + 1) * SECONDS_PER_DAY - 600;
    f.env.ledger().set_timestamp(late_evening);

    // Spend 1.00 USDC and create a 2-hour 3.00 USDC hold at 23:50 UTC
    assert!(f.agent_pay(&seller_llm, usdc(1, 0), None).is_ok());
    let hold_id = f.request_hold(&seller_data, usdc(3, 0)).unwrap();

    let s_before = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(s_before.spent_today, usdc(1, 0));
    assert_eq!(s_before.reserved_holds, usdc(3, 0));
    assert_eq!(s_before.remaining_budget, usdc(1, 0));

    // Roll over +20 minutes into 00:10 UTC next day (hold still has 1h40m left!)
    f.env.ledger().set_timestamp(late_evening + 1_200);

    let s_after = f.wallet.get_agent_summary(&f.agent_pk);
    assert_eq!(s_after.spent_today, 0);
    assert_eq!(s_after.reserved_holds, usdc(3, 0));
    assert_eq!(s_after.remaining_budget, usdc(2, 0));

    // Approve and settle carried-over hold on new day
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);
    assert!(f.agent_pay(&seller_data, usdc(3, 0), Some(hold_id)).is_ok());
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).spent_today,
        usdc(3, 0)
    );
}

/// Test 20: Failed token transfer -> State unchanged (atomic rollback of __check_auth mutations)
#[test]
fn test_20_failed_token_transfer_rolls_back_state_atomically() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();

    // Owner withdraws 49.50 USDC, leaving only 0.50 USDC in the smart wallet
    let owner = f.owner.clone();
    f.auth_owner("withdraw", (&owner, &usdc(49, 50)).into_val(&f.env));
    f.wallet.withdraw(&owner, &usdc(49, 50));
    assert_eq!(f.usdc.balance(&f.wallet_id), usdc(0, 50));

    // Create & approve a 3.00 USDC hold (within 5.00 policy budget, but > 0.50 wallet token balance!)
    let hold_id = f.request_hold(&seller, usdc(3, 0)).unwrap();
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);

    // Agent attempts 3.00 USDC transfer -> __check_auth succeeds, then USDC SAC traps on insufficient balance!
    let res = f.agent_pay(&seller, usdc(3, 0), Some(hold_id));
    assert!(res.is_err());

    // Verify Soroban rolled back ALL `__check_auth` writes: spent_today == 0 and Hold is STILL Approved!
    assert_eq!(f.wallet.get_agent_summary(&f.agent_pk).spent_today, 0);
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Approved);
}

/// Test 21: Owner withdraws unreserved funds -> Correct amount moved, holds untouched
#[test]
fn test_21_owner_withdraws_unreserved_funds_preserving_holds() {
    let mut f = TestFixture::setup();
    f.register_default_agent();
    let seller = f.seller_data.clone();
    let owner = f.owner.clone();

    // Reserve 4.00 USDC in a pending hold -> 46.00 USDC unreserved out of 50.00 USDC
    let hold_id = f.request_hold(&seller, usdc(4, 0)).unwrap();
    assert_eq!(f.wallet.get_unreserved_balance(), usdc(46, 0));

    // Trying to withdraw 47.00 USDC fails because 4.00 USDC is reserved!
    f.auth_owner("withdraw", (&owner, &usdc(47, 0)).into_val(&f.env));
    assert_eq!(
        f.wallet.try_withdraw(&owner, &usdc(47, 0)),
        Err(Ok(KwError::InsufficientUnreservedBalance))
    );

    // Withdrawing exact 46.00 USDC succeeds; 4.00 USDC remains in wallet backing Hold #1
    f.auth_owner("withdraw", (&owner, &usdc(46, 0)).into_val(&f.env));
    f.wallet.withdraw(&owner, &usdc(46, 0));

    assert_eq!(f.usdc.balance(&owner), usdc(46, 0));
    assert_eq!(f.usdc.balance(&f.wallet_id), usdc(4, 0));
    assert_eq!(f.wallet.get_hold(&hold_id).status, HoldStatus::Pending);

    // Approve & settle Hold #1 using the preserved 4.00 USDC!
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);
    assert!(f.agent_pay(&seller, usdc(4, 0), Some(hold_id)).is_ok());
    assert_eq!(f.usdc.balance(&seller), usdc(4, 0));
    assert_eq!(f.usdc.balance(&f.wallet_id), 0);
}

// =============================================================================
// Additional Security & OpenZeppelin Hardening Tests
// =============================================================================

/// Verifies Section 3 complete 6-step Example Day on-chain + OpenZeppelin Pausable Kill Switch & Replay Locks
#[test]
fn test_22_section_3_example_day_plus_kill_switch_and_replay_protection() {
    let mut f = TestFixture::setup();
    f.register_default_agent();

    let s_search = f.seller_search.clone();
    let s_llm = f.seller_llm.clone();
    let s_data = f.seller_data.clone();
    let s_scrape = f.seller_unlisted.clone();

    // 1. Web search: 0.05 USDC -> Auto-approved (Spent: 0.05)
    assert!(f.agent_pay(&s_search, usdc(0, 5), None).is_ok());
    // 2. LLM summary: 0.20 USDC -> Auto-approved (Spent: 0.25)
    assert!(f.agent_pay(&s_llm, usdc(0, 20), None).is_ok());
    // 3. Market dataset: 3.00 USDC -> Held -> Owner approved -> Settled (Spent: 3.25)
    let hold_id = f.request_hold(&s_data, usdc(3, 0)).unwrap();
    f.auth_owner("approve_hold", (hold_id,).into_val(&f.env));
    f.wallet.approve_hold(&hold_id);
    assert!(f.agent_pay(&s_data, usdc(3, 0), Some(hold_id)).is_ok());
    // 4. Page scrape (scrape.xyz): 0.10 USDC -> Rejected: seller not allowed (Spent: 3.25)
    assert!(f.agent_pay(&s_scrape, usdc(0, 10), None).is_err());
    // 5. LLM summary: 0.20 USDC -> Auto-approved (Spent: 3.45)
    assert!(f.agent_pay(&s_llm, usdc(0, 20), None).is_ok());
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).spent_today,
        usdc(3, 45)
    );
    // 6. Second dataset: 2.00 USDC -> Rejected: would exceed daily budget (3.45 + 2.00 = 5.45 > 5.00)
    assert_eq!(
        f.request_hold(&s_data, usdc(2, 0)),
        Err(KwError::BudgetExceeded)
    );
    assert!(f.agent_pay(&s_data, usdc(2, 0), None).is_err());
    assert_eq!(
        f.wallet.get_agent_summary(&f.agent_pk).spent_today,
        usdc(3, 45)
    );

    // Verify replay protection on `request_hold`: exact same signed intent cannot execute twice
    let replay_req_id = f.next_request_id();
    let max_ledger = f.env.ledger().sequence() + 50;
    let sig = f.sign_hold_intent(&s_data, usdc(1, 50), &replay_req_id, max_ledger);
    let hold_input = HoldRequestInput {
        agent_key: f.agent_pk.clone(),
        seller: s_data.clone(),
        amount: usdc(1, 50),
        request_id: replay_req_id,
        max_ledger,
        signature: sig,
    };
    assert!(f.wallet.try_request_hold(&hold_input).is_ok());
    assert_eq!(
        f.wallet.try_request_hold(&hold_input),
        Err(Ok(KwError::RequestAlreadyUsed))
    );

    // Verify `record_rejected_attempt` signed audit trail ("Event only")
    let rej_req_id = f.next_request_id();
    let rej_intent = SignedAgentIntent {
        domain: symbol_short!("KW_REJ1"),
        network_id: f.env.ledger().network_id(),
        wallet: f.wallet_id.clone(),
        agent_key: f.agent_pk.clone(),
        seller: s_scrape.clone(),
        amount: usdc(0, 10),
        reason_code: KwError::SellerNotAllowed as u32,
        request_id: rej_req_id.clone(),
        max_ledger,
    };
    let rej_digest = f.env.crypto().sha256(&rej_intent.to_xdr(&f.env)).to_array();
    let rej_sig = BytesN::from_array(&f.env, &f.agent_sk.sign(&rej_digest).to_bytes());
    let rej_input = RejectionInput {
        agent_key: f.agent_pk.clone(),
        seller: s_scrape,
        amount: usdc(0, 10),
        reason_code: KwError::SellerNotAllowed as u32,
        request_id: rej_req_id,
        max_ledger,
        signature: rej_sig,
    };
    assert!(f.wallet.try_record_rejected_attempt(&rej_input).is_ok());
    assert_eq!(
        f.wallet.try_record_rejected_attempt(&rej_input),
        Err(Ok(KwError::RequestAlreadyUsed))
    );

    // Verify OpenZeppelin Global Kill Switch (`pause` / `unpause`) & disabled `renounce_ownership`
    let owner = f.owner.clone();
    f.auth_owner("pause", (&owner,).into_val(&f.env));
    f.wallet.pause(&owner);
    assert!(f.wallet.paused());
    assert!(f.agent_pay(&s_search, usdc(0, 5), None).is_err());

    f.auth_owner("unpause", (&owner,).into_val(&f.env));
    f.wallet.unpause(&owner);
    assert!(!f.wallet.paused());
    assert!(f.agent_pay(&s_search, usdc(0, 5), None).is_ok());

    // Renouncing ownership must always fail so USDC funds can never be orphaned
    assert!(f.wallet.try_renounce_ownership().is_err());
}
