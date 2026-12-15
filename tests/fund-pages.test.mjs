/**
 * The Fund Shares page drawn by React itself, on the server, from the real
 * components and the real locale files, in English and in Turkish: the first
 * page before and after the fund is published, the fund's statement in each of
 * its states, the wallet card in each of its states, and the holder's and the
 * manager's views.
 *
 * Held here: before the fund is published the page says what the app is,
 * shows an example register that asks the network for nothing beside the
 * wallet and how it works, and says what goes into each of the contract's
 * values; a published fund's first paint only reads; a fund
 * gone from a cleared test network says how to bring it back; inside Tellop's
 * preview the wallet card shows the hint and no button to connect; a form is
 * drawn only where a press can go through; every control is a kit piece; no
 * bare message key reaches the page; no Stellar Expert link is drawn on a
 * first paint; and nothing is written to the console or asked of the network
 * while any of it draws.
 *
 * The `.tsx` and `.jsx` files are turned into plain JavaScript here with
 * Next's own compiler, as `tests/chart.test.mjs` does. Nothing reaches the
 * network, and the only files written are in the system's temporary folder.
 *
 * The first page takes the project's language (`getLocale()`). It draws here
 * in a language this file pins, English and then Turkish, never the one in
 * `lib/i18n/language.json`: Tellop writes "tr" there for a person who reads
 * Turkish, and `tests/i18n.test.mjs` rewrites the file for a moment while the
 * other test files run beside it.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CONTRACT_ID, FRIEND, WALLET, captureConsole, installFakeNetwork } from './fixtures/stellar/fake-network.mjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const swc = require('next/dist/build/swc/index.js');
await swc.loadBindings();

/** The project's language as `lib/i18n/index.js` reads it, in this file only: `inLanguage` sets it; English otherwise. */
const PINNED_LANGUAGE = `data:text/javascript,${encodeURIComponent(
  `export { readWords } from ${JSON.stringify(new URL('../lib/i18n/language.node.js', import.meta.url).href)};
   export function readLanguage() { return JSON.stringify({ language: globalThis.fundSharesTestLanguage ?? 'en' }); }`,
)}`;

/** Runs `work` with the project's language pinned to `locale`. */
async function inLanguage(locale, work) {
  globalThis.fundSharesTestLanguage = locale;
  try {
    return await work();
  } finally {
    delete globalThis.fundSharesTestLanguage;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '#project-language') return { url: PINNED_LANGUAGE, shortCircuit: true };
    // `@/` is the app's own folder; the kit's pieces are `.jsx`, its plain modules `.js`.
    if (specifier.startsWith('@/')) {
      for (const ending of ['.jsx', '.js', '/index.js']) {
        const candidate = new URL(`${specifier.slice(2)}${ending}`, root);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const typed = url.endsWith('.tsx');
    if (!typed && !url.endsWith('.jsx')) return nextLoad(url, context);
    const { code } = swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
      filename: fileURLToPath(url),
      jsc: {
        parser: typed ? { syntax: 'typescript', tsx: true } : { syntax: 'ecmascript', jsx: true },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'es6' },
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const { default: Page } = await import('../app/page.tsx');
const { FundArea } = await import('../app/fund-area.tsx');
const { FundDesk } = await import('../app/fund-desk.tsx');
const { FundStatement } = await import('../app/fund-statement.tsx');
const { HolderPart } = await import('../app/holder-part.tsx');
const { ManagerPart } = await import('../app/manager-part.tsx');
const { PublishGuide } = await import('../app/publish-guide.tsx');
const { OutcomeLine } = await import('../app/outcome-line.tsx');
const { WaitButton } = await import('../app/wait-button.tsx');
const { WalletCardView } = await import('../app/wallet-card.tsx');
const { statementView } = await import('../app/fund-view.ts');
const { shareProblemWords, sharesNumber, sharesWords } = await import('../app/share-text.ts');
const { problemWords } = await import('../app/stellar-problems.ts');
const { MESSAGES, getLocale, t } = await import('../lib/i18n/index.js');

const LANGUAGES = ['en', 'tr'];
const MANAGER = WALLET.publicKey();
const HOLDER = FRIEND.publicKey();
const SHORT_MANAGER = `${MANAGER.slice(0, 4)}…${MANAGER.slice(-4)}`;

/** Draws `element` with the network and the console watched: neither may be touched. */
function draw(element) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    return renderToString(element);
  } finally {
    quiet.restore();
    network.restore();
    assert.deepEqual(quiet.seen, [], 'something was written to the console');
    assert.deepEqual(network.requests, [], 'the network was asked something');
  }
}

/** HTML text with its tags and entities taken out, for looking for words. */
function text(html) {
  return html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, '\'')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/** Whether the page's words hold the words of `key`, in `locale`. */
function says(html, key, locale, values) {
  return text(html).includes(text(t(key, locale, values)));
}

/** Message keys that reached the page as they are, because no word was found for them. */
function bareKeys(html) {
  return Object.keys(MESSAGES.en).filter((key) => html.includes(key));
}

/** A plain control where the kit has a piece: every kit piece carries `data-slot`. */
function plainControls(html) {
  return [...html.matchAll(/<(?:button|input|select|textarea)\b[^>]*>/g)].map((match) => match[0]).filter((tag) => !/data-slot=/.test(tag));
}

/** Every button on the page with its words, and whether it rests. */
function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    words: text(match[2]).trim(),
    resting: /\bdisabled=""/.test(match[1]),
  }));
}

/** The words on the page's buttons, in order. */
function buttonWords(html) {
  return buttons(html).map((button) => button.words);
}

/** What holds for every drawing: words for every key, kit pieces only, and no link out on a first paint. */
function assertClean(html, label) {
  assert.deepEqual(bareKeys(html), [], `${label}: a bare message key reached the page`);
  assert.deepEqual(plainControls(html), [], `${label}: a plain control`);
  assert.ok(!html.includes('stellar.expert'), `${label}: a Stellar Expert link on a first paint`);
}

/** A fund as `readShareCard` answers it. */
function card(over = {}) {
  return { ok: true, name: 'Harbour Fund Share', symbol: 'HFS', limit: 1000n, issued: 250n, paused: false, manager: MANAGER, ...over };
}

function shown(over = {}) {
  return statementView(true, card(over));
}

const NOTHING = () => {};

/** The page's "Check again" at rest, as the parts are handed it. */
const CHECK = Object.freeze({ onCheck: NOTHING, checking: false, asked: 0 });

/** The "Check again" button at rest, in `locale`. */
function checkAgain(locale, resting = false) {
  return { words: t('wallet.checkAgain', locale), resting };
}

/* ------------------------------------------------------------------------ */
/* The first page                                                           */
/* ------------------------------------------------------------------------ */

