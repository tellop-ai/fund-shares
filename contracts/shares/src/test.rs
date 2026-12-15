//! The shares contract's promises, one test for each: the publish and its
//! values, the approved wallets, an issue up to the upper limit, a holder's
//! send, the pause, and every refusal, each limit exactly on it and one on
//! each side. No test reaches the network or reads a file.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, AuthorizedFunction, AuthorizedInvocation, ContractEvents, EnvTestConfig, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke, MuxedAddress as _,
    },
    vec, Env, Event as _, IntoVal, Symbol, Val, Vec,
};
use stellar_contract_utils::pausable::{Paused, Unpaused};
use stellar_tokens::fungible::{
    allowlist::{storage::AllowListStorageKey, UserAllowed, UserDisallowed},
    FungibleStorageKey, Mint, Transfer,
};

// The numbers are written out here, not taken from the contract, so a change to one of them fails a test.

/// This contract's own refusals.
const AMOUNT_NOT_POSITIVE: u32 = 900;
const RECEIVER_NOT_APPROVED: u32 = 904;
/// OpenZeppelin's refusals that these tests meet.
const NOT_ENOUGH_SHARES: u32 = 100;
const SENDER_NOT_APPROVED: u32 = 113;
const SUM_TOO_LARGE: u32 = 104;
const PAST_THE_LIMIT: u32 = 106;
const PAUSED: u32 = 1000;
const NOT_PAUSED: u32 = 1001;

const ONE_DAY: u32 = 17_280;
const THIRTY_DAYS: u32 = 30 * ONE_DAY;

/// A test environment that writes no snapshot files.
fn new_env() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

/// The refusal number `code`, as a call answers it.
fn refusal(code: u32) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(code)
}

fn text(e: &Env, value: &str) -> String {
    String::from_str(e, value)
}

/// A person's wallet address, the kind a page sends: its text starts with G and is 56 characters long.
/// `Address::generate` makes a contract's address instead, so most tests here use that kind.
fn wallet_address(e: &Env) -> Address {
    let wallet = MuxedAddress::generate(e).address();
    let mut as_text = [0u8; 56];
    wallet.to_string().copy_into_slice(&mut as_text);
    assert_eq!(as_text[0], b'G');
    wallet
}

/// Publishes the contract with its four values, as Tellop's publish does: no signature is mocked.
fn publish(e: &Env, owner: &Address, name: &str, symbol: &str, limit: i128) -> Address {
    e.register(Shares, SharesArgs::__constructor(owner, &text(e, name), &text(e, symbol), &limit))
}

/// One published fund. No signature is mocked unless a test asks for it.
struct Fund {
    e: Env,
    owner: Address,
    id: Address,
    shares: SharesClient<'static>,
}

impl Fund {
    /// A fund of at most `limit` shares.
    fn with_limit(limit: i128) -> Self {
        let e = new_env();
        let owner = Address::generate(&e);
        Self::managed_by(e, owner, limit)
    }

    /// A fund of at most `limit` shares that `owner` manages.
    fn managed_by(e: Env, owner: Address, limit: i128) -> Self {
        // Registered first: a constructor that asked for a signature fails here, as at publish.
        let id = publish(&e, &owner, "Example Fund Share", "EFS", limit);
        let shares = SharesClient::new(&e, &id);
        Fund { e, owner, id, shares }
    }

    /// A fund of at most 1,000 shares.
    fn new() -> Self {
        Self::with_limit(1_000)
    }

    /// Runs `call` with exactly one signature mocked: `signer`'s, for the contract's call `fn_name(args)`.
    fn signed_by<T>(&self, signer: &Address, fn_name: &str, args: Vec<Val>, call: impl FnOnce(&SharesClient) -> T) -> T {
        let invoke = MockAuthInvoke {
            contract: &self.id,
            fn_name,
            args,
            sub_invokes: &[],
        };
        let signatures = [MockAuth {
            address: signer,
            invoke: &invoke,
        }];
        call(&self.shares.mock_auths(&signatures))
    }

    /// `approve_wallet(wallet)` signed by `signer` alone: whether it went through.
    fn approve_as(&self, signer: &Address, wallet: &Address) -> bool {
        self.signed_by(signer, "approve_wallet", (wallet,).into_val(&self.e), |shares| {
            shares.try_approve_wallet(wallet).is_ok()
        })
    }

    /// `remove_wallet(wallet)` signed by `signer` alone: whether it went through.
    fn remove_as(&self, signer: &Address, wallet: &Address) -> bool {
        self.signed_by(signer, "remove_wallet", (wallet,).into_val(&self.e), |shares| {
            shares.try_remove_wallet(wallet).is_ok()
        })
    }

