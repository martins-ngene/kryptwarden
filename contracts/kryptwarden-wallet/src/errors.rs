use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum KwError {
    NotInitialized = 100,
    AlreadyInitialized = 101,
    InvalidAmount = 102,
    InvalidPolicy = 103,
    TooManyAllowedSellers = 104,
    AgentAlreadyExists = 105,
    AgentNotFound = 106,
    AgentNotActive = 107,
    AgentExpired = 108,
    WalletPaused = 109,
    UnsupportedAuthContext = 110,
    TokenNotAllowed = 111,
    SubInvocationsNotAllowed = 112,
    InvalidTransferArgs = 113,
    SellerNotAllowed = 114,
    BudgetExceeded = 115,
    HoldRequired = 116,
    HoldNotFound = 117,
    HoldNotApproved = 118,
    HoldAlreadyUsed = 119,
    HoldExpired = 120,
    HoldMismatch = 121,
    HoldNotPending = 122,
    TooManyActiveHolds = 123,
    RequestAlreadyUsed = 124,
    IntentExpired = 125,
    InsufficientUnreservedBalance = 126,
    ArithmeticOverflow = 127,
    RenounceDisabled = 128,
}