const startedIn = process.cwd();
const scratch = mkdtempSync(path.join(tmpdir(), 'fund-shares-pages-'));
after(() => {
  process.chdir(startedIn);
  rmSync(scratch, { recursive: true, force: true });
});

/** A project folder in the temporary folder: with the fund's publish record when `published`, without it otherwise. */
function projectFolder(name, published) {
  const folder = path.join(scratch, name);
  mkdirSync(path.join(folder, 'stellar', 'contracts'), { recursive: true });
  if (published) {
    writeFileSync(
      path.join(folder, 'stellar', 'contracts', 'shares.json'),
      JSON.stringify({ contractId: CONTRACT_ID, publishedAt: '2026-01-05T10:00:00Z', wasmSha256: 'ab'.repeat(32), checked: false }),
    );
  }
  return folder;
}

/** The first page as its server draws it, run from `folder`, in `locale`. */
async function firstPage(folder, locale) {
  process.chdir(folder);
  try {
    return await inLanguage(locale, async () => draw(await Page()));
  } finally {
    process.chdir(startedIn);
  }
}

test('the pinned language is the one the page reads, whatever language.json holds', async () => {
  assert.equal(getLocale(), 'en');
  assert.equal(await inLanguage('tr', () => getLocale()), 'tr');
  assert.equal(getLocale(), 'en');
});

