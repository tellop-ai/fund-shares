/**
 * What the Fund Shares page shows, decided from what it knows.
 *
 * The page finds things out one at a time: whether the fund is published, the
 * fund's own facts (`readShareCard`), the connected wallet's holding
 * (`readHolding`) and that wallet's test XLM for the network's small fee (the
 * kit's wallet card). The functions here turn what is known so far into
 * exactly one thing to show, so every combination is decided in one place and
 * the checks in `tests/` hold it without a browser, a wallet or a network.
 *
 * The rules it keeps:
 *  - Before the fund is published, nothing is read from the network.
 *  - A fund that is gone from the test network (the network was cleared) is an
 *    ordinary state of its own, never an error.
 *  - A form is drawn only where a press can go through: no send form for a
 *    wallet that is not approved or holds nothing, no send or issue form
 *    during a pause, no issue form once every share is issued, and the
 *    manager's part only for the manager's own wallet. The page says why a
 *    form rests instead.
 *  - A reading again (after a change, or on "Check again") keeps the last good
 *    answer if it fails, so the page never empties under a line that says the
 *    change went through. What is kept is marked as possibly out of date, and
 *    the page says so. A reading that finds the fund gone is always taken.
 *
 * Pure, with no network and no clock.
 */

import { isAccountAddress } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';
import type { HoldingReading, ShareCardReading, SharesProblem } from '../lib/stellar/shares.ts';

const ZERO = BigInt(0);

/* ------------------------------------------------------------------------ */
/* The fund's statement                                                     */
/* ------------------------------------------------------------------------ */

/** The fund's facts as the statement shows them. */
export type FundFacts = {
  readonly name: string;
  readonly symbol: string;
  /** The upper limit of shares, fixed when the fund was published. */
  readonly limit: bigint;
  /** The shares issued so far. */
  readonly issued: bigint;
  /** The shares that can still be issued: the limit less the issued. */
  readonly left: bigint;
  /** Whether every movement of shares is paused. */
  readonly paused: boolean;
  /** The fund manager's wallet. */
  readonly manager: string;
};

export type StatementView =
  /** Nothing published yet: the page shows an example and how to publish. Nothing is read. */
  | { readonly kind: 'not-published' }
  | { readonly kind: 'reading' }
  /** `old`: a later reading failed, so the facts may be out of date. */
  | { readonly kind: 'shown'; readonly fund: FundFacts; readonly old: boolean }
  /** No contract at the published address: the test network was cleared. An ordinary state. */
  | { readonly kind: 'gone' }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/**
 * The statement for a fund that is published (`published`) and read as `reading` (`null`: still being read).
 * `old` says that a later reading failed, so a fund that is shown may be out of date.
 */
export function statementView(published: boolean, reading: ShareCardReading | null, old = false): StatementView {
  if (!published) return { kind: 'not-published' };
  if (reading === null) return { kind: 'reading' };
  if (reading.ok) {
    return {
      kind: 'shown',
      old,
      fund: {
        name: reading.name,
        symbol: reading.symbol,
        limit: reading.limit,
        issued: reading.issued,
        left: reading.limit - reading.issued,
        paused: reading.paused,
        manager: reading.manager,
      },
    };
  }
  if (reading.reason === 'contract-not-found') return { kind: 'gone' };
  return { kind: 'problem', reason: reading.reason };
}

/**
 * How much of the upper limit is issued, from 0 to 100 with two decimals, for
 * the bar on the statement. Counted in whole numbers, so a very large limit
 * loses nothing. Any issue at all shows as at least 0.01, and only a fund with
 * every share issued shows 100.
 */
export function issuedPercent(issued: bigint, limit: bigint): number {
  if (limit <= ZERO || issued <= ZERO) return 0;
  if (issued >= limit) return 100;
  const hundredths = Number((issued * BigInt(10000)) / limit);
  return Math.min(99.99, Math.max(0.01, hundredths / 100));
}

