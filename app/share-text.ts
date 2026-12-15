/**
 * Shares as a person types them and reads them, and the words for a change
 * that did not go ahead.
 *
 * Shares are whole numbers, counted as a `bigint` and never as test XLM. A
 * typed number of shares ({@link readSharesText}) is digits only, read exactly:
 *
 *  - spaces around it are ignored, and so are extra zeros in front ("007" is 7);
 *  - nothing else is: no sign, no decimal mark and no separators between
 *    thousands ("1.000" and "1,000" are refused in both languages, never
 *    guessed at);
 *  - at least 1, and at most {@link MOST_SHARES}, the largest number the
 *    contract can count.
 *
 * Shown shares ({@link sharesNumber}, {@link sharesWords}) use the reader's own
 * grouping through `lib/format.js` ("1,250" in English, "1.250" in Turkish).
 *
 * A refusal from the contract comes back with its own number, and one number
 * can mean two things: 904 on a send is the receiver, on an issue it is the
 * wallet the manager forgot to approve. So {@link shareProblemWords} is told
 * which change was tried, and each meaning has its own words under a key
 * written out below.
 *
 * Pure, with no network: the page and the checks in `tests/` call the same code.
 */

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { StellarProblem } from '../lib/stellar/network.ts';
import { SHARES_REFUSALS } from '../lib/stellar/shares.ts';

import { problemWords } from './stellar-problems.ts';

/** The most shares the contract can count. `BigInt(...)`, not a literal: the kit targets ES2017. */
export const MOST_SHARES = BigInt('170141183460469231731687303715884105727');

const ONE = BigInt(1);

/** Why typed shares cannot be used. The page shows words for each. */
export type SharesTextProblem = 'empty' | 'not-whole' | 'below-one' | 'too-large';

export type SharesTextReading =
  | { readonly ok: true; readonly shares: bigint }
  | { readonly ok: false; readonly problem: SharesTextProblem };

/** Minus signs a keyboard or a copied number can bring: hyphen, minus, en dash. */
const NEGATIVE = /^[-−–]/u;

const DIGITS = /^[0-9]+$/u;

/** {@link MOST_SHARES} has 39 digits; a longer text is too large without being counted. */
const MOST_DIGITS = MOST_SHARES.toString().length;

/** Reads `typed` as a whole number of shares, from 1 up to {@link MOST_SHARES}. */
export function readSharesText(typed: string): SharesTextReading {
  const text = typed.trim();
  if (text === '') return { ok: false, problem: 'empty' };
  if (NEGATIVE.test(text)) return { ok: false, problem: 'below-one' };
  if (!DIGITS.test(text)) return { ok: false, problem: 'not-whole' };
  const digits = text.replace(/^0+(?=[0-9])/u, '');
  if (digits === '0') return { ok: false, problem: 'below-one' };
  if (digits.length > MOST_DIGITS) return { ok: false, problem: 'too-large' };
  const shares = BigInt(digits);
  if (shares > MOST_SHARES) return { ok: false, problem: 'too-large' };
  return { ok: true, shares };
}

/** The words for typed shares that cannot be used. Each key is written out, so Tellop's word checks see it. */
export function sharesTextProblemWords(problem: SharesTextProblem, locale: Locale): string {
  switch (problem) {
    case 'empty':
      return t('fund.sharesEmpty', locale);
    case 'not-whole':
      return t('fund.sharesWhole', locale);
    case 'below-one':
      return t('fund.sharesAtLeastOne', locale);
    case 'too-large':
      return t('fund.sharesTooLarge', locale);
  }
}

/** A number of shares (0 or more) written with the reader's grouping: "1,250" in English, "1.250" in Turkish. */
export function sharesNumber(shares: bigint, locale: Locale): string {
  return formatDecimal(shares.toString(), locale);
}

/** A number of shares in words: "1 share", "1,250 shares"; "1 pay", "1.250 pay". */
export function sharesWords(shares: bigint, locale: Locale): string {
  const count = sharesNumber(shares, locale);
  return shares === ONE ? t('fund.sharesOne', locale, { count }) : t('fund.sharesMany', locale, { count });
}

/** The changes a wallet can ask the contract for. A refusal's words depend on which one it was. */
export type ShareChange = 'send' | 'issue' | 'approve' | 'remove' | 'pause' | 'resume';

/**
 * The words for a change or a reading that did not go ahead. A refusal from
 * the contract (`call-refused`) is told by its own number and by the change
 * that was tried. `left` is how many shares can still be issued, for the
 * words about the upper limit. Any other number, and every other reason, uses
 * the kit's own words (`app/stellar-problems.ts`).
 */
export function shareProblemWords(
  problem: { readonly reason: StellarProblem; readonly code?: number },
  change: ShareChange | null,
  locale: Locale,
  left: bigint | null = null,
): string {
  if (problem.reason !== 'call-refused') return problemWords(problem.reason, locale);
  switch (problem.code) {
    case SHARES_REFUSALS.notEnoughShares:
      return t('fund.refusedNotEnough', locale);
    case SHARES_REFUSALS.sumTooLarge:
    case SHARES_REFUSALS.pastTheLimit:
      return left === null ? t('fund.refusedPastLimit', locale) : t('fund.refusedPastLimitLeft', locale, { left: sharesWords(left, locale) });
    case SHARES_REFUSALS.senderNotApproved:
      return t('fund.refusedSenderNotApproved', locale);
    case SHARES_REFUSALS.amountNotPositive:
      return t('fund.sharesAtLeastOne', locale);
    case SHARES_REFUSALS.receiverNotApproved:
      return change === 'issue' ? t('fund.refusedIssueNotApproved', locale) : t('fund.refusedReceiverNotApproved', locale);
    case SHARES_REFUSALS.paused:
      return change === 'pause' ? t('fund.refusedAlreadyPaused', locale) : t('fund.refusedPaused', locale);
    case SHARES_REFUSALS.notPaused:
      return t('fund.refusedNotPaused', locale);
    default:
      return problemWords('call-refused', locale);
  }
}