test('before the fund is published, the first page explains the app and shows an example that needs no network', async () => {
  const folder = projectFolder('not-published', false);
  for (const locale of LANGUAGES) {
    const html = await firstPage(folder, locale);
    assert.match(html, /^<main\b[^>]*data-tellop-app-marker="ok"/, 'the marker is on the outermost element');

    // What the app is, then the register beside the wallet and how it works (with what it shows about Stellar), then how to publish.
    for (const key of ['app.title', 'stellar.testNetwork', 'fund.lead', 'fund.noValue', 'fund.howTitle', 'fund.about']) assert.ok(says(html, key, locale), `${locale} ${key}`);
    // The way on from the first screen: one link inside the page, in the letterhead, to the part that says how to publish.
    const guideLinks = [...html.matchAll(/<a\b[^>]*href="#([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => [match[1], text(match[2]).trim()]);
    assert.deepEqual(guideLinks.map(([, said]) => said), [t('fund.guideLink', locale)], `${locale}: the links inside the page`);
    assert.match(html, new RegExp(`<section\\b[^>]*class="fund-guide"[^>]*id="${guideLinks[0][0]}"`), `${locale}: the link leads to the publish guide`);
    assert.ok(html.indexOf('href="#') < html.indexOf('data-statement='), `${locale}: the link stands in the letterhead, before the register`);
    for (const key of ['fund.stepPublish', 'fund.stepApprove', 'fund.stepIssue', 'fund.stepSend', 'fund.stepPause']) assert.ok(says(html, key, locale), `${locale} ${key}`);
    const words = text(html);
    // Each part is looked for after the one before it: a short title's words can also stand inside a sentence above it.
    let place = 0;
    for (const key of ['fund.lead', 'fund.noValue', 'fund.statementTitle', 'wallet.title', 'fund.howTitle', 'fund.stepPublish', 'fund.stepPause', 'fund.about', 'fund.guideTitle']) {
      const found = words.indexOf(text(t(key, locale)), place);
      assert.ok(found >= place, `${locale}: ${key} is missing, or stands before the part it follows`);
      place = found + 1;
    }

    // The example register: stamped as an example, with its figures in the reader's own grouping and a ledger of example wallets.
    assert.match(html, /data-statement="not-published"/);
    for (const key of ['fund.exampleStamp', 'fund.exampleNote', 'fund.exampleName', 'fund.exampleSymbol', 'fund.exampleHoldersTitle', 'fund.exampleRefused', 'fund.ledgerWallet', 'fund.ledgerApproval', 'fund.ledgerHolds']) {
      assert.ok(says(html, key, locale), `${locale} ${key}`);
    }
    for (const figure of [1000000n, 250000n, 750000n]) assert.ok(words.includes(sharesWords(figure, locale)), `${locale} ${figure}`);
    // The ledger's last column holds the count alone, under a head that names the unit.
    const counts = [...html.matchAll(/<td\b[^>]*class="[^"]*\bstatement-ledger-count\b[^"]*"[^>]*>([^<]*)<\/td>/g)].map((match) => match[1]);
    assert.deepEqual(counts, [180000n, 70000n, 0n].map((figure) => sharesNumber(figure, locale)), `${locale}: the example wallets' shares`);
    assert.match(html, new RegExp(`<th\\b[^>]*class="[^"]*\\bstatement-ledger-count\\b[^"]*"[^>]*>${t('fund.ledgerHolds', locale)}</th>`), `${locale}: the column's head names the unit`);
    assert.ok(words.includes(locale === 'tr' ? '%25' : '25%'), `${locale}: the issued part of the limit`);
    assert.ok(says(html, 'fund.approvedYes', locale) && says(html, 'fund.approvedNo', locale));

    // What goes into each value, under the value's own name, and the buttons by the words on them.
    for (const key of ['fund.guideKicker', 'fund.guideIntro', 'fund.guideAccount', 'fund.guideValues', 'fund.guideValuesTitle', 'fund.guidePublish', 'fund.guideOpen', 'fund.guideFixed']) {
      assert.ok(says(html, key, locale), `${locale} ${key}`);
    }
    for (const [label, key] of [['Owner', 'fund.valueOwner'], ['Share name', 'fund.valueName'], ['Share symbol', 'fund.valueSymbol'], ['Share limit', 'fund.valueLimit']]) {
      assert.ok(html.includes(`<dt>${label}</dt>`), `${locale}: the value ${label}, under the label Tellop’s Stellar page draws`);
      assert.ok(says(html, key, locale), `${locale} ${key}`);
    }

    // The wallet card's first paint only looks for the wallet: the same on the server as in the browser.
    assert.ok(says(html, 'wallet.checking', locale) && says(html, 'fund.walletIntro', locale));
    assert.ok(!says(html, 'fund.reading', locale), `${locale}: nothing is read before the fund is published`);
    assert.deepEqual(buttons(html), [], `${locale}: no button before the wallet is found`);
    assertClean(html, locale);
  }
});

test('the first page says in plain words that the shares are an example with no value, in both languages', async () => {
  const folder = projectFolder('no-value', false);
  assert.match(text(await firstPage(folder, 'en')), /These shares are an example\. They have no value/);
  assert.match(text(await firstPage(folder, 'tr')), /Bu paylar yalnızca bir örnektir\. Hiçbir değerleri yoktur/);
});

test('once the fund is published, the first page reads the fund and draws no example and no publish guide', async () => {
  const folder = projectFolder('published', true);
  for (const locale of LANGUAGES) {
    const html = await firstPage(folder, locale);
    assert.match(html, /^<main\b[^>]*data-tellop-app-marker="ok"/);
    assert.match(html, /data-statement="reading"/);
    assert.ok(says(html, 'fund.reading', locale) && says(html, 'wallet.checking', locale));
    for (const key of ['fund.lead', 'fund.noValue', 'fund.howTitle', 'fund.about']) assert.ok(says(html, key, locale), `${locale} ${key}`);
    for (const key of ['fund.exampleStamp', 'fund.exampleNote', 'fund.guideTitle', 'fund.guideLink', 'fund.valueOwner']) assert.ok(!says(html, key, locale), `${locale} ${key}`);
    assert.doesNotMatch(html, /href="#/, `${locale}: no link to a guide that is not drawn`);
    assert.ok(!html.includes(CONTRACT_ID), 'the fund’s address is not printed on the page');
    assertClean(html, locale);
  }
});

test('the first page has one main heading, and every part under it has a heading of its own', async () => {
  const headings = (html) => [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((match) => [Number(match[1]), text(match[2]).trim()]);
  for (const locale of LANGUAGES) {
    const found = headings(await firstPage(projectFolder('headings', false), locale));
    assert.deepEqual(found.filter(([level]) => level === 1), [[1, t('app.title', locale)]], locale);
    assert.equal(found[0][0], 1, `${locale}: the page's name comes first`);
    const seconds = found.filter(([level]) => level === 2).map(([, words]) => words);
    assert.equal(seconds.length, 4, `${locale}: the register, the wallet, how it works, how to publish`);
    assert.ok(seconds[0].startsWith(t('fund.exampleName', locale)), `${locale}: ${seconds[0]}`);
    assert.deepEqual(seconds.slice(1), ['wallet.title', 'fund.howTitle', 'fund.guideTitle'].map((key) => t(key, locale)), locale);
    // No level is skipped on the way down.
    for (let index = 1; index < found.length; index += 1) assert.ok(found[index][0] <= found[index - 1][0] + 1, `${locale}: ${found[index][1]}`);
  }
});

test('a publish record that is not one leaves the page at "not published"', async () => {
  const folder = projectFolder('broken-record', false);
  writeFileSync(path.join(folder, 'stellar', 'contracts', 'shares.json'), '{"contractId":"not an address"}');
  const html = await firstPage(folder, 'en');
  assert.match(html, /data-statement="not-published"/);
  assert.ok(says(html, 'fund.guideTitle', 'en'));
});

test('the publish guide names each button by its words and never asks for the test XLM’s own address', () => {
  for (const locale of LANGUAGES) {
    const html = draw(createElement(PublishGuide, { locale }));
    const words = text(html);
    const buttonNames = locale === 'tr'
      ? ['“Test hesabını oluştur”', '“Sözleşmeyi test ağında yayımla”', '“Tarayıcıda aç”']
      : ['“Create my test account”', '“Publish my app’s contract to the test network”', '“Open in your browser”'];
    for (const name of buttonNames) assert.ok(words.includes(name), `${locale} ${name}`);
    assert.equal((html.match(/<dt>/g) ?? []).length, 4, 'four values, no more');
    assert.deepEqual(
      [...html.matchAll(/<dt>([^<]*)<\/dt>/g)].map((match) => match[1]),
      ['fund.labelOwner', 'fund.labelName', 'fund.labelSymbol', 'fund.labelLimit'].map((key) => t(key, locale)),
      `${locale}: each label comes from the locale files`,
    );
    // A value's name as the code writes it is not a word for a person, and nothing is drawn as code.
    assert.doesNotMatch(html, /<code\b/, locale);
    for (const name of ['owner', 'share_name', 'share_symbol', 'share_limit']) assert.ok(!new RegExp(`\\b${name}\\b`).test(words), `${locale}: ${name}`);
    assert.doesNotMatch(html, /\bC[A-Z2-7]{55}\b/, 'no contract address is shown: no value takes one');
    assertClean(html, locale);
  }
});

/* ------------------------------------------------------------------------ */
/* The statement                                                            */
/* ------------------------------------------------------------------------ */

function statement(view, locale, check = CHECK) {
  return draw(createElement(FundStatement, { view, locale, onReadAgain: NOTHING, check }));
}

test('a published fund’s statement shows its name, its figures, open movements and the manager', () => {
  for (const locale of LANGUAGES) {
    const html = statement(shown(), locale);
    const words = text(html);
    assert.match(html, /data-statement="shown"/);
    for (const part of ['Harbour Fund Share', 'HFS', sharesWords(1000n, locale), sharesWords(250n, locale), sharesWords(750n, locale), SHORT_MANAGER]) {
      assert.ok(words.includes(part), `${locale} ${part}`);
    }
    assert.ok(html.includes(`title="${MANAGER}"`), 'the whole address is there for a pointer');
    for (const key of ['fund.lineLimit', 'fund.lineIssued', 'fund.lineLeft', 'fund.lineMovements', 'fund.lineManager', 'fund.movementsOpen', 'fund.barLabel']) {
      assert.ok(says(html, key, locale), `${locale} ${key}`);
    }
    assert.ok(words.includes(locale === 'tr' ? '%25' : '25%'));
    for (const key of ['fund.exampleStamp', 'fund.exampleNote', 'fund.pausedNotice', 'fund.movementsPaused', 'fund.mayBeOld']) assert.ok(!says(html, key, locale), `${locale} ${key}`);
    // Other wallets change a fund: one press reads it again.
    assert.deepEqual(buttons(html), [checkAgain(locale)]);
    assertClean(html, locale);
  }
});

test('a shown fund is read again on a press: the button says so while it reads, and old figures are marked', () => {
  for (const locale of LANGUAGES) {
    const checking = statement(shown(), locale, { ...CHECK, checking: true });
    assert.deepEqual(buttons(checking), [{ words: t('fund.checking', locale), resting: true }], locale);
    // The reading again failed: the figures stay, with a line that says they may be out of date.
    const old = statement(statementView(true, card(), true), locale);
    assert.ok(says(old, 'fund.mayBeOld', locale) && text(old).includes(sharesWords(250n, locale)), locale);
    assert.deepEqual(buttons(old), [checkAgain(locale)]);
    assertClean(old, locale);
    // The example is not read from anywhere, so it has no such press.
    assert.deepEqual(buttons(statement(statementView(false, null), locale)), []);
  }
});

test('a paused fund’s statement says so, in words the reader cannot miss', () => {
  for (const locale of LANGUAGES) {
    const html = statement(shown({ paused: true }), locale);
    assert.ok(says(html, 'fund.movementsPaused', locale) && says(html, 'fund.pausedNotice', locale), locale);
    assert.ok(!says(html, 'fund.movementsOpen', locale), locale);
  }
});

test('the "Paused" seal lies across the register only while the fund is paused, and a screen reader reads the badge and the notice, not the seal', () => {
  for (const locale of LANGUAGES) {
    const paused = statement(shown({ paused: true }), locale);
    assert.match(paused, /<section\b[^>]*data-paused=""/, locale);
    const seal = paused.match(/<div aria-hidden="true" class="statement-seal-band">([\s\S]*?)<\/div>/);
    assert.ok(seal !== null && text(seal[1]).trim() === t('fund.movementsPaused', locale), `${locale}: the seal carries the word, hidden from a screen reader`);
    // Without the seal, the words are still all there: the badge, the line and the notice.
    const read = text(paused.replace(seal[0], ''));
    assert.ok(read.split(t('fund.movementsPaused', locale)).length >= 3 && read.includes(text(t('fund.pausedNotice', locale))), locale);
    for (const html of [statement(shown(), locale), statement(statementView(false, null), locale), statement(statementView(true, null), locale)]) {
      assert.doesNotMatch(html, /statement-seal|data-paused/, `${locale}: a seal on a fund that is not paused`);
    }
  }
});

test('a fund with every share issued shows nothing left, and one with none issued shows everything left', () => {
  for (const locale of LANGUAGES) {
    const full = text(statement(shown({ issued: 1000n }), locale));
    assert.ok(full.includes(sharesWords(0n, locale)) && full.includes(locale === 'tr' ? '%100' : '100%'), locale);
    const empty = text(statement(shown({ issued: 0n }), locale));
    assert.ok(empty.includes(sharesWords(1000n, locale)) && empty.includes(locale === 'tr' ? '%0' : '0%'), locale);
    // One share of a large limit is not shown as nothing issued.
    const first = text(statement(shown({ limit: 1000000n, issued: 1n }), locale));
    assert.ok(first.includes(locale === 'tr' ? '%0,01' : '0.01%'), `${locale}: ${first}`);
  }
});

test('an empty register says what comes next, and only while no share is issued', () => {
  for (const locale of LANGUAGES) {
    assert.ok(says(statement(shown({ issued: 0n }), locale), 'fund.noneIssued', locale), locale);
    assert.ok(says(statement(shown({ issued: 0n, paused: true }), locale), 'fund.noneIssued', locale), `${locale}: paused`);
    for (const html of [statement(shown({ issued: 1n }), locale), statement(shown({ issued: 1000n }), locale), statement(statementView(false, null), locale), statement(statementView(true, null), locale)]) {
      assert.ok(!says(html, 'fund.noneIssued', locale), locale);
    }
  }
});

test('a fund gone from a cleared test network is told as an ordinary state, with how to bring it back', () => {
  for (const locale of LANGUAGES) {
    const html = statement(statementView(true, { ok: false, reason: 'contract-not-found' }), locale);
    assert.match(html, /data-statement="gone"/);
    assert.ok(text(html).includes(text(problemWords('contract-not-found', locale))), locale);
    assert.ok(says(html, 'fund.goneNext', locale), locale);
    assert.doesNotMatch(html, /role="alert"/, 'a cleared network is not an error');
    assert.deepEqual(buttons(html), [{ words: t('wallet.checkAgain', locale), resting: false }]);
    assertClean(html, locale);
  }
});

test('every other reason the fund could not be read shows the kit’s words and a press to try again', () => {
  for (const locale of LANGUAGES) {
    for (const reason of ['unreachable', 'busy', 'no-such-call', 'unexpected-answer', 'contract-archived']) {
      const html = statement(statementView(true, { ok: false, reason }), locale);
      assert.match(html, /data-statement="problem"/);
      assert.ok(text(html).includes(text(problemWords(reason, locale))), `${locale} ${reason}`);
      assert.deepEqual(buttons(html), [{ words: t('wallet.tryAgain', locale), resting: false }]);
      assertClean(html, `${locale} ${reason}`);
    }
  }
});

test('a published fund’s first paint only reads and only looks for the wallet', () => {
  for (const locale of LANGUAGES) {
    const html = draw(createElement(FundArea, { contractId: CONTRACT_ID, locale }));
    assert.match(html, /data-statement="reading"/);
    assert.ok(says(html, 'fund.reading', locale) && says(html, 'wallet.checking', locale), locale);
    assert.deepEqual(buttons(html), []);
    assertClean(html, locale);
  }
});

/* ------------------------------------------------------------------------ */
/* The wallet card                                                          */
/* ------------------------------------------------------------------------ */

/** The wallet card in one state, with the app's part drawn as what it was handed. */
function walletCard(locale, wallet, balance = { kind: 'reading' }, over = {}) {
  return draw(
    createElement(
      WalletCardView,
      {
        locale,
        intro: t('fund.walletIntro', locale),
        wallet,
        balance,
        busy: false,
        connectWait: null,
        fundingWait: null,
        fundingProblem: null,
        fundingOutcome: null,
        onConnect: NOTHING,
        onGetTestMoney: NOTHING,
        onReadBalance: NOTHING,
        onBusy: NOTHING,
        onFeePaid: NOTHING,
        ...over,
      },
      (connected) => createElement('p', { 'data-handed': `${connected.address} ${connected.testMoney} ${connected.busy}` }),
    ),
  );
}

/** What the card handed the app's own part, or `null` when it drew none. */
function handed(html) {
  return html.match(/data-handed="([^"]*)"/)?.[1] ?? null;
}

test('inside Tellop’s preview the wallet card shows the one-line hint and no button to connect', () => {
  for (const locale of LANGUAGES) {
    const html = walletCard(locale, { kind: 'preview' });
    assert.ok(text(html).includes(text(problemWords('open-in-browser', locale))), locale);
    assert.deepEqual(buttons(html), []);
    assert.equal(handed(html), null);
    assertClean(html, locale);
  }
});

test('with no wallet in the browser, Connect rests and the card says where to get Varial', () => {
  for (const locale of LANGUAGES) {
    const html = walletCard(locale, { kind: 'missing' });
    assert.ok(text(html).includes(text(problemWords('wallet-missing', locale))), locale);
    assert.deepEqual(buttons(html), [{ words: t('wallet.connect', locale), resting: true }]);
    assert.ok(says(html, 'wallet.getFreighter', locale));
    // Getting Varial is a link to Varial's own site, in a new tab; it has a button's look and is not a button.
    const link = html.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/);
    assert.ok(link !== null && text(link[2]).trim() === t('wallet.getFreighter', locale), locale);
    assert.match(link[1], /href="https:\/\/varialwallet\.com\/"/);
    assert.match(link[1], /rel="noopener noreferrer"/);
    assert.match(link[1], /target="_blank"/);
    assert.equal(handed(html), null);
  }
});

test('a wallet that is here and not connected is offered Connect, and a "no" in Varial is told in words', () => {
  for (const locale of LANGUAGES) {
    const ready = walletCard(locale, { kind: 'ready', problem: null });
    assert.deepEqual(buttons(ready), [{ words: t('wallet.connect', locale), resting: false }]);
    assert.doesNotMatch(ready, /role="alert"/);
    const declined = walletCard(locale, { kind: 'ready', problem: 'declined' });
    assert.ok(text(declined).includes(text(problemWords('declined', locale))), locale);
    assert.deepEqual(buttons(declined), [{ words: t('wallet.connect', locale), resting: false }]);
    assertClean(ready, locale);
  }
});

test('while Varial is awaited the button rests, says so, and says where Varial is once it is slow', () => {
  for (const locale of LANGUAGES) {
    const waiting = walletCard(locale, { kind: 'connecting' }, undefined, { connectWait: { stage: 'connecting', slow: false } });
    assert.deepEqual(buttons(waiting), [{ words: t('wallet.connecting', locale), resting: true }]);
    assert.ok(says(waiting, 'wallet.freighterOpening', locale) && !says(waiting, 'wallet.freighterWhere', locale), locale);
    const slow = walletCard(locale, { kind: 'connecting' }, undefined, { connectWait: { stage: 'connecting', slow: true } });
    assert.ok(says(slow, 'wallet.freighterWhere', locale), locale);
  }
});

test('a wallet on another network is asked to switch to the test network, and nothing of the app is drawn', () => {
  for (const locale of LANGUAGES) {
    const html = walletCard(locale, { kind: 'wrong-network', address: HOLDER, busy: false });
    assert.ok(says(html, 'wallet.wrongNetwork', locale), locale);
    assert.ok(says(html, 'wallet.address', locale) && text(html).includes(`${HOLDER.slice(0, 4)}…${HOLDER.slice(-4)}`) && html.includes(`title="${HOLDER}"`), `${locale}: which wallet is connected`);
    assert.deepEqual(buttons(html), [{ words: t('wallet.checkAgain', locale), resting: false }]);
    assert.equal(handed(html), null);
  }
});

test('a connected wallet with no test XLM is told why it needs some and offered free test XLM', () => {
  for (const locale of LANGUAGES) {
    const html = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'not-funded' });
    assert.ok(says(html, 'fund.feeNeedsTestMoney', locale), locale);
    assert.ok(text(html).includes(t('stellar.testMoney', locale, { amount: '0' })), locale);
    assert.deepEqual(buttons(html), [{ words: t('wallet.getTestMoney', locale), resting: false }]);
    assert.equal(handed(html), `${HOLDER} none false`);
    const failed = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'not-funded' }, { fundingProblem: 'busy' });
    assert.ok(text(failed).includes(text(problemWords('busy', locale))), locale);
    const getting = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'not-funded' }, { busy: true, fundingWait: { stage: 'funding', slow: false } });
    assert.deepEqual(buttons(getting), [{ words: t('wallet.gettingTestMoney', locale), resting: true }]);
    assert.equal(handed(getting), `${HOLDER} none true`, 'the app’s part rests while test XLM is on its way');
  }
});

