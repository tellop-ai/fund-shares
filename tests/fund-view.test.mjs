/**
 * What the Fund Shares page decides to show, and the words it shows, checked
 * with no browser, no wallet and no network: `app/fund-view.ts` (which state
 * the statement, the send form and the issue form are in) and
 * `app/share-text.ts` (a typed number of shares, shown shares, and the words
 * for each refusal number of the contract).
 *
 * Every word is looked up in both English and Turkish here, by the language
 * this file names, never by the project's own (`lib/i18n/language.json`):
 * Tellop may set that to Turkish on a person's computer.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  CARD_NOT_READ,
  addressUse,
  issueView,
  issuedPercent,
  holdingState,
  isManager,
  keptCard,
  keptHolding,
  mayBeOutOfDate,
  sendView,
  statementView,
} from '../app/fund-view.ts';
import {
  MOST_SHARES,
  readSharesText,
  shareProblemWords,
  sharesNumber,
  sharesTextProblemWords,
  sharesWords,
} from '../app/share-text.ts';
import { problemWords } from '../app/stellar-problems.ts';
import { MESSAGES, t } from '../lib/i18n/index.js';
import { STELLAR_PROBLEMS } from '../lib/stellar/network.ts';
import { SHARES_REFUSALS } from '../lib/stellar/shares.ts';

import { FRIEND, WALLET } from './fixtures/stellar/fake-network.mjs';

const LANGUAGES = ['en', 'tr'];
const MANAGER = WALLET.publicKey();
const HOLDER = FRIEND.publicKey();

/** A fund as `readShareCard` answers it. */
function card(over = {}) {
  return { ok: true, name: 'Harbour Fund Share', symbol: 'HFS', limit: 1000n, issued: 250n, paused: false, manager: MANAGER, ...over };
}

/** The fund's facts as the statement holds them. */
function fund(over = {}) {
  const view = statementView(true, card(over));
  assert.equal(view.kind, 'shown');
  return view.fund;
}

/* ------------------------------------------------------------------------ */
/* The statement                                                            */
/* ------------------------------------------------------------------------ */

test('before the fund is published the statement is the example, whatever was read', () => {
  assert.deepEqual(statementView(false, null), { kind: 'not-published' });
  assert.deepEqual(statementView(false, card()), { kind: 'not-published' });
});

test('a published fund is being read until its answer comes', () => {
  assert.deepEqual(statementView(true, null), { kind: 'reading' });
});

test('a fund that was read shows its facts, and what is left is the limit less the issued', () => {
  assert.deepEqual(statementView(true, card()), {
    kind: 'shown',
    old: false,
    fund: { name: 'Harbour Fund Share', symbol: 'HFS', limit: 1000n, issued: 250n, left: 750n, paused: false, manager: MANAGER },
  });
  // A fund kept after a later reading failed says that it may be out of date. No other state carries that mark.
  assert.equal(statementView(true, card(), true).old, true);
  assert.deepEqual(statementView(true, null, true), { kind: 'reading' });
  assert.deepEqual(statementView(false, card(), true), { kind: 'not-published' });
  assert.equal(fund({ issued: 0n }).left, 1000n, 'nothing issued: everything is left');
  assert.equal(fund({ issued: 999n }).left, 1n, 'one share under the limit');
  assert.equal(fund({ issued: 1000n }).left, 0n, 'at the limit: nothing is left');
  assert.equal(fund({ paused: true }).paused, true);
});

test('a fund that is gone from a cleared test network is a state of its own, not a problem', () => {
  assert.deepEqual(statementView(true, { ok: false, reason: 'contract-not-found' }), { kind: 'gone' });
});

test('every other reason the fund could not be read keeps its reason, for the kit’s words', () => {
  for (const reason of ['unreachable', 'busy', 'no-such-call', 'unexpected-answer', 'contract-archived']) {
    assert.deepEqual(statementView(true, { ok: false, reason }), { kind: 'problem', reason });
  }
});