/** What the page holds of the fund: its last reading (`null`: still being read), and whether a later reading failed. */
export type CardKept = { readonly reading: ShareCardReading | null; readonly old: boolean };

/** Nothing read yet. */
export const CARD_NOT_READ: CardKept = Object.freeze({ reading: null, old: false });

/**
 * What to keep after reading again: the new reading, unless it failed while a
 * good one is shown. That good one stays, marked as possibly out of date. A
 * reading that finds the fund gone (the test network was cleared) is always
 * taken, because nothing shown is true any more.
 */
export function keptCard(before: CardKept, after: ShareCardReading): CardKept {
  const shown = before.reading;
  if (!after.ok && after.reason !== 'contract-not-found' && shown !== null && shown.ok) return { reading: shown, old: true };
  return { reading: after, old: false };
}

/**
 * Whether a change that did not go through may have left the page out of
 * date, so that its line offers "Check again": a change that may still go
 * through, one the contract refused (it does when another wallet changed the
 * fund since the page last read it: a pause, a removal, a send), and one that
 * found the fund gone.
 */
export function mayBeOutOfDate(problem: { readonly reason: StellarProblem }): boolean {
  return problem.reason === 'still-pending' || problem.reason === 'call-refused' || problem.reason === 'contract-not-found';
}

/* ------------------------------------------------------------------------ */
/* The connected wallet                                                     */
/* ------------------------------------------------------------------------ */

/** The connected wallet's shares and whether it is approved. */
export type HoldingState =
  | { readonly kind: 'reading' }
  /** `old`: a later reading failed, so the shares and the approval may be out of date. */
  | { readonly kind: 'known'; readonly shares: bigint; readonly approved: boolean; readonly old: boolean }
  | { readonly kind: 'problem'; readonly problem: SharesProblem };

/** What `readHolding` answered, as the wallet part shows it. */
export function holdingState(answer: HoldingReading): HoldingState {
  return answer.ok ? { kind: 'known', shares: answer.shares, approved: answer.approved, old: false } : { kind: 'problem', problem: answer };
}

/** The holding to keep after reading again: the new one, unless it failed while a good one is shown. That one stays, marked as possibly out of date. */
export function keptHolding(before: HoldingState, after: HoldingState): HoldingState {
  return after.kind === 'problem' && before.kind === 'known' ? { ...before, old: true } : after;
}

/** Whether `address` is the fund manager's wallet: the only one that approves, removes, issues, pauses and resumes. */
export function isManager(fund: FundFacts, address: string): boolean {
  return isAccountAddress(address) && fund.manager === address;
}

/**
 * What the connected wallet's own address is for right now: to fill in the
 * fund manager before the fund is published; for the manager's own wallet, to
 * approve it and issue shares to it at the manager's desk; and for every other
 * wallet, to hand to the fund manager.
 */
export type AddressUse = 'for-owner' | 'for-manager' | 'for-approval';

export function addressUse(statement: StatementView, address: string): AddressUse {
  if (statement.kind === 'not-published') return 'for-owner';
  if (statement.kind === 'shown' && isManager(statement.fund, address)) return 'for-manager';
  return 'for-approval';
}

/**
 * The holder's send: the form, or why it rests. A wallet that is not approved
 * comes first, because nothing else matters until the manager approves it.
 */
export type SendView = 'form' | 'not-approved' | 'no-shares' | 'paused';

export function sendView(fund: FundFacts, holding: { readonly shares: bigint; readonly approved: boolean }): SendView {
  if (!holding.approved) return 'not-approved';
  if (holding.shares <= ZERO) return 'no-shares';
  if (fund.paused) return 'paused';
  return 'form';
}

/** The manager's issue: the form, or why it rests. */
export type IssueView = 'form' | 'paused' | 'all-issued';

export function issueView(fund: FundFacts): IssueView {
  if (fund.left <= ZERO) return 'all-issued';
  if (fund.paused) return 'paused';
  return 'form';
}