test('a connected wallet with test XLM shows it, and hands the app’s part a wallet that can pay the fee', () => {
  for (const locale of LANGUAGES) {
    const html = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'funded', testMoney: '10000.0000000' });
    assert.ok(text(html).includes(t('stellar.testMoney', locale, { amount: locale === 'tr' ? '10.000' : '10,000' })), locale);
    assert.ok(!says(html, 'fund.feeNeedsTestMoney', locale));
    assert.deepEqual(buttons(html), []);
    assert.equal(handed(html), `${HOLDER} some false`);
    assert.ok(html.includes(`title="${HOLDER}"`));
    assertClean(html, locale);
  }
});

test('while the wallet’s test XLM is read, or could not be read, the app’s part is told so', () => {
  for (const locale of LANGUAGES) {
    const reading = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'reading' });
    assert.ok(says(reading, 'wallet.balanceReading', locale), locale);
    assert.equal(handed(reading), `${HOLDER} reading false`);
    const problem = walletCard(locale, { kind: 'connected', address: HOLDER }, { kind: 'problem', reason: 'unreachable' });
    assert.ok(text(problem).includes(text(problemWords('unreachable', locale))), locale);
    assert.deepEqual(buttons(problem), [{ words: t('wallet.tryAgain', locale), resting: false }]);
    assert.equal(handed(problem), `${HOLDER} unknown false`);
  }
});