    /// `issue(to, amount)` signed by `signer` alone: whether it went through.
    fn issue_as(&self, signer: &Address, to: &Address, amount: i128) -> bool {
        self.signed_by(signer, "issue", (to, amount).into_val(&self.e), |shares| {
            shares.try_issue(to, &amount).is_ok()
        })
    }

    /// `transfer(from, to, amount)` signed by `signer` alone: whether it went through.
    fn send_as(&self, signer: &Address, from: &Address, to: &Address, amount: i128) -> bool {
        self.signed_by(signer, "transfer", (from, to, amount).into_val(&self.e), |shares| {
            shares.try_transfer(from, to, &amount).is_ok()
        })
    }

    /// `pause()` signed by `signer` alone: whether it went through.
    fn pause_as(&self, signer: &Address) -> bool {
        self.signed_by(signer, "pause", Vec::new(&self.e), |shares| shares.try_pause().is_ok())
    }

    /// `unpause()` signed by `signer` alone: whether it went through.
    fn unpause_as(&self, signer: &Address) -> bool {
        self.signed_by(signer, "unpause", Vec::new(&self.e), |shares| shares.try_unpause().is_ok())
    }

    /// A new wallet that the owner approved.
    fn approved_wallet(&self) -> Address {
        let wallet = Address::generate(&self.e);
        assert!(self.approve_as(&self.owner, &wallet));
        wallet
    }

    /// A new approved wallet to which the owner issued `amount` shares.
    fn holder_with(&self, amount: i128) -> Address {
        let holder = self.approved_wallet();
        assert!(self.issue_as(&self.owner, &holder, amount));
        holder
    }

    fn held_by(&self, wallet: &Address) -> i128 {
        self.shares.balance(wallet)
    }

    /// The events this contract emitted in the last call (a read is a call too).
    fn last_events(&self) -> ContractEvents {
        self.e.events().all().filter_by_contract(&self.id)
    }

    /// The one signature the last call used: who signed, for which call of this contract, with which inputs.
    fn last_signature(&self) -> std::vec::Vec<(Address, AuthorizedInvocation)> {
        self.e.auths()
    }

    /// What `last_signature` answers when `signer` alone signed `fn_name(args)`.
    fn one_signature(&self, signer: &Address, fn_name: &str, args: Vec<Val>) -> std::vec::Vec<(Address, AuthorizedInvocation)> {
        std::vec![(
            signer.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((self.id.clone(), Symbol::new(&self.e, fn_name), args)),
                sub_invocations: std::vec![],
            }
        )]
    }

    /// How many ledgers the contract's own record still lives.
    fn own_record_lives(&self) -> u32 {
        self.e.as_contract(&self.id, || self.e.storage().instance().get_ttl())
    }

    /// How many ledgers `wallet`'s approval still lives.
    fn approval_lives(&self, wallet: &Address) -> u32 {
        let key = AllowListStorageKey::Allowed(wallet.clone());
        self.e.as_contract(&self.id, || self.e.storage().persistent().get_ttl(&key))
    }

    /// How many ledgers `wallet`'s shares still live.
    fn shares_live(&self, wallet: &Address) -> u32 {
        let key = FungibleStorageKey::Balance(wallet.clone());
        self.e.as_contract(&self.id, || self.e.storage().persistent().get_ttl(&key))
    }

    fn days_pass(&self, days: u32) {
        self.e.ledger().set_sequence_number(self.e.ledger().sequence() + days * ONE_DAY);
    }
}

// ----------------------------------------------------------------- publishing

#[test]
fn the_publish_asks_for_no_signature_and_stores_its_four_values() {
    let e = new_env();
    let owner = Address::generate(&e);
    // Nothing is mocked: a constructor that asked for any signature would fail this register.
    let id = publish(&e, &owner, "Harbour Fund Share", "HFS", 250);
    // Checked before any other call, so it is the publish's own list.
    assert!(e.auths().is_empty());
    let shares = SharesClient::new(&e, &id);
    // Every read answers with no signature mocked.
    assert_eq!(shares.owner(), owner);
    assert_eq!(shares.name(), text(&e, "Harbour Fund Share"));
    assert_eq!(shares.symbol(), text(&e, "HFS"));
    assert_eq!(shares.share_limit(), 250);
    assert_eq!(shares.decimals(), 0);
    assert_eq!(shares.total_supply(), 0);
    assert!(!shares.paused());
    // Nobody starts approved or with shares, the owner neither.
    assert!(!shares.is_approved(&owner));
    assert_eq!(shares.balance(&owner), 0);
}