test('the bar shows nothing issued as 0, everything as 100, and never rounds a little to nothing or almost all to all', () => {
  assert.equal(issuedPercent(0n, 1000n), 0);
  assert.equal(issuedPercent(250n, 1000n), 25);
  assert.equal(issuedPercent(1n, 3n), 33.33);
  // One share of a million is under a hundredth of a percent: it still shows.
  assert.equal(issuedPercent(1n, 1000000n), 0.01);
  // One share short of the limit is not "everything".
  assert.equal(issuedPercent(999999n, 1000000n), 99.99);
  assert.equal(issuedPercent(1000000n, 1000000n), 100);
  // The contract never issues past the limit; the bar does not run past its end either way.
  assert.equal(issuedPercent(1000001n, 1000000n), 100);
  // The largest limit the contract can count loses nothing: no ordinary number holds it, whole numbers do.
  assert.equal(issuedPercent(MOST_SHARES / 2n, MOST_SHARES), 49.99);
  assert.equal(issuedPercent(5n, 0n), 0, 'a limit of 0 is never read, and never divides');
});

test('reading again keeps the last good statement when the new reading fails, marked as possibly out of date', () => {
  const good = card();
  const newer = card({ issued: 300n });
  const failed = { ok: false, reason: 'busy' };
  const shown = { reading: good, old: false };
  assert.deepEqual(CARD_NOT_READ, { reading: null, old: false });
  assert.deepEqual(keptCard(shown, failed), { reading: good, old: true });
  // The next good reading takes the mark away again.
  assert.deepEqual(keptCard({ reading: good, old: true }, newer), { reading: newer, old: false });
  assert.deepEqual(keptCard(shown, newer), { reading: newer, old: false });
  // With nothing good to keep, the failure itself is what the page shows.
  assert.deepEqual(keptCard(CARD_NOT_READ, failed), { reading: failed, old: false });
  assert.deepEqual(keptCard({ reading: failed, old: false }, { ok: false, reason: 'unreachable' }), { reading: { ok: false, reason: 'unreachable' }, old: false });
});

test('a reading again that finds the fund gone is taken, because nothing shown is true any more', () => {
  const gone = { ok: false, reason: 'contract-not-found' };
  const kept = keptCard({ reading: card(), old: false }, gone);
  assert.deepEqual(kept, { reading: gone, old: false });
  assert.deepEqual(statementView(true, kept.reading, kept.old), { kind: 'gone' });
  // Every other reason keeps what is shown.
  for (const reason of ['unreachable', 'busy', 'no-such-call', 'unexpected-answer', 'contract-archived']) {
    assert.equal(keptCard({ reading: card(), old: false }, { ok: false, reason }).old, true, reason);
  }
});

test('a change that did not go through offers "Check again" only where the page may be out of date', () => {
  for (const reason of ['still-pending', 'call-refused', 'contract-not-found']) assert.equal(mayBeOutOfDate({ ok: false, reason }), true, reason);
  const others = STELLAR_PROBLEMS.filter((reason) => !['still-pending', 'call-refused', 'contract-not-found'].includes(reason));
  assert.ok(others.includes('declined') && others.includes('wallet-missing') && others.includes('invalid-address'), 'the kit’s reasons are read');
  for (const reason of others) assert.equal(mayBeOutOfDate({ ok: false, reason }), false, reason);
});

/* ------------------------------------------------------------------------ */
/* The connected wallet                                                     */
/* ------------------------------------------------------------------------ */

test('a wallet’s holding is known when it was read, and keeps its problem when it was not', () => {
  assert.deepEqual(holdingState({ ok: true, shares: 12n, approved: true }), { kind: 'known', shares: 12n, approved: true, old: false });
  const refused = { ok: false, reason: 'call-refused', code: 7 };
  assert.deepEqual(holdingState(refused), { kind: 'problem', problem: refused });
});

test('reading a holding again keeps the last good one when the new reading fails, marked as possibly out of date', () => {
  const known = { kind: 'known', shares: 12n, approved: true, old: false };
  const problem = { kind: 'problem', problem: { ok: false, reason: 'busy' } };
  assert.deepEqual(keptHolding(known, problem), { kind: 'known', shares: 12n, approved: true, old: true });
  const newer = { kind: 'known', shares: 7n, approved: true, old: false };
  assert.equal(keptHolding(known, newer), newer);
  assert.equal(keptHolding({ ...known, old: true }, newer), newer, 'the next good reading takes the mark away');
  assert.equal(keptHolding({ kind: 'reading' }, problem), problem);
  assert.equal(keptHolding(problem, { kind: 'problem', problem: { ok: false, reason: 'unreachable' } }).problem.reason, 'unreachable');
});