test('the app\u2019s part can tell the card that a change paid its fee, and the card reads that wallet\u2019s test XLM again', () => {
  const read = [];
  let handedWallet = null;
  draw(
    createElement(
      WalletCardView,
      {
        locale: 'en',
        intro: '',
        wallet: { kind: 'connected', address: HOLDER },
        balance: { kind: 'funded', testMoney: '10000.0000000' },
        busy: false,
        connectWait: null,
        fundingWait: null,
        fundingProblem: null,
        fundingOutcome: null,
        onConnect: NOTHING,
        onGetTestMoney: NOTHING,
        onReadBalance: () => read.push('whole reading'),
        onBusy: NOTHING,
        onFeePaid: (address) => read.push(address),
      },
      (connected) => {
        handedWallet = connected;
        return null;
      },
    ),
  );
  assert.deepEqual(read, [], 'nothing is read while the card draws');
  handedWallet.onFeePaid();
  assert.deepEqual(read, [HOLDER]);
});

/* ------------------------------------------------------------------------ */
/* The app's own part of the wallet card                                    */
/* ------------------------------------------------------------------------ */

function connected(address, over = {}) {
  return { address, testMoney: 'some', busy: false, onBusy: NOTHING, onFeePaid: NOTHING, ...over };
}

function desk(locale, view, address, contractId = CONTRACT_ID) {
  return draw(createElement(FundDesk, { locale, contractId, statement: view, wallet: connected(address), onChanged: NOTHING, check: CHECK }));
}

test('before the fund is published, a connected wallet gets its whole address to copy into the value "Owner"', () => {
  for (const locale of LANGUAGES) {
    const html = desk(locale, statementView(false, null), HOLDER, null);
    assert.ok(text(html).includes(HOLDER), 'the whole address, not a shortened one');
    assert.ok(says(html, 'fund.addressTitle', locale) && says(html, 'fund.addressForOwner', locale), locale);
    assert.ok(text(html).includes('“Owner”') && !text(html).includes('“owner”'), `${locale}: the label as Tellop’s Stellar page draws it`);
    assert.deepEqual(buttons(html), [{ words: t('fund.copyAction', locale), resting: false }]);
    assert.doesNotMatch(html, /data-desk=/, `${locale}: a view of a fund that is not published`);
    assert.ok(!says(html, 'fund.deskRests', locale), locale);
    assertClean(html, locale);
  }
});