#[test]
fn the_shortest_and_the_longest_name_and_symbol_and_the_smallest_limit_are_taken() {
    let e = new_env();
    let owner = Address::generate(&e);
    let one_byte = SharesClient::new(&e, &publish(&e, &owner, "F", "S", 1));
    assert_eq!(one_byte.name(), text(&e, "F"));
    assert_eq!(one_byte.symbol(), text(&e, "S"));
    assert_eq!(one_byte.share_limit(), 1);
    let longest_name = "n".repeat(64);
    let longest = SharesClient::new(&e, &publish(&e, &owner, &longest_name, "TWELVE_BYTES", i128::MAX));
    assert_eq!(longest.name(), text(&e, &longest_name));
    assert_eq!(longest.symbol(), text(&e, "TWELVE_BYTES"));
    assert_eq!(longest.share_limit(), i128::MAX);
    // The length is counted in bytes: "ö" and "ı" take two each, so 32 of them fill a name and 6 fill a symbol.
    let turkish = SharesClient::new(&e, &publish(&e, &owner, &"ö".repeat(32), &"ı".repeat(6), 10));
    assert_eq!(turkish.name().len(), 64);
    assert_eq!(turkish.symbol().len(), 12);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn an_empty_name_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "", "EFS", 100);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_name_of_65_bytes_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), &"n".repeat(65), "EFS", 100);
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn an_empty_symbol_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "Example Fund Share", "", 100);
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn a_symbol_of_13_bytes_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "Example Fund Share", "THIRTEEN_BYTE", 100);
}

#[test]
#[should_panic(expected = "Error(Contract, #903)")]
fn a_limit_of_zero_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "Example Fund Share", "EFS", 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #903)")]
fn a_limit_below_zero_is_refused() {
    let e = new_env();
    publish(&e, &Address::generate(&e), "Example Fund Share", "EFS", -1);
}

// ------------------------------------------------------- the approved wallets

#[test]
fn the_owner_approves_a_wallet_and_removes_it_again() {
    let f = Fund::new();
    let ada = Address::generate(&f.e);
    assert!(!f.shares.is_approved(&ada));

    assert!(f.approve_as(&f.owner, &ada));
    // Exactly the owner signed exactly this approval, and it is one event.
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "approve_wallet", (&ada,).into_val(&f.e)));
    assert_eq!(f.last_events(), std::vec![UserAllowed { user: ada.clone() }.to_xdr(&f.e, &f.id)]);
    assert!(f.shares.is_approved(&ada));

    // Approving an approved wallet again changes nothing and says nothing.
    assert!(f.approve_as(&f.owner, &ada));
    assert!(f.last_events().events().is_empty());
    assert!(f.shares.is_approved(&ada));

    assert!(f.remove_as(&f.owner, &ada));
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "remove_wallet", (&ada,).into_val(&f.e)));
    assert_eq!(f.last_events(), std::vec![UserDisallowed { user: ada.clone() }.to_xdr(&f.e, &f.id)]);
    assert!(!f.shares.is_approved(&ada));

    // Removing a wallet that is not on the list changes nothing and says nothing.
    assert!(f.remove_as(&f.owner, &ada));
    assert!(f.last_events().events().is_empty());
    assert!(!f.shares.is_approved(&ada));
}

#[test]
fn only_the_owner_approves_and_removes() {
    let f = Fund::new();
    let ada = Address::generate(&f.e);
    let stranger = Address::generate(&f.e);
    // Nobody signed.
    assert!(f.shares.mock_auths(&[]).try_approve_wallet(&ada).is_err());
    // The wallet signs its own approval, then a stranger signs it.
    assert!(!f.approve_as(&ada, &ada));
    assert!(!f.approve_as(&stranger, &ada));
    assert!(!f.shares.is_approved(&ada));

    assert!(f.approve_as(&f.owner, &ada));
    // Nobody but the owner removes it, the approved wallet itself neither.
    assert!(f.shares.mock_auths(&[]).try_remove_wallet(&ada).is_err());
    assert!(!f.remove_as(&ada, &ada));
    assert!(!f.remove_as(&stranger, &ada));
    assert!(f.shares.is_approved(&ada));
}

// ---------------------------------------------------------------------- issue

#[test]
fn the_owner_issues_shares_to_an_approved_wallet() {
    let f = Fund::new();
    let ada = f.approved_wallet();
    assert!(f.issue_as(&f.owner, &ada, 40));
    // Exactly the owner signed exactly this issue, and it is one `mint` event, the token's own.
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "issue", (&ada, 40_i128).into_val(&f.e)));
    assert_eq!(
        f.last_events(),
        std::vec![Mint {
            to: ada.clone(),
            amount: 40
        }
        .to_xdr(&f.e, &f.id)]
    );
    assert_eq!(f.held_by(&ada), 40);
    assert_eq!(f.shares.total_supply(), 40);
    // A second issue adds to the first.
    assert!(f.issue_as(&f.owner, &ada, 2));
    assert_eq!(f.held_by(&ada), 42);
    assert_eq!(f.shares.total_supply(), 42);
    // The limit itself never moves.
    assert_eq!(f.shares.share_limit(), 1_000);
}