test('the wallet’s own address is for the manager’s value before the publish, and never sends the manager to somebody else', () => {
  const shown = statementView(true, card());
  assert.equal(addressUse(statementView(false, null), HOLDER), 'for-owner');
  assert.equal(addressUse(statementView(false, null), MANAGER), 'for-owner');
  assert.equal(addressUse(shown, HOLDER), 'for-approval');
  assert.equal(addressUse(shown, MANAGER), 'for-manager', 'the manager approves its own wallet');
  // Until the fund is read, nobody knows whose wallet the manager's is.
  for (const view of [statementView(true, null), statementView(true, { ok: false, reason: 'contract-not-found' }), statementView(true, { ok: false, reason: 'busy' })]) {
    assert.equal(addressUse(view, MANAGER), 'for-approval', view.kind);
  }
});

test('only the fund manager’s own wallet is the manager', () => {
  assert.equal(isManager(fund(), MANAGER), true);
  assert.equal(isManager(fund(), HOLDER), false);
  assert.equal(isManager(fund(), ''), false);
  assert.equal(isManager(fund({ manager: HOLDER }), MANAGER), false);
});

test('the send form is drawn only where a send can go through, and says why it rests otherwise', () => {
  assert.equal(sendView(fund(), { shares: 1n, approved: true }), 'form', 'one share is enough to send');
  assert.equal(sendView(fund(), { shares: 0n, approved: true }), 'no-shares', 'no share, nothing to send');
  assert.equal(sendView(fund(), { shares: 5n, approved: false }), 'not-approved', 'a removed wallet keeps its shares and cannot send');
  assert.equal(sendView(fund({ paused: true }), { shares: 5n, approved: true }), 'paused');
  // A wallet that is not approved hears that first: nothing else matters until the manager approves it.
  assert.equal(sendView(fund({ paused: true }), { shares: 0n, approved: false }), 'not-approved');
  assert.equal(sendView(fund({ paused: true }), { shares: 0n, approved: true }), 'no-shares');
});

test('the issue form is drawn only while shares are left to issue and nothing is paused', () => {
  assert.equal(issueView(fund({ issued: 999n })), 'form', 'one share left can still be issued');
  assert.equal(issueView(fund({ issued: 1000n })), 'all-issued', 'at the limit nothing can be issued');
  assert.equal(issueView(fund({ paused: true })), 'paused');
  assert.equal(issueView(fund({ issued: 1000n, paused: true })), 'all-issued', 'a resume would not help: the limit comes first');
});

/* ------------------------------------------------------------------------ */
/* Shares as typed and as shown                                             */
/* ------------------------------------------------------------------------ */

test('typed shares are whole numbers from 1, read exactly', () => {
  assert.deepEqual(readSharesText('1'), { ok: true, shares: 1n }, 'the smallest send');
  assert.deepEqual(readSharesText(' 250 '), { ok: true, shares: 250n }, 'spaces around it are ignored');
  assert.deepEqual(readSharesText('007'), { ok: true, shares: 7n }, 'zeros in front are ignored');
  assert.deepEqual(readSharesText('0'), { ok: false, problem: 'below-one' });
  assert.deepEqual(readSharesText('000'), { ok: false, problem: 'below-one' });
  assert.deepEqual(readSharesText('-5'), { ok: false, problem: 'below-one' });
  assert.deepEqual(readSharesText('−5'), { ok: false, problem: 'below-one' }, 'a copied minus sign');
  assert.deepEqual(readSharesText(''), { ok: false, problem: 'empty' });
  assert.deepEqual(readSharesText('   '), { ok: false, problem: 'empty' });
  for (const typed of ['1.000', '1,000', '12.5', '12,5', '1 000', '+5', '5e3', 'ten', '٥']) {
    assert.deepEqual(readSharesText(typed), { ok: false, problem: 'not-whole' }, typed);
  }
});