test('while the fund cannot be read, the wallet’s part rests and says what it waits for', () => {
  for (const locale of LANGUAGES) {
    for (const reading of [{ ok: false, reason: 'contract-not-found' }, { ok: false, reason: 'busy' }]) {
      const html = desk(locale, statementView(true, reading), HOLDER);
      assert.ok(says(html, 'fund.deskRests', locale), `${locale} ${reading.reason}`);
      assert.doesNotMatch(html, /data-desk=/, `${locale} ${reading.reason}: a view of a fund that could not be read`);
      assert.deepEqual(buttonWords(html), [t('fund.copyAction', locale)], `${locale} ${reading.reason}`);
    }
  }
});

test('a holder’s wallet sees the holder’s view only, and is told whose wallet the manager’s is', () => {
  for (const locale of LANGUAGES) {
    const html = desk(locale, shown(), HOLDER);
    assert.match(html, /data-desk="holder"/);
    assert.doesNotMatch(html, /data-desk="manager"/);
    assert.ok(says(html, 'fund.holderTitle', locale) && says(html, 'fund.holdingReading', locale), locale);
    assert.ok(says(html, 'fund.addressForApproval', locale) && !says(html, 'fund.addressForManager', locale), locale);
    assert.ok(says(html, 'fund.notManager', locale, { manager: SHORT_MANAGER }), locale);
    assertClean(html, locale);
  }
});

test('the manager’s wallet sees the holder’s view and the manager’s view', () => {
  for (const locale of LANGUAGES) {
    const html = desk(locale, shown(), MANAGER);
    assert.match(html, /data-desk="holder"/);
    assert.match(html, /data-desk="manager"/);
    assert.ok(says(html, 'fund.managerTitle', locale) && says(html, 'fund.managerIntro', locale), locale);
    assert.ok(!text(html).includes(text(t('fund.notManager', locale, { manager: SHORT_MANAGER }))), locale);
    // The manager is never told to hand its address to the fund manager: it is the fund manager.
    assert.ok(says(html, 'fund.addressForManager', locale) && !says(html, 'fund.addressForApproval', locale), locale);
    assertClean(html, locale);
  }
});

/* ------------------------------------------------------------------------ */
/* The holder's view                                                        */
/* ------------------------------------------------------------------------ */

function holder(locale, holding, { fundOver = {}, walletOver = {}, address = HOLDER, check = CHECK } = {}) {
  return draw(
    createElement(HolderPart, {
      locale,
      contractId: CONTRACT_ID,
      fund: shown(fundOver).fund,
      holding: holding.kind === 'known' ? { old: false, ...holding } : holding,
      wallet: connected(address, walletOver),
      onReadHolding: NOTHING,
      onChanged: NOTHING,
      check,
    }),
  );
}

test('an approved holder with shares sees them and a form that sends them', () => {
  for (const locale of LANGUAGES) {
    const html = holder(locale, { kind: 'known', shares: 1250n, approved: true });
    const words = text(html);
    assert.ok(words.includes(sharesWords(1250n, locale)), locale);
    assert.ok(says(html, 'fund.holdingShares', locale, { symbol: 'HFS' }) && says(html, 'fund.approvedYes', locale), locale);
    for (const key of ['fund.sendTitle', 'wallet.sendTo', 'fund.sendToHint', 'fund.sharesLabel']) assert.ok(says(html, key, locale), `${locale} ${key}`);
    assert.equal((html.match(/<input\b/g) ?? []).length, 2, 'the receiver and the number of shares');
    assert.deepEqual(buttons(html), [checkAgain(locale), { words: t('fund.sendAction', locale), resting: false }]);
    assert.ok(!says(html, 'fund.mayBeOld', locale) && !says(html, 'fund.formsNeedTestMoney', locale), locale);
    assertClean(html, locale);
  }
});

test('a holding kept after a failed reading again says that it may be out of date, and "Check again" says when it reads', () => {
  for (const locale of LANGUAGES) {
    const old = holder(locale, { kind: 'known', shares: 40n, approved: true, old: true });
    assert.ok(says(old, 'fund.mayBeOld', locale) && text(old).includes(sharesWords(40n, locale)), locale);
    const checking = holder(locale, { kind: 'known', shares: 40n, approved: false }, { check: { ...CHECK, checking: true } });
    assert.deepEqual(buttons(checking), [{ words: t('fund.checking', locale), resting: true }], locale);
  }
});

test('the fund manager’s own wallet, not approved yet, is sent to its own desk and never to "the fund manager"', () => {
  for (const locale of LANGUAGES) {
    const mine = holder(locale, { kind: 'known', shares: 0n, approved: false }, { address: MANAGER });
    assert.ok(says(mine, 'fund.restManagerNotApproved', locale) && !says(mine, 'fund.restNotApproved', locale), locale);
    assert.ok(says(mine, 'fund.approvedNo', locale), locale);
    // Any other wallet asks the fund manager.
    const theirs = holder(locale, { kind: 'known', shares: 0n, approved: false });
    assert.ok(says(theirs, 'fund.restNotApproved', locale) && !says(theirs, 'fund.restManagerNotApproved', locale), locale);
    // On the whole desk, with the fund read and the manager's wallet connected, neither holder's line is drawn.
    const whole = desk(locale, shown(), MANAGER);
    for (const key of ['fund.addressForApproval', 'fund.restNotApproved']) assert.ok(!says(whole, key, locale), `${locale} ${key}`);
  }
});

test('the send form rests, in its own words, for a wallet that is not approved, holds nothing, or during a pause', () => {
  const cases = [
    { holding: { kind: 'known', shares: 40n, approved: false }, key: 'fund.restNotApproved', over: {} },
    { holding: { kind: 'known', shares: 0n, approved: true }, key: 'fund.restNoShares', over: {} },
    { holding: { kind: 'known', shares: 40n, approved: true }, key: 'fund.restPaused', over: { fundOver: { paused: true } } },
  ];
  for (const locale of LANGUAGES) {
    for (const { holding, key, over } of cases) {
      const html = holder(locale, holding, over);
      assert.ok(says(html, key, locale), `${locale} ${key}`);
      assert.ok(!says(html, 'fund.sendTitle', locale), `${locale} ${key}: the form is drawn`);
      // No button that could only be refused. "Check again" stays: an approval, shares or a resume come from other wallets.
      assert.deepEqual(buttons(html), [checkAgain(locale)], `${locale} ${key}`);
      assert.ok(text(html).includes(sharesWords(holding.shares, locale)), 'the shares still show');
    }
    // A removed wallet keeps its shares, and the page says so.
    const removed = holder(locale, { kind: 'known', shares: 40n, approved: false });
    assert.ok(says(removed, 'fund.approvedNo', locale) && text(removed).includes(sharesWords(40n, locale)), locale);
  }
});