#[test]
fn an_issue_to_a_wallet_that_is_not_approved_is_refused() {
    let f = Fund::new();
    f.e.mock_all_auths();
    let ada = Address::generate(&f.e);
    assert_eq!(f.shares.try_issue(&ada, &10), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    // The owner is a wallet like any other: not approved until the owner approves it.
    assert_eq!(f.shares.try_issue(&f.owner, &10), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    assert_eq!(f.shares.total_supply(), 0);

    f.shares.approve_wallet(&ada);
    f.shares.issue(&ada, &10);
    // Removed again: it keeps its 10 shares and is issued no more.
    f.shares.remove_wallet(&ada);
    assert_eq!(f.shares.try_issue(&ada, &1), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    assert_eq!(f.held_by(&ada), 10);
    assert_eq!(f.shares.total_supply(), 10);
}

#[test]
fn an_issue_of_one_share_goes_and_of_zero_or_fewer_is_refused() {
    let f = Fund::new();
    let ada = f.approved_wallet();
    f.e.mock_all_auths();
    assert_eq!(f.shares.try_issue(&ada, &0), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!(f.shares.try_issue(&ada, &-1), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!(f.shares.try_issue(&ada, &i128::MIN), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!(f.shares.total_supply(), 0);
    f.shares.issue(&ada, &1);
    assert_eq!(f.held_by(&ada), 1);
}

#[test]
fn shares_are_issued_up_to_the_limit_and_not_one_past_it() {
    let f = Fund::with_limit(100);
    let ada = f.approved_wallet();
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    // One past the limit in a single issue: refused, and nothing is issued.
    assert_eq!(f.shares.try_issue(&ada, &101), Err(Ok(refusal(PAST_THE_LIMIT))));
    assert_eq!(f.shares.total_supply(), 0);
    // One below the limit.
    f.shares.issue(&ada, &99);
    assert_eq!(f.shares.total_supply(), 99);
    // Two more would pass it.
    assert_eq!(f.shares.try_issue(&bo, &2), Err(Ok(refusal(PAST_THE_LIMIT))));
    // Exactly on the limit, across two wallets.
    f.shares.issue(&bo, &1);
    assert_eq!(f.shares.total_supply(), 100);
    assert_eq!(f.shares.total_supply(), f.shares.share_limit());
    // Full: not one share more, to anyone.
    assert_eq!(f.shares.try_issue(&ada, &1), Err(Ok(refusal(PAST_THE_LIMIT))));
    assert_eq!(f.shares.try_issue(&bo, &1), Err(Ok(refusal(PAST_THE_LIMIT))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (99, 1));
    // A send moves shares inside the limit; it frees no room for a new issue.
    f.shares.transfer(&ada, &bo, &50);
    assert_eq!(f.shares.try_issue(&ada, &1), Err(Ok(refusal(PAST_THE_LIMIT))));
    assert_eq!(f.shares.total_supply(), 100);
}

#[test]
fn an_issue_too_large_to_add_up_is_refused_and_never_wraps_around() {
    let f = Fund::with_limit(i128::MAX);
    let ada = f.approved_wallet();
    f.e.mock_all_auths();
    f.shares.issue(&ada, &1);
    // 1 and the largest number cannot be added: refused before anything is counted.
    assert_eq!(f.shares.try_issue(&ada, &i128::MAX), Err(Ok(refusal(SUM_TOO_LARGE))));
    // The largest limit can still be filled exactly.
    f.shares.issue(&ada, &(i128::MAX - 1));
    assert_eq!(f.shares.total_supply(), i128::MAX);
    assert_eq!(f.shares.try_issue(&ada, &1), Err(Ok(refusal(SUM_TOO_LARGE))));
    assert_eq!(f.held_by(&ada), i128::MAX);
}

#[test]
fn only_the_owner_issues() {
    let f = Fund::new();
    let ada = f.approved_wallet();
    let stranger = Address::generate(&f.e);
    // Nobody signed.
    assert!(f.shares.mock_auths(&[]).try_issue(&ada, &10).is_err());
    // An approved wallet signs an issue to itself, then a stranger signs it.
    assert!(!f.issue_as(&ada, &ada, 10));
    assert!(!f.issue_as(&stranger, &ada, 10));
    assert_eq!(f.held_by(&ada), 0);
    assert_eq!(f.shares.total_supply(), 0);
    // The owner's own signature works.
    assert!(f.issue_as(&f.owner, &ada, 10));
    assert_eq!(f.held_by(&ada), 10);
}

// ----------------------------------------------------------------------- send

#[test]
fn a_holder_sends_shares_to_another_approved_wallet() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();
    assert!(f.send_as(&ada, &ada, &bo, 3));
    // Exactly the sender signed exactly this send, and it is one `transfer` event, the token's own.
    assert_eq!(f.last_signature(), f.one_signature(&ada, "transfer", (&ada, &bo, 3_i128).into_val(&f.e)));
    assert_eq!(
        f.last_events(),
        std::vec![Transfer {
            from: ada.clone(),
            to: bo.clone(),
            amount: 3
        }
        .to_xdr(&f.e, &f.id)]
    );
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (7, 3));
    // A send moves shares; it never makes new ones.
    assert_eq!(f.shares.total_supply(), 10);
}

#[test]
fn a_send_to_a_wallet_that_is_not_approved_is_refused() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let cy = Address::generate(&f.e);
    f.e.mock_all_auths();
    assert_eq!(f.shares.try_transfer(&ada, &cy, &4), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    // Not to the owner either, while the owner's wallet is not approved.
    assert_eq!(f.shares.try_transfer(&ada, &f.owner, &4), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    assert_eq!((f.held_by(&ada), f.held_by(&cy)), (10, 0));
    // Once the owner approves the receiver, the same send goes through.
    f.shares.approve_wallet(&cy);
    f.shares.transfer(&ada, &cy, &4);
    assert_eq!((f.held_by(&ada), f.held_by(&cy)), (6, 4));
    // Removed again: the receiver keeps its 4 shares and receives no more.
    f.shares.remove_wallet(&cy);
    assert_eq!(f.shares.try_transfer(&ada, &cy, &1), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    assert_eq!((f.held_by(&ada), f.held_by(&cy)), (6, 4));
}

#[test]
fn a_removed_holder_keeps_its_shares_but_cannot_send_them() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    f.shares.remove_wallet(&ada);
    assert_eq!(f.shares.try_transfer(&ada, &bo, &1), Err(Ok(refusal(SENDER_NOT_APPROVED))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 0));
    // A wallet that was never approved gets the same answer.
    let stranger = Address::generate(&f.e);
    assert_eq!(f.shares.try_transfer(&stranger, &bo, &1), Err(Ok(refusal(SENDER_NOT_APPROVED))));
    // When neither wallet is approved, the receiver is named first.
    assert_eq!(f.shares.try_transfer(&ada, &stranger, &1), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    // Approved again, the holder sends the shares it kept.
    f.shares.approve_wallet(&ada);
    f.shares.transfer(&ada, &bo, &10);
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (0, 10));
}

#[test]
fn a_send_up_to_the_holders_shares_goes_and_one_more_is_refused() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let cy = f.holder_with(10);
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    // One below what ada holds.
    f.shares.transfer(&ada, &bo, &9);
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (1, 9));
    // One above what cy holds: refused, and nothing moved.
    assert_eq!(f.shares.try_transfer(&cy, &bo, &11), Err(Ok(refusal(NOT_ENOUGH_SHARES))));
    assert_eq!((f.held_by(&cy), f.held_by(&bo)), (10, 9));
    // Exactly what cy holds.
    f.shares.transfer(&cy, &bo, &10);
    assert_eq!((f.held_by(&cy), f.held_by(&bo)), (0, 19));
    // Nothing left: even one share is refused, as it is for an approved wallet that never held any.
    assert_eq!(f.shares.try_transfer(&cy, &bo, &1), Err(Ok(refusal(NOT_ENOUGH_SHARES))));
    let dee = f.approved_wallet();
    f.e.mock_all_auths();
    assert_eq!(f.shares.try_transfer(&dee, &bo, &1), Err(Ok(refusal(NOT_ENOUGH_SHARES))));
    assert_eq!(f.shares.total_supply(), 20);
}

#[test]
fn a_send_of_one_share_goes_and_of_zero_or_fewer_is_refused() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    assert_eq!(f.shares.try_transfer(&ada, &bo, &0), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!(f.shares.try_transfer(&ada, &bo, &-1), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!(f.shares.try_transfer(&ada, &bo, &i128::MIN), Err(Ok(refusal(AMOUNT_NOT_POSITIVE))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 0));
    f.shares.transfer(&ada, &bo, &1);
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (9, 1));
}

#[test]
fn only_the_holder_sends_its_own_shares_and_the_owner_cannot_move_them() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();
    assert!(f.approve_as(&f.owner, &f.owner));
    // Nobody signed.
    assert!(f.shares.mock_auths(&[]).try_transfer(&ada, &bo, &5).is_err());
    // Another approved wallet signs a send of ada's shares to itself.
    assert!(!f.send_as(&bo, &ada, &bo, 5));
    // The owner signs a send of ada's shares to the owner's approved wallet: there is no take-back.
    assert!(!f.send_as(&f.owner, &ada, &f.owner, 5));
    assert_eq!((f.held_by(&ada), f.held_by(&bo), f.held_by(&f.owner)), (10, 0, 0));
    // Ada's own signature works.
    assert!(f.send_as(&ada, &ada, &bo, 5));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (5, 5));
}

// ---------------------------------------------------------------------- pause

#[test]
fn a_pause_stops_every_issue_and_every_send_until_the_owner_resumes() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();

    assert!(f.pause_as(&f.owner));
    // Exactly the owner signed exactly this pause, and it is one event.
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "pause", Vec::new(&f.e)));
    assert_eq!(f.last_events(), std::vec![Paused {}.to_xdr(&f.e, &f.id)]);
    assert!(f.shares.paused());

    f.e.mock_all_auths();
    assert_eq!(f.shares.try_transfer(&ada, &bo, &1), Err(Ok(refusal(PAUSED))));
    assert_eq!(f.shares.try_issue(&ada, &1), Err(Ok(refusal(PAUSED))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 0));
    assert_eq!(f.shares.total_supply(), 10);
    // The list stays open during a pause: the owner still approves and removes.
    let cy = Address::generate(&f.e);
    f.shares.approve_wallet(&cy);
    assert!(f.shares.is_approved(&cy));
    f.shares.remove_wallet(&cy);
    assert!(!f.shares.is_approved(&cy));

    assert!(f.unpause_as(&f.owner));
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "unpause", Vec::new(&f.e)));
    assert_eq!(f.last_events(), std::vec![Unpaused {}.to_xdr(&f.e, &f.id)]);
    assert!(!f.shares.paused());

    f.e.mock_all_auths();
    f.shares.transfer(&ada, &bo, &1);
    f.shares.issue(&ada, &1);
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 1));
    assert_eq!(f.shares.total_supply(), 11);
}