test('typed shares stop at the largest number the contract can count', () => {
  const most = MOST_SHARES.toString();
  assert.deepEqual(readSharesText(most), { ok: true, shares: MOST_SHARES }, 'exactly the most');
  assert.deepEqual(readSharesText((MOST_SHARES - 1n).toString()), { ok: true, shares: MOST_SHARES - 1n }, 'one under');
  assert.deepEqual(readSharesText((MOST_SHARES + 1n).toString()), { ok: false, problem: 'too-large' }, 'one over, with as many digits');
  assert.deepEqual(readSharesText(`${most}0`), { ok: false, problem: 'too-large' }, 'one digit longer');
  assert.deepEqual(readSharesText(`0${most}`), { ok: true, shares: MOST_SHARES }, 'a zero in front does not make it longer');
});

test('each reason typed shares cannot be used has its own words, in English and in Turkish', () => {
  for (const locale of LANGUAGES) {
    const words = ['empty', 'not-whole', 'below-one', 'too-large'].map((problem) => sharesTextProblemWords(problem, locale));
    assert.equal(new Set(words).size, 4, `${locale}: two reasons share one sentence`);
    for (const sentence of words) assert.ok(!sentence.startsWith('fund.'), `${locale}: a bare key reached the page`);
  }
  assert.notEqual(sharesTextProblemWords('empty', 'en'), sharesTextProblemWords('empty', 'tr'));
});

test('shares are shown with the reader’s own grouping, and one share is one share', () => {
  assert.equal(sharesNumber(1250n, 'en'), '1,250');
  assert.equal(sharesNumber(1250n, 'tr'), '1.250');
  assert.equal(sharesNumber(0n, 'en'), '0');
  assert.equal(sharesWords(1n, 'en'), '1 share');
  assert.equal(sharesWords(2n, 'en'), '2 shares');
  assert.equal(sharesWords(0n, 'en'), '0 shares');
  assert.equal(sharesWords(1000000n, 'en'), '1,000,000 shares');
  assert.equal(sharesWords(1n, 'tr'), '1 pay');
  assert.equal(sharesWords(1000000n, 'tr'), '1.000.000 pay');
  // No ordinary number holds this many; whole numbers do, to the last digit.
  assert.equal(sharesWords(MOST_SHARES, 'en'), '170,141,183,460,469,231,731,687,303,715,884,105,727 shares');
});

/* ------------------------------------------------------------------------ */
/* The contract's refusals, each in its own words                           */
/* ------------------------------------------------------------------------ */

/** Each refusal a change can meet, the change it was met on, and the key of its words. */
const REFUSALS = [
  { code: SHARES_REFUSALS.notEnoughShares, change: 'send', key: 'fund.refusedNotEnough' },
  { code: SHARES_REFUSALS.senderNotApproved, change: 'send', key: 'fund.refusedSenderNotApproved' },
  { code: SHARES_REFUSALS.receiverNotApproved, change: 'send', key: 'fund.refusedReceiverNotApproved' },
  { code: SHARES_REFUSALS.receiverNotApproved, change: 'issue', key: 'fund.refusedIssueNotApproved' },
  { code: SHARES_REFUSALS.pastTheLimit, change: 'issue', key: 'fund.refusedPastLimit' },
  { code: SHARES_REFUSALS.sumTooLarge, change: 'issue', key: 'fund.refusedPastLimit' },
  { code: SHARES_REFUSALS.amountNotPositive, change: 'send', key: 'fund.sharesAtLeastOne' },
  { code: SHARES_REFUSALS.amountNotPositive, change: 'issue', key: 'fund.sharesAtLeastOne' },
  { code: SHARES_REFUSALS.paused, change: 'send', key: 'fund.refusedPaused' },
  { code: SHARES_REFUSALS.paused, change: 'issue', key: 'fund.refusedPaused' },
  { code: SHARES_REFUSALS.paused, change: 'pause', key: 'fund.refusedAlreadyPaused' },
  { code: SHARES_REFUSALS.notPaused, change: 'resume', key: 'fund.refusedNotPaused' },
];