test('the send form waits for test XLM, and every button rests while another works', () => {
  for (const locale of LANGUAGES) {
    const holding = { kind: 'known', shares: 40n, approved: true };
    for (const testMoney of ['none', 'reading', 'unknown']) {
      const html = holder(locale, holding, { walletOver: { testMoney } });
      assert.ok(!says(html, 'fund.sendTitle', locale), `${locale} ${testMoney}`);
      assert.ok(text(html).includes(sharesWords(40n, locale)), 'the shares show without test XLM');
      // Only a wallet known to have none is told to get some: the place where the form was says why it is not there.
      assert.equal(says(html, 'fund.formsNeedTestMoney', locale), testMoney === 'none', `${locale} ${testMoney}`);
    }
    // A wallet whose send rests for another reason is not told about test XLM.
    assert.ok(!says(holder(locale, { kind: 'known', shares: 0n, approved: true }, { walletOver: { testMoney: 'none' } }), 'fund.formsNeedTestMoney', locale), locale);
    const busy = holder(locale, holding, { walletOver: { busy: true } });
    assert.deepEqual(buttons(busy), [checkAgain(locale, true), { words: t('fund.sendAction', locale), resting: true }]);
  }
});

test('a holding that is being read, or could not be read, says so and offers a press to try again', () => {
  for (const locale of LANGUAGES) {
    const reading = holder(locale, { kind: 'reading' });
    assert.ok(says(reading, 'fund.holdingReading', locale), locale);
    assert.deepEqual(buttons(reading), []);
    const problem = holder(locale, { kind: 'problem', problem: { ok: false, reason: 'contract-archived' } });
    assert.ok(text(problem).includes(text(problemWords('contract-archived', locale))), locale);
    assert.deepEqual(buttons(problem), [{ words: t('wallet.tryAgain', locale), resting: false }]);
    assertClean(problem, locale);
  }
});

/* ------------------------------------------------------------------------ */
/* The manager's view                                                       */
/* ------------------------------------------------------------------------ */

function manager(locale, { fundOver = {}, walletOver = {} } = {}) {
  return draw(
    createElement(ManagerPart, { locale, contractId: CONTRACT_ID, fund: shown(fundOver).fund, wallet: connected(MANAGER, walletOver), onChanged: NOTHING, check: CHECK }),
  );
}

test('the manager checks, approves and removes a wallet, issues shares and pauses, each from its own form', () => {
  for (const locale of LANGUAGES) {
    const html = manager(locale);
    for (const key of ['fund.managerTitle', 'fund.listTitle', 'fund.listIntro', 'fund.listWallet', 'fund.removeNote', 'fund.issueTitle', 'fund.issueTo', 'fund.pauseTitle', 'fund.pauseOff']) {
      assert.ok(says(html, key, locale), `${locale} ${key}`);
    }
    assert.ok(says(html, 'fund.issueLeft', locale, { left: sharesWords(750n, locale) }), `${locale}: how many are left to issue`);
    assert.deepEqual(
      buttonWords(html),
      ['fund.checkAction', 'fund.approveAction', 'fund.removeAction', 'fund.issueAction', 'fund.pauseAction'].map((key) => t(key, locale)),
    );
    assert.ok(buttons(html).every((button) => !button.resting));
    assert.equal((html.match(/<input\b/g) ?? []).length, 3, 'a wallet to check, a wallet to issue to and a number of shares');
    // Enter in a form presses one button only: Check in the first form, Issue in the second. Approve, Remove and Pause are presses.
    const types = [...html.matchAll(/<button\b[^>]*\btype="(\w+)"/g)].map((match) => match[1]);
    assert.deepEqual(types, ['submit', 'button', 'button', 'submit', 'button'], locale);
    assertClean(html, locale);
  }
});

test('during a pause the manager is offered Resume, and the issue form rests and says why', () => {
  for (const locale of LANGUAGES) {
    const html = manager(locale, { fundOver: { paused: true } });
    assert.ok(says(html, 'fund.pauseOn', locale) && says(html, 'fund.restIssuePaused', locale), locale);
    assert.deepEqual(
      buttonWords(html),
      ['fund.checkAction', 'fund.approveAction', 'fund.removeAction', 'fund.resumeAction'].map((key) => t(key, locale)),
      `${locale}: approving and removing stay open during a pause, issuing does not`,
    );
  }
});

test('once every share is issued the issue form rests, and one share left keeps it open', () => {
  for (const locale of LANGUAGES) {
    const full = manager(locale, { fundOver: { issued: 1000n } });
    assert.ok(says(full, 'fund.restAllIssued', locale, { limit: sharesWords(1000n, locale) }), locale);
    assert.ok(!buttonWords(full).includes(t('fund.issueAction', locale)), locale);
    const oneLeft = manager(locale, { fundOver: { issued: 999n } });
    assert.ok(buttonWords(oneLeft).includes(t('fund.issueAction', locale)), locale);
    assert.ok(says(oneLeft, 'fund.issueLeft', locale, { left: sharesWords(1n, locale) }), locale);
  }
});

test('the manager’s forms wait for test XLM, and every button rests while another works', () => {
  for (const locale of LANGUAGES) {
    for (const testMoney of ['none', 'reading', 'unknown']) {
      const html = manager(locale, { walletOver: { testMoney } });
      assert.ok(says(html, 'fund.managerTitle', locale), `${locale} ${testMoney}`);
      assert.deepEqual(buttons(html), [], `${locale} ${testMoney}: a button that could not pay its fee`);
      assert.equal(says(html, 'fund.formsNeedTestMoney', locale), testMoney === 'none', `${locale} ${testMoney}: the desk says why it is empty`);
    }
    assert.ok(!says(manager(locale), 'fund.formsNeedTestMoney', locale), locale);
    const busy = manager(locale, { walletOver: { busy: true } });
    assert.equal(buttons(busy).length, 5);
    assert.ok(buttons(busy).every((button) => button.resting), locale);
  }
});

/* ------------------------------------------------------------------------ */
/* A change underway, and how it ended                                      */
/* ------------------------------------------------------------------------ */

function waitButton(locale, wait, busy) {
  return draw(createElement(WaitButton, { wait, locale, busy, type: 'submit' }, t('fund.sendAction', locale)));
}

test('a button that works shows its step in words, and says where Varial is only while Varial is awaited', () => {
  const steps = [['preparing', 'wallet.stepPreparing'], ['approving', 'wallet.stepApprove'], ['sending', 'wallet.stepSending']];
  for (const locale of LANGUAGES) {
    assert.deepEqual(buttons(waitButton(locale, null, false)), [{ words: t('fund.sendAction', locale), resting: false }]);
    for (const [stage, key] of steps) {
      const html = waitButton(locale, { stage, slow: false }, true);
      assert.deepEqual(buttons(html), [{ words: t(key, locale), resting: true }], `${locale} ${stage}`);
      assert.equal(says(html, 'wallet.freighterOpening', locale), stage === 'approving', `${locale} ${stage}`);
      assert.ok(!says(html, 'wallet.freighterWhere', locale), `${locale} ${stage}`);
      assertClean(html, `${locale} ${stage}`);
    }
    assert.ok(says(waitButton(locale, { stage: 'approving', slow: true }, true), 'wallet.freighterWhere', locale), locale);
    assert.ok(!says(waitButton(locale, { stage: 'sending', slow: true }, true), 'wallet.freighterWhere', locale), locale);
  }
});