#[test]
fn a_second_pause_and_a_resume_with_no_pause_are_refused() {
    let f = Fund::new();
    f.e.mock_all_auths();
    assert_eq!(f.shares.try_unpause(), Err(Ok(refusal(NOT_PAUSED))));
    f.shares.pause();
    assert_eq!(f.shares.try_pause(), Err(Ok(refusal(PAUSED))));
    assert!(f.shares.paused());
    f.shares.unpause();
    assert_eq!(f.shares.try_unpause(), Err(Ok(refusal(NOT_PAUSED))));
    assert!(!f.shares.paused());
}

#[test]
fn only_the_owner_pauses_and_resumes() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let stranger = Address::generate(&f.e);
    // Nobody signed, then a holder, then a stranger.
    assert!(f.shares.mock_auths(&[]).try_pause().is_err());
    assert!(!f.pause_as(&ada));
    assert!(!f.pause_as(&stranger));
    assert!(!f.shares.paused());

    assert!(f.pause_as(&f.owner));
    assert!(f.shares.mock_auths(&[]).try_unpause().is_err());
    assert!(!f.unpause_as(&ada));
    assert!(!f.unpause_as(&stranger));
    assert!(f.shares.paused());
    assert!(f.unpause_as(&f.owner));
    assert!(!f.shares.paused());
}