test('each refusal number of the contract reads in its own words, in English and in Turkish', () => {
  // Every number the library names is covered here: a new one fails this until it has words.
  assert.deepEqual([...new Set(REFUSALS.map((refusal) => refusal.code))].sort(), Object.values(SHARES_REFUSALS).sort());
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    for (const { code, change, key } of REFUSALS) {
      const words = shareProblemWords({ reason: 'call-refused', code }, change, locale);
      assert.equal(words, t(key, locale), `${locale} ${code} on ${change}`);
      assert.notEqual(words, key, `${locale} ${key} has no words`);
      assert.notEqual(words, general, `${locale} ${code} on ${change} reads as the general refusal`);
    }
    const sentences = new Set(REFUSALS.map(({ key }) => t(key, locale)));
    assert.equal(sentences.size, new Set(REFUSALS.map(({ key }) => key)).size, `${locale}: two refusals share one sentence`);
  }
});

test('one number means two things, and the change that was tried tells them apart', () => {
  for (const locale of LANGUAGES) {
    const toReceiver = shareProblemWords({ reason: 'call-refused', code: 904 }, 'send', locale);
    const toIssue = shareProblemWords({ reason: 'call-refused', code: 904 }, 'issue', locale);
    assert.notEqual(toReceiver, toIssue, locale);
    const duringPause = shareProblemWords({ reason: 'call-refused', code: 1000 }, 'send', locale);
    const secondPause = shareProblemWords({ reason: 'call-refused', code: 1000 }, 'pause', locale);
    assert.notEqual(duringPause, secondPause, locale);
  }
});

test('an issue past the limit says how many shares are left, when the page knows', () => {
  for (const locale of LANGUAGES) {
    const words = shareProblemWords({ reason: 'call-refused', code: 106 }, 'issue', locale, 750n);
    assert.equal(words, t('fund.refusedPastLimitLeft', locale, { left: sharesWords(750n, locale) }));
    assert.ok(words.includes(sharesNumber(750n, locale)), locale);
    assert.ok(!words.includes('{'), `${locale}: a value was not filled in`);
    assert.ok(shareProblemWords({ reason: 'call-refused', code: 106 }, 'issue', locale, 1n).includes(sharesWords(1n, locale)), 'one share left');
  }
});

test('a refusal number the page does not know, and a refusal with no number, read as the kit’s general refusal', () => {
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    assert.equal(shareProblemWords({ reason: 'call-refused', code: 7 }, 'send', locale), general);
    assert.equal(shareProblemWords({ reason: 'call-refused', code: 901 }, 'issue', locale), general, 'a publish bound never reaches a page');
    assert.equal(shareProblemWords({ reason: 'call-refused' }, 'send', locale), general);
    assert.equal(shareProblemWords({ reason: 'call-refused', code: 99 }, null, locale), general);
    // One under and one over a known number are not that number.
    assert.equal(shareProblemWords({ reason: 'call-refused', code: 903 }, 'send', locale), general);
    assert.equal(shareProblemWords({ reason: 'call-refused', code: 905 }, 'send', locale), general);
  }
});

test('every other reason reads in the kit’s own words, never as a refusal of the contract', () => {
  for (const locale of LANGUAGES) {
    for (const reason of STELLAR_PROBLEMS) {
      if (reason === 'call-refused') continue;
      // A number beside another reason is ignored: only a refusal carries one.
      assert.equal(shareProblemWords({ reason, code: 904 }, 'send', locale), problemWords(reason, locale), `${locale} ${reason}`);
    }
  }
});

/* ------------------------------------------------------------------------ */
/* The app's words                                                          */
/* ------------------------------------------------------------------------ */

const FUND_KEYS = Object.keys(MESSAGES.en).filter((key) => key.startsWith('fund.'));
/** The labels of the contract's four values, in the order of the values file. */
const VALUE_LABEL_KEYS = ['fund.labelOwner', 'fund.labelName', 'fund.labelSymbol', 'fund.labelLimit'];