test('a change that went through says so and links to where the test network shows it', () => {
  const hash = 'c0ffee'.repeat(10) + 'abcd';
  for (const locale of LANGUAGES) {
    const words = t('fund.sent', locale, { shares: sharesWords(40n, locale), wallet: SHORT_MANAGER });
    const html = draw(createElement(OutcomeLine, { locale, outcome: { ok: true, words, hash } }));
    assert.ok(text(html).includes(text(words)), locale);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /role="alert"/);
    assert.ok(html.includes(`/tx/${hash}`) && says(html, 'wallet.seeOnExplorer', locale), locale);
    assert.ok(!text(html).includes(hash), 'the long number itself is not printed on the page');
    assert.deepEqual(bareKeys(html), []);
  }
});

test('a refused change shows the refusal\u2019s own words as an alert, with no link when nothing reached the network', () => {
  for (const locale of LANGUAGES) {
    const words = shareProblemWords({ ok: false, reason: 'call-refused', code: 904, hash: null }, 'send', locale);
    assert.equal(words, t('fund.refusedReceiverNotApproved', locale));
    const html = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash: null } }));
    assert.ok(text(html).includes(text(words)), locale);
    assert.match(html, /role="alert"/);
    assert.match(html, /data-outcome="refused"/);
    assert.match(html, /<p class="[^"]*\btext-destructive\b[^"]*" role="alert">/, `${locale}: a refusal is drawn in the refusal colour`);
    assert.doesNotMatch(html, /<a\b/);
    assert.equal(draw(createElement(OutcomeLine, { locale, outcome: null })), '');
  }
});

test('a change that may still go through is told as an alert, and is not drawn as a refusal', () => {
  const hash = 'c0ffee'.repeat(10) + 'abcd';
  for (const locale of LANGUAGES) {
    const words = shareProblemWords({ ok: false, reason: 'still-pending', hash }, 'issue', locale);
    const waiting = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash, mayBeOld: true, waiting: true }, check: CHECK }));
    assert.ok(text(waiting).includes(text(words)), locale);
    assert.match(waiting, /role="alert"/);
    assert.match(waiting, /data-outcome="waiting"/);
    assert.doesNotMatch(waiting, /text-destructive|data-outcome="refused"/, `${locale}: it is not known to have failed`);
    assert.deepEqual(buttons(waiting), [checkAgain(locale)]);
    // A refusal that may have left the page out of date is still a refusal.
    const refused = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash: null, mayBeOld: true }, check: CHECK }));
    assert.match(refused, /data-outcome="refused"/);
    assert.match(refused, /text-destructive/);
    // A change that went through is neither.
    const done = draw(createElement(OutcomeLine, { locale, outcome: { ok: true, words, hash } }));
    assert.match(done, /data-outcome="done"/);
    assert.doesNotMatch(done, /text-destructive/);
  }
});

test('a change that may have left the page out of date ends in a line with "Check again"', () => {
  const hash = 'c0ffee'.repeat(10) + 'abcd';
  for (const locale of LANGUAGES) {
    // Taking longer than usual: the words say to check again, so the press is right there.
    const words = shareProblemWords({ ok: false, reason: 'still-pending', hash }, 'send', locale);
    const pending = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash, mayBeOld: true }, check: CHECK }));
    assert.ok(text(pending).includes(text(words)), locale);
    assert.deepEqual(buttons(pending), [checkAgain(locale)]);
    assert.ok(pending.includes(`/tx/${hash}`), locale);
    assert.deepEqual(plainControls(pending), []);
    // While another wallet button works, and while the check itself reads, the button rests.
    const resting = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash: null, mayBeOld: true }, check: CHECK, resting: true }));
    assert.deepEqual(buttons(resting), [checkAgain(locale, true)]);
    const checking = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash: null, mayBeOld: true }, check: { ...CHECK, checking: true } }));
    assert.deepEqual(buttons(checking), [{ words: t('fund.checking', locale), resting: true }]);
    // No press where the page cannot be out of date, where the change went through, or where no check was handed down.
    for (const outcome of [{ ok: false, words, hash: null }, { ok: false, words, hash: null, mayBeOld: false }, { ok: true, words, hash, mayBeOld: false }]) {
      assert.deepEqual(buttons(draw(createElement(OutcomeLine, { locale, outcome, check: CHECK }))), [], JSON.stringify(outcome));
    }
    assert.deepEqual(buttons(draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words, hash: null, mayBeOld: true } }))), []);
  }
});

/* ------------------------------------------------------------------------ */
/* The checks above can fail                                                */
/* ------------------------------------------------------------------------ */

test('a bare key, a plain control and a link out are each caught when one is planted', () => {
  assert.deepEqual(bareKeys('<p>fund.lead</p>'), ['fund.lead']);
  assert.deepEqual(plainControls('<form><button type="submit">Send</button><input value=""/></form>'), ['<button type="submit">', '<input value=""/>']);
  assert.deepEqual(plainControls('<button data-slot="button" type="submit">Send</button>'), []);
  assert.throws(() => assertClean('<a href="https://stellar.expert/explorer/testnet">x</a>', 'planted'), /Stellar Expert/);
  assert.throws(() => assertClean('<p>wallet.title</p>', 'planted'), /bare message key/);
  assert.deepEqual(buttons('<button data-slot="button" disabled="">Wait</button>'), [{ words: 'Wait', resting: true }]);
  // A drawing that asks the network something, or writes to the console, does not pass `draw`.
  function Noisy() {
    console.error('planted');
    return createElement('p', null, 'x');
  }
  assert.throws(() => draw(createElement(Noisy)), /written to the console/);
});

/* ------------------------------------------------------------------------ */
/* No word without a page                                                   */
/* ------------------------------------------------------------------------ */

/** The app's own words that no file in `app/` names, among `keys`. */
function wordsWithoutAPage(keys) {
  const folder = new URL('app/', root);
  const source = readdirSync(folder)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => readFileSync(new URL(name, folder), 'utf8'))
    .join('\n');
  return keys.filter((key) => !source.includes(`'${key}'`));
}

test('every word this app added is named, written out, by a file that draws it', () => {
  const own = Object.keys(MESSAGES.en).filter((key) => key.startsWith('fund.'));
  assert.ok(own.length > 90, 'the app\u2019s own words are read');
  assert.deepEqual(wordsWithoutAPage(own), []);
  assert.deepEqual(wordsWithoutAPage(['fund.lead', 'fund.plantedWordNobodyDraws']), ['fund.plantedWordNobodyDraws']);
});