// ------------------------------------------------------- the whole, and time

#[test]
fn the_holders_shares_always_add_up_to_the_shares_issued() {
    let f = Fund::with_limit(60);
    let ada = f.holder_with(25);
    let bo = f.holder_with(20);
    let cy = f.holder_with(15);
    f.e.mock_all_auths();
    let sum = |f: &Fund| f.held_by(&ada) + f.held_by(&bo) + f.held_by(&cy);
    assert_eq!(sum(&f), 60);
    f.shares.transfer(&ada, &bo, &25);
    f.shares.transfer(&bo, &cy, &7);
    // A wallet may send to itself: nothing changes.
    f.shares.transfer(&cy, &cy, &22);
    // Refused moves change nothing.
    assert!(f.shares.try_transfer(&ada, &bo, &1).is_err());
    assert!(f.shares.try_issue(&ada, &1).is_err());
    f.shares.remove_wallet(&bo);
    assert!(f.shares.try_transfer(&bo, &cy, &1).is_err());
    assert_eq!((f.held_by(&ada), f.held_by(&bo), f.held_by(&cy)), (0, 38, 22));
    assert_eq!(sum(&f), 60);
    assert_eq!(f.shares.total_supply(), 60);
    assert_eq!(f.shares.share_limit(), 60);
}

