//! Shares: an example fund's shares, a regulated asset on Stellar's test network.
//!
//! Only wallets that the fund manager approved can hold shares. The manager
//! (the owner) approves and removes wallets, issues new shares to an approved
//! wallet up to a fixed upper limit, and can pause every movement. A holder
//! sends their own shares only to another approved wallet. No test XLM moves
//! here: the contract shows control, not payment.
//!
//! It is put together from OpenZeppelin's parts: the fungible token with its
//! allow list and its cap (`stellar-tokens`), the pause switch
//! (`stellar-contract-utils`) and one owner (`stellar-access`).
//!
//! Left out on purpose: no allowance, no burn, no take-back of shares, no
//! change of owner and no upgrade. A removed wallet keeps its shares, but it
//! cannot send or receive until the manager approves it again.
#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, panic_with_error, Address, Env, MuxedAddress, String};
use stellar_access::ownable::{self, OwnableError};
use stellar_contract_utils::pausable;
use stellar_macros::{only_owner, when_not_paused};
use stellar_tokens::fungible::{allowlist::AllowList, capped, Base};

#[cfg(test)]
mod test;

/// One day of ledgers, at five seconds each (OpenZeppelin's count).
const DAY_IN_LEDGERS: u32 = 17_280;
/// How long the contract's own record stays alive after a change: 30 days.
const KEEP_ALIVE_FOR: u32 = 30 * DAY_IN_LEDGERS;
/// A change tops that lifetime up once 29 days or fewer are left.
const KEEP_ALIVE_BELOW: u32 = KEEP_ALIVE_FOR - DAY_IN_LEDGERS;
/// Shares are whole numbers: no decimals.
const SHARE_DECIMALS: u32 = 0;
/// The longest share name, in bytes.
const NAME_MOST_BYTES: u32 = 64;
/// The longest short symbol, in bytes.
const SYMBOL_MOST_BYTES: u32 = 12;

/// Every refusal of this contract's own, numbered from 900 so that none reads
/// as the test money's (1 to 15) or OpenZeppelin's (100 and up).
///
/// OpenZeppelin's parts answer the rest with their own numbers: 100 for a send
/// above the sender's shares, 113 for a sender who is not an approved wallet,
/// 106 for an issue past the upper limit (104 when the sum is too large to
/// count), 1000 for a movement during a pause or a second pause, and 1001 for
/// a resume when nothing is paused.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// An issue or a send of zero shares or fewer.
    AmountNotPositive = 900,
    /// The share's name given at publish is empty or longer than 64 bytes.
    ShareNameLength = 901,
    /// The short symbol given at publish is empty or longer than 12 bytes.
    ShareSymbolLength = 902,
    /// The upper limit given at publish is 0 or less.
    LimitNotPositive = 903,
    /// The receiver of a send or an issue is not an approved wallet: never approved, or removed.
    ReceiverNotApproved = 904,
}

// This contract stores no record of its own. OpenZeppelin keeps the owner
// (`Owner`), the names (`Meta`), the shares issued (`TotalSupply`), the upper
// limit (`Cap`), the pause (`Paused`), each wallet's shares (`Balance`) and
// each approval (`Allowed`). A record added here must carry the app's own word
// and never share one of those names (`docs/stellar/contracts.md` lists them).

#[contract]
pub struct Shares;

#[contractimpl]
impl Shares {
    /// Runs once, when the contract is published: checks and stores the manager, the share's name, its short symbol and the upper limit.
    pub fn __constructor(e: &Env, owner: Address, share_name: String, share_symbol: String, share_limit: i128) {
        if share_name.len() == 0 || share_name.len() > NAME_MOST_BYTES {
            panic_with_error!(e, Error::ShareNameLength);
        }
        if share_symbol.len() == 0 || share_symbol.len() > SYMBOL_MOST_BYTES {
            panic_with_error!(e, Error::ShareSymbolLength);
        }
        if share_limit <= 0 {
            panic_with_error!(e, Error::LimitNotPositive);
        }
        ownable::set_owner(e, &owner);
        Base::set_metadata(e, SHARE_DECIMALS, share_name, share_symbol);
        capped::set_cap(e, share_limit);
        keep_alive(e);
    }