/** The names a written line asks to be handed. */
function valueNamesIn(written) {
  return [...written.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

test('every word of the app is written in Turkish too, and asks for the same values in both languages', () => {
  assert.ok(FUND_KEYS.length > 50, 'the app’s words are missing, so nothing here was measured');
  // No line reads the same in both languages, the example's name and short symbol too. The one exception is the
  // four labels of the contract's values: Tellop's Stellar page draws them the same in every language.
  for (const key of ['app.title', ...FUND_KEYS]) {
    const en = MESSAGES.en[key];
    const tr = MESSAGES.tr[key];
    assert.equal(typeof tr, 'string', `Turkish has no words for ${key}`);
    assert.ok(tr.trim().length > 0, `the Turkish words for ${key} are empty`);
    if (VALUE_LABEL_KEYS.includes(key)) assert.equal(tr, en, `${key} is a label on Tellop’s Stellar page, the same in every language`);
    else assert.notEqual(tr, en, `${key} reads the same in Turkish as in English`);
    assert.deepEqual(valueNamesIn(tr), valueNamesIn(en), `${key} asks for other values in Turkish`);
  }
});

/**
 * The label Tellop's Stellar page draws for a contract's value, made from the
 * value's name: each `_` becomes a space and the first letter a capital. This
 * is a copy of Tellop's rule, kept here because the app cannot read Tellop's
 * own code; the publish guide must name each value as the person finds it.
 */
function labelOnTellopsPage(name) {
  const words = name.replace(/_+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

test('the publish guide’s four labels are the ones Tellop’s Stellar page draws for the contract’s four values', () => {
  const values = JSON.parse(readFileSync(new URL('../stellar/contracts/shares.values.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(values), ['owner', 'share_name', 'share_symbol', 'share_limit'], 'the values file names the contract’s four values');
  assert.deepEqual(Object.keys(values).map(labelOnTellopsPage), ['Owner', 'Share name', 'Share symbol', 'Share limit']);
  for (const locale of LANGUAGES) {
    assert.deepEqual(
      VALUE_LABEL_KEYS.map((key) => t(key, locale)),
      Object.keys(values).map(labelOnTellopsPage),
      `${locale}: a label differs from the one on Tellop’s Stellar page`,
    );
    // The line that sends the person to the manager's value names it by that label.
    assert.ok(t('fund.addressForOwner', locale).includes(`“${t('fund.labelOwner', locale)}”`), locale);
    // A value's name as the code writes it is not a word for a person.
    for (const key of FUND_KEYS) assert.doesNotMatch(MESSAGES[locale][key], /\b(?:owner|share_name|share_symbol|share_limit)\b/, `${locale} ${key}`);
  }
});

/**
 * Words the store keeps out of a Stellar app, beside the kit's own list
 * (`tests/stellar-words.test.mjs`): the network's machinery, "token" for a
 * share, anything that says a contract was looked over or can be trusted, the
 * main network, and a real currency's name or sign.
 */
const KEPT_OUT = [
  /\btokens?\b/i,
  /\bhash(?:es)?\b/i,
  /\bxdr\b/i,
  /\bsmart contract\b/i,
  /ak\u0131ll\u0131 s\u00f6zle\u015fme/i,
  /\b(?:soroban|stroops?|lumens?|wasm|keypair|horizon|friendbot)\b/i,
  /\b(?:audit\w*|reviewed|verified|certified|safe|secure\w*|trusted)\b/i,
  // Turkish endings follow the stem, so these stand without a closing word edge.
  /\b(?:denetle|denetim|g\u00fcvenli|g\u00fcvenilir|do\u011frulan)/i,
  /\b(?:main ?net|main network|public network)\b/i,
  /ana a\u011f/i,
  /[$\u20ac\u00a3\u20ba\u00a5]|\b(?:usd|eur|dollars?|euros?|lira|dolar)/i,
];

test('no word of the app is one the store keeps out of a Stellar app, in either language', () => {
  const found = [];
  for (const locale of LANGUAGES) {
    for (const key of ['app.title', ...FUND_KEYS]) {
      for (const shape of KEPT_OUT) {
        if (shape.test(MESSAGES[locale][key])) found.push(`${locale} ${key}: ${shape}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test('the word check does catch a word it keeps out', () => {
  // Without this, a check that could never fire would pass as well as one that works.
  const caught = (sentence) => KEPT_OUT.some((shape) => shape.test(sentence));
  for (const sentence of ['Send 5 tokens.', 'This contract was audited.', 'It is safe to use.', 'Worth $5.', 'Bu sözleşme güvenlidir.', 'Use the main network.']) {
    assert.ok(caught(sentence), sentence);
  }
  assert.ok(!caught('Send 5 shares to an approved wallet.'));
  assert.ok(!caught('A wallet needs a little test XLM for the network’s small fee.'));
});