#[test]
fn there_is_no_call_that_takes_shares_back_burns_them_lends_them_or_changes_the_owner() {
    let f = Fund::new();
    let ada = f.holder_with(10);
    let bo = f.approved_wallet();
    let e = &f.e;
    // Every signature granted: a call that existed would go through.
    e.mock_all_auths();
    let wallet = |who: &Address| -> Val { who.into_val(e) };
    let amount: Val = 5_i128.into_val(e);
    let ledger: Val = 1_000_u32.into_val(e);
    // A missing call and a real call given the wrong inputs answer the same error,
    // so each name is tried with every shape that such a call could take.
    let shapes: std::vec::Vec<Vec<Val>> = std::vec![
        vec![e],
        vec![e, wallet(&ada)],
        vec![e, wallet(&ada), wallet(&bo)],
        vec![e, wallet(&ada), amount],
        vec![e, wallet(&bo), ledger],
        vec![e, wallet(&ada), wallet(&bo), amount],
        vec![e, wallet(&ada), wallet(&bo), amount, ledger],
        vec![e, wallet(&bo), wallet(&ada), wallet(&bo), amount],
    ];
    let names = [
        "mint",
        "burn",
        "burn_from",
        "clawback",
        "take_back",
        "forced_transfer",
        "approve",
        "allowance",
        "transfer_from",
        "allow_user",
        "disallow_user",
        "set_owner",
        "transfer_ownership",
        "accept_ownership",
        "renounce_ownership",
        "set_cap",
        "set_metadata",
        "upgrade",
    ];
    for name in names {
        for inputs in &shapes {
            let answer = e.try_invoke_contract::<Val, soroban_sdk::Error>(&f.id, &Symbol::new(e, name), inputs.clone());
            assert!(answer.is_err(), "the contract answered {name} with {} inputs", inputs.len());
        }
    }
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 0));
    assert_eq!(f.shares.total_supply(), 10);
    assert_eq!(f.shares.share_limit(), 1_000);
    assert_eq!(f.shares.owner(), f.owner);
}

#[test]
fn the_page_sends_plain_wallet_addresses_and_every_call_takes_them() {
    // The app's library sends every address as a plain wallet address (G...), never a muxed one.
    // Here the manager and both holders are wallets, and each call goes as a page sends it: by name, with plain values.
    let e = new_env();
    let owner = wallet_address(&e);
    let f = Fund::managed_by(e, owner, 1_000);
    f.e.mock_all_auths();
    let e = &f.e;
    let ada = wallet_address(e);
    let bo = wallet_address(e);
    let call = |name: &str, inputs: Vec<Val>| e.invoke_contract::<()>(&f.id, &Symbol::new(e, name), inputs);
    call("approve_wallet", vec![e, ada.into_val(e)]);
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "approve_wallet", (&ada,).into_val(e)));
    // A wallet that is not approved is refused as a contract's address is.
    assert_eq!(f.shares.try_issue(&bo, &10), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    call("approve_wallet", vec![e, bo.into_val(e)]);
    call("issue", vec![e, ada.into_val(e), 10_i128.into_val(e)]);
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "issue", (&ada, 10_i128).into_val(e)));
    // The receiver goes as a plain address, and the contract reads it as the muxed kind its `transfer` takes.
    call("transfer", vec![e, ada.into_val(e), bo.into_val(e), 4_i128.into_val(e)]);
    assert_eq!(f.last_signature(), f.one_signature(&ada, "transfer", (&ada, &bo, 4_i128).into_val(e)));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (6, 4));
    let read: Vec<Val> = vec![e, bo.into_val(e)];
    assert_eq!(e.invoke_contract::<i128>(&f.id, &Symbol::new(e, "balance"), read.clone()), 4);
    assert!(e.invoke_contract::<bool>(&f.id, &Symbol::new(e, "is_approved"), read));
    call("remove_wallet", vec![e, ada.into_val(e)]);
    assert_eq!(f.last_signature(), f.one_signature(&f.owner, "remove_wallet", (&ada,).into_val(e)));
    assert_eq!(f.shares.try_transfer(&ada, &bo, &1), Err(Ok(refusal(SENDER_NOT_APPROVED))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (6, 4));
}

#[test]
fn a_send_to_a_muxed_address_is_checked_and_lands_by_its_plain_wallet() {
    // A muxed address is a wallet's address with a number added. The approval and the shares belong to the wallet.
    let f = Fund::new();
    let ada = f.holder_with(10);
    f.e.mock_all_auths();
    let bo_muxed = MuxedAddress::generate(&f.e);
    let bo = bo_muxed.address();
    assert_eq!(f.shares.try_transfer(&ada, &bo_muxed, &4), Err(Ok(refusal(RECEIVER_NOT_APPROVED))));
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (10, 0));
    f.shares.approve_wallet(&bo);
    f.shares.transfer(&ada, &bo_muxed, &4);
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (6, 4));
}