    /// Owner only: approves `wallet`, so that it can receive and send shares.
    #[only_owner]
    pub fn approve_wallet(e: &Env, wallet: Address) {
        AllowList::allow_user(e, &wallet);
        keep_alive(e);
    }

    /// Owner only: removes `wallet` from the approved wallets; it keeps its shares but cannot send or receive.
    #[only_owner]
    pub fn remove_wallet(e: &Env, wallet: Address) {
        AllowList::disallow_user(e, &wallet);
        keep_alive(e);
    }

    /// Owner only, never during a pause: issues `amount` new shares to the approved wallet `to`, never past the upper limit.
    #[only_owner]
    #[when_not_paused]
    pub fn issue(e: &Env, to: Address, amount: i128) {
        refuse_zero_or_fewer(e, amount);
        refuse_receiver_not_approved(e, &to);
        capped::check_cap(e, amount, Base::total_supply(e));
        Base::mint(e, &to, amount);
        keep_alive(e);
    }

    /// The sender only, signing this call, never during a pause: sends `amount` of their own shares to the approved wallet `to`.
    #[when_not_paused]
    pub fn transfer(e: &Env, from: Address, to: MuxedAddress, amount: i128) {
        refuse_zero_or_fewer(e, amount);
        // The receiver is checked first and gets this contract's own number. OpenZeppelin's allow list then checks
        // both wallets with one number of its own (113), which can only mean the sender here.
        refuse_receiver_not_approved(e, &to.address());
        AllowList::transfer(e, &from, &to, amount);
        keep_alive(e);
    }

    /// Owner only: pauses every movement of shares, so nothing is issued or sent until the owner resumes.
    #[only_owner]
    pub fn pause(e: &Env) {
        pausable::pause(e);
        keep_alive(e);
    }

    /// Owner only: resumes the movement of shares after a pause.
    #[only_owner]
    pub fn unpause(e: &Env) {
        pausable::unpause(e);
        keep_alive(e);
    }

    /// Anyone: the fund manager's wallet, the only one that approves, removes, issues, pauses and resumes.
    pub fn owner(e: &Env) -> Address {
        ownable::get_owner(e).unwrap_or_else(|| panic_with_error!(e, OwnableError::OwnerNotSet))
    }

    /// Anyone: whether `wallet` is an approved wallet.
    pub fn is_approved(e: &Env, wallet: Address) -> bool {
        AllowList::allowed(e, &wallet)
    }

    /// Anyone: whether the movement of shares is paused.
    pub fn paused(e: &Env) -> bool {
        pausable::paused(e)
    }

    /// Anyone: the upper limit of shares, fixed when the contract was published.
    pub fn share_limit(e: &Env) -> i128 {
        capped::query_cap(e)
    }

    /// Anyone: how many shares `id` holds.
    pub fn balance(e: &Env, id: Address) -> i128 {
        Base::balance(e, &id)
    }

    /// Anyone: how many shares have been issued in all.
    pub fn total_supply(e: &Env) -> i128 {
        Base::total_supply(e)
    }

    /// Anyone: the shares' decimals, always 0: shares are whole numbers.
    pub fn decimals(e: &Env) -> u32 {
        Base::decimals(e)
    }

    /// Anyone: the share's name.
    pub fn name(e: &Env) -> String {
        Base::name(e)
    }

    /// Anyone: the share's short symbol.
    pub fn symbol(e: &Env) -> String {
        Base::symbol(e)
    }
}

/// Refuses an issue or a send of zero shares or fewer.
fn refuse_zero_or_fewer(e: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(e, Error::AmountNotPositive);
    }
}

/// Refuses an issue or a send to a wallet that is not approved.
fn refuse_receiver_not_approved(e: &Env, to: &Address) {
    if !AllowList::allowed(e, to) {
        panic_with_error!(e, Error::ReceiverNotApproved);
    }
}

/// Tops up the contract's own record (the owner, the names, the limit, the total and the pause) to 30 days.
fn keep_alive(e: &Env) {
    e.storage().instance().extend_ttl(KEEP_ALIVE_BELOW, KEEP_ALIVE_FOR);
}
