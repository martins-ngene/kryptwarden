#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contractmeta, contracttype, vec, Address,
    BytesN, ContractExecutable, Env, IntoVal, Val, Vec,
};
use stellar_access::ownable::{self as ownable, Ownable};
use stellar_contract_utils::upgradeable::{self as upgradeable, Upgradeable};

contractmeta!(
    key = "Description",
    val = "KryptWarden Factory — 1-signature deterministic smart wallet deployer"
);
contractmeta!(key = "binver", val = "0.1.0");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FactoryError {
    NotInitialized = 200,
    RenounceDisabled = 201,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FactoryKey {
    WalletWasmHash,
    UsdcToken,
    OwnerWallets(Address),
    AllWallets,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletDeployed {
    #[topic]
    pub owner: Address,
    #[topic]
    pub wallet: Address,
    pub usdc_token: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletWasmUpdated {
    pub new_wasm_hash: BytesN<32>,
}

const TTL_THRESHOLD: u32 = 60 * 17_280;
const TTL_EXTEND: u32 = 120 * 17_280;

#[contract]
pub struct KryptWardenFactory;

#[contractimpl]
impl KryptWardenFactory {
    pub fn __constructor(
        env: Env,
        admin: Address,
        wallet_wasm_hash: BytesN<32>,
        usdc_token: Address,
    ) {
        ownable::set_owner(&env, &admin);
        env.storage()
            .instance()
            .set(&FactoryKey::WalletWasmHash, &wallet_wasm_hash);
        env.storage()
            .instance()
            .set(&FactoryKey::UsdcToken, &usdc_token);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    /// Deploys a new KryptWardenWallet owned by `owner` in a single owner signature.
    pub fn deploy_wallet(
        env: Env,
        owner: Address,
        salt: BytesN<32>,
    ) -> Result<Address, FactoryError> {
        owner.require_auth();
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);

        let wasm_hash: BytesN<32> = env
            .storage()
            .instance()
            .get(&FactoryKey::WalletWasmHash)
            .ok_or(FactoryError::NotInitialized)?;
        let usdc_token: Address = env
            .storage()
            .instance()
            .get(&FactoryKey::UsdcToken)
            .ok_or(FactoryError::NotInitialized)?;

        // Derive a collision-resistant salt bound to `owner` so two different owners
        // passing the same `salt` never collide on deployer address space.
        let mut combined = soroban_sdk::Bytes::new(&env);
        combined.append(&soroban_sdk::xdr::ToXdr::to_xdr(&owner, &env));
        combined.append(&soroban_sdk::Bytes::from_slice(&env, &salt.to_array()));
        let derived_salt = env.crypto().sha256(&combined).to_bytes();

        let constructor_args: Vec<Val> = vec![
            &env,
            owner.clone().into_val(&env),
            usdc_token.clone().into_val(&env),
        ];

        let wallet = env
            .deployer()
            .with_address(env.current_contract_address(), derived_salt)
            .deploy_contract(ContractExecutable::Wasm(wasm_hash), constructor_args);

        let owner_key = FactoryKey::OwnerWallets(owner.clone());
        let mut owner_wallets: Vec<Address> = env
            .storage()
            .persistent()
            .get(&owner_key)
            .unwrap_or_else(|| Vec::new(&env));
        owner_wallets.push_back(wallet.clone());
        env.storage().persistent().set(&owner_key, &owner_wallets);
        env.storage()
            .persistent()
            .extend_ttl(&owner_key, TTL_THRESHOLD, TTL_EXTEND);

        let mut all: Vec<Address> = env
            .storage()
            .persistent()
            .get(&FactoryKey::AllWallets)
            .unwrap_or_else(|| Vec::new(&env));
        all.push_back(wallet.clone());
        env.storage()
            .persistent()
            .set(&FactoryKey::AllWallets, &all);
        env.storage()
            .persistent()
            .extend_ttl(&FactoryKey::AllWallets, TTL_THRESHOLD, TTL_EXTEND);

        WalletDeployed {
            owner,
            wallet: wallet.clone(),
            usdc_token,
        }
        .publish(&env);

        Ok(wallet)
    }

    pub fn set_wallet_wasm_hash(env: Env, new_wasm_hash: BytesN<32>) {
        ownable::enforce_owner_auth(&env);
        env.storage()
            .instance()
            .set(&FactoryKey::WalletWasmHash, &new_wasm_hash);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        WalletWasmUpdated { new_wasm_hash }.publish(&env);
    }

    pub fn get_wallets_by_owner(env: Env, owner: Address) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&FactoryKey::OwnerWallets(owner))
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn get_all_wallets(env: Env) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&FactoryKey::AllWallets)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn get_wallet_wasm_hash(env: Env) -> Result<BytesN<32>, FactoryError> {
        env.storage()
            .instance()
            .get(&FactoryKey::WalletWasmHash)
            .ok_or(FactoryError::NotInitialized)
    }

    pub fn get_usdc_token(env: Env) -> Result<Address, FactoryError> {
        env.storage()
            .instance()
            .get(&FactoryKey::UsdcToken)
            .ok_or(FactoryError::NotInitialized)
    }
}

#[contractimpl]
impl Ownable for KryptWardenFactory {
    fn get_owner(e: &Env) -> Option<Address> {
        ownable::get_owner(e)
    }

    fn transfer_ownership(e: &Env, new_owner: Address, live_until_ledger: u32) {
        ownable::transfer_ownership(e, &new_owner, live_until_ledger);
    }

    fn accept_ownership(e: &Env) {
        ownable::accept_ownership(e);
    }

    fn renounce_ownership(e: &Env) {
        soroban_sdk::panic_with_error!(e, FactoryError::RenounceDisabled);
    }
}

#[contractimpl]
impl Upgradeable for KryptWardenFactory {
    fn upgrade(e: &Env, new_wasm_hash: BytesN<32>, _operator: Address) {
        ownable::enforce_owner_auth(e);
        upgradeable::upgrade(e, &new_wasm_hash);
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    const WALLET_WASM: &[u8] =
        include_bytes!("../../target/wasm32v1-none/release/kryptwarden_wallet.wasm");

    #[test]
    fn test_factory_deploys_deterministic_wallet_in_one_sig() {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let user_owner = Address::generate(&env);
        let usdc = Address::generate(&env);

        let wasm_hash = env.deployer().upload_contract_wasm(WALLET_WASM);
        let factory_id = env.register(
            KryptWardenFactory,
            (admin.clone(), wasm_hash.clone(), usdc.clone()),
        );
        let factory = KryptWardenFactoryClient::new(&env, &factory_id);

        let salt = BytesN::from_array(&env, &[42u8; 32]);
        let wallet_addr = factory.deploy_wallet(&user_owner, &salt);

        let owner_wallets = factory.get_wallets_by_owner(&user_owner);
        assert_eq!(owner_wallets.len(), 1);
        assert_eq!(owner_wallets.get(0).unwrap(), wallet_addr);
        assert_eq!(factory.get_all_wallets().len(), 1);
    }
}