#[test]
fn the_publish_and_every_change_keep_the_contracts_own_record_alive_for_30_days() {
    let f = Fund::new();
    f.e.mock_all_auths();
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    let ada = Address::generate(&f.e);
    let bo = Address::generate(&f.e);
    // Two days on, the lifetime is below the top-up line; then one change brings it back to 30 days.
    let two_days_on = |f: &Fund| {
        f.days_pass(2);
        assert_eq!(f.own_record_lives(), THIRTY_DAYS - 2 * ONE_DAY);
    };
    two_days_on(&f);
    f.shares.approve_wallet(&ada);
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    // `bo` is approved here with no days between, so that each change below has two days of its own:
    // an approval just before the issue would top the record up and hide the issue's own top-up.
    f.shares.approve_wallet(&bo);
    two_days_on(&f);
    f.shares.issue(&ada, &10);
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    two_days_on(&f);
    f.shares.transfer(&ada, &bo, &1);
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    two_days_on(&f);
    f.shares.pause();
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    two_days_on(&f);
    f.shares.unpause();
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    two_days_on(&f);
    f.shares.remove_wallet(&bo);
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
    // A read changes nothing, so it tops nothing up.
    two_days_on(&f);
    f.shares.balance(&ada);
    f.shares.is_approved(&ada);
    f.shares.total_supply();
    assert_eq!(f.own_record_lives(), THIRTY_DAYS - 2 * ONE_DAY);
}

#[test]
fn a_change_tops_the_lifetime_up_at_29_days_left_and_not_one_ledger_sooner() {
    let f = Fund::new();
    f.e.mock_all_auths();
    let ada = Address::generate(&f.e);
    // One ledger short of a day on: 29 days and one ledger are left, so a change tops nothing up.
    f.e.ledger().set_sequence_number(ONE_DAY - 1);
    f.shares.approve_wallet(&ada);
    assert_eq!(f.own_record_lives(), 29 * ONE_DAY + 1);
    // Exactly a day on: 29 days are left, and a change brings the lifetime back to 30 days.
    f.e.ledger().set_sequence_number(ONE_DAY);
    assert_eq!(f.own_record_lives(), 29 * ONE_DAY);
    f.shares.remove_wallet(&ada);
    assert_eq!(f.own_record_lives(), THIRTY_DAYS);
}

#[test]
fn an_issue_and_a_send_keep_the_approvals_and_the_shares_they_read_alive_for_30_days() {
    let f = Fund::new();
    let ada = f.approved_wallet();
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    let a_new_record = |lives: u32| lives < THIRTY_DAYS - ONE_DAY;
    // A new approval starts with the lifetime the network gives a new record: far below 30 days in a test.
    assert!(a_new_record(f.approval_lives(&ada)));
    // An issue reads the receiver's approval and tops it up. The shares it makes are a new record.
    f.shares.issue(&ada, &10);
    assert_eq!(f.approval_lives(&ada), THIRTY_DAYS);
    assert!(a_new_record(f.shares_live(&ada)));
    // A send reads both approvals and the sender's shares and tops them up. The receiver's shares are a new record.
    f.shares.transfer(&ada, &bo, &4);
    assert_eq!(f.approval_lives(&bo), THIRTY_DAYS);
    assert_eq!(f.shares_live(&ada), THIRTY_DAYS);
    assert!(a_new_record(f.shares_live(&bo)));
    // The next send reads the receiver's shares too.
    f.shares.transfer(&ada, &bo, &1);
    assert_eq!(f.shares_live(&bo), THIRTY_DAYS);
    // Two days on, all four are below the top-up line, and one send brings all four back to 30 days.
    f.days_pass(2);
    for wallet in [&ada, &bo] {
        assert_eq!(f.approval_lives(wallet), THIRTY_DAYS - 2 * ONE_DAY);
        assert_eq!(f.shares_live(wallet), THIRTY_DAYS - 2 * ONE_DAY);
    }
    f.shares.transfer(&bo, &ada, &2);
    for wallet in [&ada, &bo] {
        assert_eq!(f.approval_lives(wallet), THIRTY_DAYS);
        assert_eq!(f.shares_live(wallet), THIRTY_DAYS);
    }
    assert_eq!((f.held_by(&ada), f.held_by(&bo)), (7, 3));
}

#[test]
fn a_refused_call_leaves_no_event_because_the_network_rolls_it_back() {
    // This proves the network's roll-back, not a line of the contract: a refused call keeps nothing.
    let f = Fund::new();
    let ada = f.holder_with(3);
    let bo = f.approved_wallet();
    f.e.mock_all_auths();
    assert!(f.shares.try_transfer(&ada, &bo, &4).is_err());
    assert!(f.last_events().events().is_empty());
    assert!(f.shares.try_issue(&ada, &0).is_err());
    assert!(f.last_events().events().is_empty());
    assert!(f.shares.try_unpause().is_err());
    assert!(f.last_events().events().is_empty());
}
