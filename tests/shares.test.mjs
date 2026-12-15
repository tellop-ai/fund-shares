/**
 * The app's calls to its shares contract (`lib/stellar/shares.ts`), against the
 * stand-in RPC service of `tests/fixtures/stellar/fake-network.mjs`.
 *
 * Held here:
 *  - the fund's card is six read-only questions (`name`, `symbol`,
 *    `share_limit`, `total_supply`, `paused`, `owner`), and each answer's shape
 *    is checked, each limit exactly on it and one past it;
 *  - a wallet's holding is two read-only questions (`balance`, `is_approved`);
 *  - each of the six changes is exactly one call of the contract, prepared for
 *    the wallet that signs it;
 *  - each of the six functions a page calls prepares its own call and no
 *    other's, with the inputs it was given;
 *  - a wallet that is not one, and an amount of zero or fewer, stop before the
 *    network is asked;
 *  - every number the contract refuses with comes back as that number, before
 *    anything is signed, and the contract's own numbers match its source;
 *  - an issue from a wallet that is not the manager needs another signature,
 *    and the wallet is never asked;
 *  - a sent change keeps its reference only where it is, or may be, on the
 *    network.
 *
 * Nothing reaches the network, and nothing is written to the console.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Address, xdr } from '@stellar/stellar-sdk';

import { READ_ONLY_SOURCE } from '../lib/stellar/fundraiser.ts';
import {
  SHARES_REFUSALS,
  approveWallet,
  issueShares,
  pauseShares,
  prepareApproval,
  prepareIssue,
  preparePause,
  prepareRemoval,
  prepareResume,
  prepareSend,
  readHolding,
  readShareCard,
  removeWallet,
  resumeShares,
  sendShares,
  sendSignedShares,
} from '../lib/stellar/shares.ts';
import {
  CONTRACT_ID,
  ENDPOINTS,
  FRIEND,
  WALLET,
  captureConsole,
  diagnosticContractError,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  readBack,
  scAddress,
  scBool,
  scI128,
  sendAnswer,
  signAs,
  simulationError,
  simulationSuccess,
  sorobanData,
  sourceAccountSignatureEntry,
  testAccount,
  transactionAnswer,
} from './fixtures/stellar/fake-network.mjs';

const MANAGER = WALLET.publicKey();
const HOLDER = FRIEND.publicKey();
const OTHER = testAccount(4).publicKey();

/** Runs `check` against the stand-in, then proves that nothing went past it and nothing was printed. */
async function onStandIn(check) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    await check(network);
  } finally {
    quiet.restore();
    network.restore();
  }
  assert.deepEqual(quiet.seen, [], 'nothing was written to the console');
  assert.deepEqual(network.unexpected, [], 'every request went to an address the stand-in answers');
}

const encoded = (values) => values.map((value) => value.toXDR('base64'));
const text = (value) => xdr.ScVal.scvString(value);
const wasSent = (network) => network.requests.some((request) => request.json.method === 'sendTransaction');

/* ------------------------------------------------------------------------ */
/* Reading the fund's card                                                  */
/* ------------------------------------------------------------------------ */

/** What the contract answers for the card; `changed` replaces one question's answer. */
function cardAnswers(changed = {}) {
  return {
    name: text('Harbour Fund Share'),
    symbol: text('HFS'),
    share_limit: scI128(1000),
    total_supply: scI128(250),
    paused: scBool(false),
    owner: scAddress(MANAGER),
    ...changed,
  };
}

/** Answers each read-only question by the call it carries, and records what was asked. */
function answerQuestions(network, answers) {
  const asked = [];
  network.rpc('simulateTransaction', (params) => {
    const question = readBack(params.transaction);
    const call = invocationOf(question);
    asked.push({ source: question.source, signatures: question.signatures.length, ...call });
    const answer = answers[call.name];
    assert.ok(answer !== undefined, `no answer written for ${call.name}`);
    return typeof answer === 'function' ? answer(call) : simulationSuccess(answer);
  });
  return asked;
}

test('the card is six read-only questions: name, symbol, upper limit, shares issued, paused, manager', async () => {
  await onStandIn(async (network) => {
    const asked = answerQuestions(network, cardAnswers());
    assert.deepEqual(await readShareCard(CONTRACT_ID, ENDPOINTS), {
      ok: true,
      name: 'Harbour Fund Share',
      symbol: 'HFS',
      limit: BigInt(1000),
      issued: BigInt(250),
      paused: false,
      manager: MANAGER,
    });
    assert.deepEqual(asked.map((call) => call.name).sort(), ['name', 'owner', 'paused', 'share_limit', 'symbol', 'total_supply']);
    for (const call of asked) {
      assert.equal(call.contract, CONTRACT_ID);
      assert.equal(call.source, READ_ONLY_SOURCE, 'a question is never sent from a person’s wallet');
      assert.equal(call.signatures, 0);
      assert.deepEqual(call.args, [], `${call.name} takes no inputs`);
    }
    assert.equal(network.requests.length, 6);
  });
});

test('each card answer is checked for its shape, each limit exactly on it and one past it', async () => {
  const taken = [
    [{ name: text('F') }, 'name', 'F'],
    [{ name: text('n'.repeat(64)) }, 'name', 'n'.repeat(64)],
    [{ symbol: text('S') }, 'symbol', 'S'],
    [{ symbol: text('S'.repeat(12)) }, 'symbol', 'S'.repeat(12)],
    // The smallest fund: a limit of one share, none issued, then that one issued.
    [{ share_limit: scI128(1), total_supply: scI128(0) }, 'limit', BigInt(1)],
    [{ share_limit: scI128(1), total_supply: scI128(1) }, 'issued', BigInt(1)],
    [{ total_supply: scI128(0) }, 'issued', BigInt(0)],
    // One below the limit, then exactly on it.
    [{ total_supply: scI128(999) }, 'issued', BigInt(999)],
    [{ total_supply: scI128(1000) }, 'issued', BigInt(1000)],
    [{ paused: scBool(true) }, 'paused', true],
    // A manager that is a contract is a shape the contract allows; no wallet ever equals it.
    [{ owner: scAddress(CONTRACT_ID) }, 'manager', CONTRACT_ID],
  ];
  for (const [changed, field, value] of taken) {
    await onStandIn(async (network) => {
      answerQuestions(network, cardAnswers(changed));
      const card = await readShareCard(CONTRACT_ID, ENDPOINTS);
      assert.equal(card.ok, true, JSON.stringify(Object.keys(changed)));
      assert.equal(card[field], value);
    });
  }
  const refused = [
    { name: text('') },
    { name: text('n'.repeat(65)) },
    { name: xdr.ScVal.scvU32(7) },
    { symbol: text('') },
    { symbol: text('S'.repeat(13)) },
    { symbol: xdr.ScVal.scvVoid() },
    // A limit of zero is refused for itself, with nothing issued too: the contract never has one.
    { share_limit: scI128(0), total_supply: scI128(0) },
    { share_limit: scI128(-1), total_supply: scI128(0) },
    // A `u32` comes back as a number, not a `bigint`: not the contract this page expects.
    { share_limit: xdr.ScVal.scvU32(1000) },
    { total_supply: scI128(-1) },
    // One past the limit: this contract never issues it.
    { total_supply: scI128(1001) },
    { total_supply: xdr.ScVal.scvU32(250) },
    { paused: xdr.ScVal.scvVoid() },
    { paused: xdr.ScVal.scvU32(1) },
    { paused: text('false') },
    { owner: text('the manager') },
    { owner: xdr.ScVal.scvVoid() },
  ];
  for (const changed of refused) {
    await onStandIn(async (network) => {
      answerQuestions(network, cardAnswers(changed));
      assert.deepEqual(await readShareCard(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'unexpected-answer' }, JSON.stringify(Object.keys(changed)));
    });
  }
});

test('a contract that is gone, a network out of reach and a refused question are each named for the card', async () => {
  await onStandIn(async (network) => {
    // The test network was cleared: nothing is at the address any more.
    network.rpc('simulateTransaction', () => simulationError('Error(Storage, MissingValue)'));
    assert.deepEqual(await readShareCard(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'contract-not-found' });
  });
  await onStandIn(async (network) => {
    network.rpc('simulateTransaction', () => Promise.reject(new TypeError('fetch failed')));
    assert.deepEqual(await readShareCard(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'unreachable' });
  });
  await onStandIn(async (network) => {
    // One question refused with a number of its own: that number travels, never a made-up one.
    const capNotSet = 108;
    answerQuestions(network, cardAnswers({ share_limit: () => simulationError(`Error(Contract, #${capNotSet})`) }));
    assert.deepEqual(await readShareCard(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'call-refused', code: capNotSet });
  });
  await onStandIn(async (network) => {
    assert.deepEqual(await readShareCard(HOLDER, ENDPOINTS), { ok: false, reason: 'not-a-contract-address' });
    assert.equal(network.requests.length, 0, 'an address that is not a contract’s is refused before the network is asked');
  });
});

/* ------------------------------------------------------------------------ */
/* Reading one wallet's holding                                             */
/* ------------------------------------------------------------------------ */

test('a wallet’s holding is two read-only questions about that wallet: its shares, and whether it is approved', async () => {
  await onStandIn(async (network) => {
    const asked = answerQuestions(network, { balance: scI128(40), is_approved: scBool(true) });
    assert.deepEqual(await readHolding(CONTRACT_ID, HOLDER, ENDPOINTS), { ok: true, shares: BigInt(40), approved: true });
    assert.deepEqual(asked.map((call) => call.name).sort(), ['balance', 'is_approved']);
    for (const call of asked) {
      assert.equal(call.contract, CONTRACT_ID);
      assert.equal(call.source, READ_ONLY_SOURCE);
      assert.equal(call.signatures, 0);
      assert.deepEqual(encoded(call.args), encoded([scAddress(HOLDER)]));
    }
    assert.equal(network.requests.length, 2);
  });
});

test('a holding’s answers are checked for their shape, and a wallet that is not one is never asked about', async () => {
  for (const [answers, expected] of [
    // A removed wallet keeps its shares; a new approved wallet has none.
    [{ balance: scI128(40), is_approved: scBool(false) }, { ok: true, shares: BigInt(40), approved: false }],
    [{ balance: scI128(0), is_approved: scBool(true) }, { ok: true, shares: BigInt(0), approved: true }],
    [{ balance: scI128(1), is_approved: scBool(true) }, { ok: true, shares: BigInt(1), approved: true }],
    [{ balance: scI128(-1), is_approved: scBool(true) }, { ok: false, reason: 'unexpected-answer' }],
    [{ balance: xdr.ScVal.scvU32(3), is_approved: scBool(true) }, { ok: false, reason: 'unexpected-answer' }],
    [{ balance: text('40'), is_approved: scBool(true) }, { ok: false, reason: 'unexpected-answer' }],
    [{ balance: scI128(40), is_approved: xdr.ScVal.scvVoid() }, { ok: false, reason: 'unexpected-answer' }],
    [{ balance: scI128(40), is_approved: xdr.ScVal.scvU32(1) }, { ok: false, reason: 'unexpected-answer' }],
    [{ balance: scI128(40), is_approved: () => simulationError('Error(Storage, MissingValue)') }, { ok: false, reason: 'contract-not-found' }],
  ]) {
    await onStandIn(async (network) => {
      answerQuestions(network, answers);
      assert.deepEqual(await readHolding(CONTRACT_ID, HOLDER, ENDPOINTS), expected);
    });
  }
  await onStandIn(async (network) => {
    for (const wallet of [CONTRACT_ID, HOLDER.toLowerCase(), '', `${HOLDER.slice(0, -1)}A`]) {
      assert.deepEqual(await readHolding(CONTRACT_ID, wallet, ENDPOINTS), { ok: false, reason: 'invalid-address' });
    }
    assert.equal(network.requests.length, 0);
  });
});

/* ------------------------------------------------------------------------ */
/* Preparing each change                                                    */
/* ------------------------------------------------------------------------ */

/** Answers the signing wallet's lookup and one simulation of its call, and records what was simulated. */
function answerPrepare(network, { signer = WALLET, signatureEntries, simulate } = {}) {
  const simulated = [];
  network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(signer));
  network.rpc('simulateTransaction', (params) => {
    const change = readBack(params.transaction);
    simulated.push(change);
    if (simulate !== undefined) return simulate();
    const { name, args } = invocationOf(change);
    const entries = signatureEntries === undefined ? [sourceAccountSignatureEntry(CONTRACT_ID, name, args)] : signatureEntries(name, args);
    return simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: entries });
  });
  return simulated;
}

/** Each change: who signs it, how the library prepares it, and the one call of the contract it must be. */
const CHANGES = [
  {
    label: 'approve a wallet',
    signer: WALLET,
    prepare: () => prepareApproval(CONTRACT_ID, MANAGER, HOLDER, ENDPOINTS),
    name: 'approve_wallet',
    inputs: () => [scAddress(HOLDER)],
  },
  {
    label: 'remove a wallet',
    signer: WALLET,
    prepare: () => prepareRemoval(CONTRACT_ID, MANAGER, HOLDER, ENDPOINTS),
    name: 'remove_wallet',
    inputs: () => [scAddress(HOLDER)],
  },
  {
    label: 'issue shares',
    signer: WALLET,
    prepare: () => prepareIssue(CONTRACT_ID, MANAGER, HOLDER, BigInt(40), ENDPOINTS),
    name: 'issue',
    inputs: () => [scAddress(HOLDER), scI128(40)],
  },
  {
    label: 'send shares',
    signer: FRIEND,
    prepare: () => prepareSend(CONTRACT_ID, HOLDER, OTHER, BigInt('1000000000000'), ENDPOINTS),
    name: 'transfer',
    inputs: () => [scAddress(HOLDER), scAddress(OTHER), scI128('1000000000000')],
  },
  { label: 'pause', signer: WALLET, prepare: () => preparePause(CONTRACT_ID, MANAGER, ENDPOINTS), name: 'pause', inputs: () => [] },
  { label: 'resume', signer: WALLET, prepare: () => prepareResume(CONTRACT_ID, MANAGER, ENDPOINTS), name: 'unpause', inputs: () => [] },
];

test('each of the six changes is exactly one call of the contract, prepared for the wallet that signs it', async () => {
  for (const { label, signer, prepare, name, inputs } of CHANGES) {
    await onStandIn(async (network) => {
      const simulated = answerPrepare(network, { signer });
      const prepared = await prepare();
      assert.equal(prepared.ok, true, `${label}: ${JSON.stringify(prepared)}`);
      assert.equal(simulated.length, 1, label);
      const change = readBack(prepared.xdr);
      assert.equal(change.source, signer.publicKey(), `${label}: the signing wallet sends it and pays the small fee`);
      assert.equal(change.signatures.length, 0, `${label}: nothing is signed here`);
      assert.equal(change.operations.length, 1, label);
      const call = invocationOf(change);
      assert.equal(call.contract, CONTRACT_ID, label);
      assert.equal(call.name, name, label);
      assert.deepEqual(encoded(call.args), encoded(inputs()), label);
      assert.equal(wasSent(network), false, `${label}: preparing sends nothing`);
    });
  }
});

test('a wallet that is not one, and an amount of zero or fewer, stop before the network is asked', async () => {
  const notWallets = [CONTRACT_ID, HOLDER.toLowerCase(), '', `${HOLDER.slice(0, -1)}A`];
  await onStandIn(async (network) => {
    for (const wallet of notWallets) {
      for (const prepared of [
        await prepareApproval(CONTRACT_ID, MANAGER, wallet, ENDPOINTS),
        await prepareRemoval(CONTRACT_ID, MANAGER, wallet, ENDPOINTS),
        await prepareIssue(CONTRACT_ID, MANAGER, wallet, BigInt(1), ENDPOINTS),
        await prepareSend(CONTRACT_ID, HOLDER, wallet, BigInt(1), ENDPOINTS),
      ]) {
        assert.deepEqual(prepared, { ok: false, reason: 'invalid-address' }, JSON.stringify(wallet));
      }
    }
    for (const amount of [BigInt(0), BigInt(-1), 1, '1', undefined]) {
      assert.deepEqual(await prepareIssue(CONTRACT_ID, MANAGER, HOLDER, amount, ENDPOINTS), { ok: false, reason: 'amount-not-positive' });
      assert.deepEqual(await prepareSend(CONTRACT_ID, HOLDER, OTHER, amount, ENDPOINTS), { ok: false, reason: 'amount-not-positive' });
    }
    assert.equal(network.requests.length, 0);
  });
  // One share, the smallest amount, goes on to the network.
  await onStandIn(async (network) => {
    answerPrepare(network);
    assert.equal((await prepareIssue(CONTRACT_ID, MANAGER, HOLDER, BigInt(1), ENDPOINTS)).ok, true);
  });
  await onStandIn(async (network) => {
    answerPrepare(network, { signer: FRIEND });
    assert.equal((await prepareSend(CONTRACT_ID, HOLDER, OTHER, BigInt(1), ENDPOINTS)).ok, true);
  });
  // A number too large for the contract to count is refused as a value, before the network too.
  await onStandIn(async (network) => {
    const tooLarge = BigInt(2) ** BigInt(127);
    assert.deepEqual(await prepareIssue(CONTRACT_ID, MANAGER, HOLDER, tooLarge, ENDPOINTS), { ok: false, reason: 'invalid-value' });
    assert.equal(network.requests.length, 0);
  });
});

/* ------------------------------------------------------------------------ */
/* The contract's refusals                                                  */
/* ------------------------------------------------------------------------ */

test('the contract’s own refusal numbers here are the numbers in the contract’s source', () => {
  const source = readFileSync(new URL('../contracts/shares/src/lib.rs', import.meta.url), 'utf8');
  const own = Object.fromEntries([...source.matchAll(/^\s+([A-Z][A-Za-z]+) = (9\d\d),$/gm)].map(([, name, number]) => [name, Number(number)]));
  assert.deepEqual(own, {
    AmountNotPositive: 900,
    ShareNameLength: 901,
    ShareSymbolLength: 902,
    LimitNotPositive: 903,
    ReceiverNotApproved: 904,
  });
  assert.equal(SHARES_REFUSALS.amountNotPositive, own.AmountNotPositive);
  assert.equal(SHARES_REFUSALS.receiverNotApproved, own.ReceiverNotApproved);
  // The rest are OpenZeppelin's, written out here so that a change to one of them is seen.
  assert.deepEqual(
    { ...SHARES_REFUSALS },
    {
      notEnoughShares: 100,
      sumTooLarge: 104,
      pastTheLimit: 106,
      senderNotApproved: 113,
      amountNotPositive: 900,
      receiverNotApproved: 904,
      paused: 1000,
      notPaused: 1001,
    },
  );
  assert.ok(Object.isFrozen(SHARES_REFUSALS));
});

test('every number the contract refuses with comes back as that number, before anything is signed', async () => {
  for (const code of Object.values(SHARES_REFUSALS)) {
    for (const { label, signer, prepare } of CHANGES) {
      await onStandIn(async (network) => {
        answerPrepare(network, { signer, simulate: () => simulationError(`Error(Contract, #${code})`) });
        assert.deepEqual(await prepare(), { ok: false, reason: 'call-refused', code }, `${label} ${code}`);
        assert.equal(wasSent(network), false, `${label} ${code}: nothing was sent`);
      });
    }
  }
});

test('a change on a record that must be restored first is contract-archived, before anything is signed', async () => {
  const restore = { restorePreamble: { minResourceFee: '1000', transactionData: sorobanData('1000').toXDR('base64') } };
  for (const { label, signer, prepare } of CHANGES) {
    await onStandIn(async (network) => {
      answerPrepare(network, { signer, simulate: () => ({ ...simulationSuccess(xdr.ScVal.scvVoid()), ...restore }) });
      assert.deepEqual(await prepare(), { ok: false, reason: 'contract-archived' }, label);
    });
  }
});

/** An entry that asks `address` itself to sign `name`, as the network gives one when another wallet must sign. */
function signatureAskedOf(address, name, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: new xdr.Int64(7),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: sourceAccountSignatureEntry(CONTRACT_ID, name, args).rootInvocation(),
  });
}

test('a manager’s change from a wallet that is not the manager needs another signature, and the wallet is never asked', async () => {
  // The contract asks its owner to sign: from a holder's wallet, that is another wallet's signature.
  const managerMustSign = (name, args) => [signatureAskedOf(MANAGER, name, args)];
  for (const [label, prepare, change] of [
    [
      'issue',
      () => prepareIssue(CONTRACT_ID, HOLDER, OTHER, BigInt(10), ENDPOINTS),
      (onStage) => issueShares(CONTRACT_ID, HOLDER, OTHER, BigInt(10), onStage, ENDPOINTS),
    ],
    ['approve', () => prepareApproval(CONTRACT_ID, HOLDER, OTHER, ENDPOINTS), (onStage) => approveWallet(CONTRACT_ID, HOLDER, OTHER, onStage, ENDPOINTS)],
    ['pause', () => preparePause(CONTRACT_ID, HOLDER, ENDPOINTS), (onStage) => pauseShares(CONTRACT_ID, HOLDER, onStage, ENDPOINTS)],
  ]) {
    await onStandIn(async (network) => {
      answerPrepare(network, { signer: FRIEND, signatureEntries: managerMustSign });
      assert.deepEqual(await prepare(), { ok: false, reason: 'needs-another-signature' }, label);
    });
    await onStandIn(async (network) => {
      answerPrepare(network, { signer: FRIEND, signatureEntries: managerMustSign });
      const stages = [];
      assert.deepEqual(await change((stage) => stages.push(stage)), { ok: false, reason: 'needs-another-signature', hash: null }, label);
      assert.deepEqual(stages, ['preparing'], `${label}: the wallet was never asked to sign`);
      assert.deepEqual(
        network.requests.map((request) => request.json.method),
        ['getLedgerEntries', 'simulateTransaction'],
        label,
      );
    });
  }
});

/* ------------------------------------------------------------------------ */
/* Signing and sending                                                      */
/* ------------------------------------------------------------------------ */

/**
 * The six changes a page makes, each with the one call of the contract it must be. The amounts differ from the
 * ones in `CHANGES`, so a change that asked for another amount, or made another change's call, fails here.
 */
const PAGE_CHANGES = [
  {
    label: 'approve',
    signer: WALLET,
    change: (onStage) => approveWallet(CONTRACT_ID, MANAGER, HOLDER, onStage, ENDPOINTS),
    name: 'approve_wallet',
    inputs: () => [scAddress(HOLDER)],
  },
  {
    label: 'remove',
    signer: WALLET,
    change: (onStage) => removeWallet(CONTRACT_ID, MANAGER, OTHER, onStage, ENDPOINTS),
    name: 'remove_wallet',
    inputs: () => [scAddress(OTHER)],
  },
  {
    label: 'issue',
    signer: WALLET,
    change: (onStage) => issueShares(CONTRACT_ID, MANAGER, HOLDER, BigInt(10), onStage, ENDPOINTS),
    name: 'issue',
    inputs: () => [scAddress(HOLDER), scI128(10)],
  },
  {
    label: 'send',
    signer: FRIEND,
    change: (onStage) => sendShares(CONTRACT_ID, HOLDER, OTHER, BigInt(3), onStage, ENDPOINTS),
    name: 'transfer',
    inputs: () => [scAddress(HOLDER), scAddress(OTHER), scI128(3)],
  },
  { label: 'pause', signer: WALLET, change: (onStage) => pauseShares(CONTRACT_ID, MANAGER, onStage, ENDPOINTS), name: 'pause', inputs: () => [] },
  { label: 'resume', signer: WALLET, change: (onStage) => resumeShares(CONTRACT_ID, MANAGER, onStage, ENDPOINTS), name: 'unpause', inputs: () => [] },
];

test('each change a page makes is its own one call of the contract, then waits for the wallet, and without a wallet nothing is sent', async () => {
  // These checks run in Node, where no Varial can be: the wallet step answers that, and nothing goes out.
  for (const { label, signer, change, name, inputs } of PAGE_CHANGES) {
    await onStandIn(async (network) => {
      const simulated = answerPrepare(network, { signer });
      const stages = [];
      assert.deepEqual(await change((stage) => stages.push(stage)), { ok: false, reason: 'wallet-missing', hash: null }, label);
      assert.deepEqual(stages, ['preparing', 'approving'], label);
      // What was prepared for the wallet: exactly this change's call, with exactly its inputs, from the wallet that signs.
      assert.equal(simulated.length, 1, label);
      assert.equal(simulated[0].source, signer.publicKey(), `${label}: the signing wallet sends it`);
      assert.equal(simulated[0].operations.length, 1, label);
      const call = invocationOf(simulated[0]);
      assert.equal(call.contract, CONTRACT_ID, label);
      assert.equal(call.name, name, label);
      assert.deepEqual(encoded(call.args), encoded(inputs()), label);
      assert.equal(wasSent(network), false, `${label}: nothing was sent`);
    });
  }
  // A change stopped before the network reports only its first step, and the stages are optional.
  await onStandIn(async (network) => {
    const stages = [];
    assert.deepEqual(await sendShares(CONTRACT_ID, HOLDER, OTHER, BigInt(0), (stage) => stages.push(stage), ENDPOINTS), {
      ok: false,
      reason: 'amount-not-positive',
      hash: null,
    });
    assert.deepEqual(stages, ['preparing']);
    assert.deepEqual(await issueShares(CONTRACT_ID, MANAGER, CONTRACT_ID, BigInt(1)), { ok: false, reason: 'invalid-address', hash: null });
    assert.equal(network.requests.length, 0);
  });
});

/** An issue prepared against the stand-in and signed by the manager's wallet, for the test network. */
async function signedIssue() {
  const setup = installFakeNetwork();
  try {
    answerPrepare(setup);
    const prepared = await prepareIssue(CONTRACT_ID, MANAGER, HOLDER, BigInt(10), ENDPOINTS);
    assert.equal(prepared.ok, true);
    return { signedXdr: signAs(WALLET, prepared.xdr), hash: readBack(prepared.xdr).hash().toString('hex') };
  } finally {
    setup.restore();
  }
}

test('a signed change is sent once, and keeps its reference only where it is or may be on the network', async () => {
  const { signedXdr, hash } = await signedIssue();
  await onStandIn(async (network) => {
    // Taken, not yet confirmed at the first look, confirmed at the second.
    network.rpc('sendTransaction', (params) => {
      assert.equal(params.transaction, signedXdr);
      return sendAnswer('PENDING', hash);
    });
    const looks = ['NOT_FOUND', 'SUCCESS'];
    network.rpc('getTransaction', () => transactionAnswer(looks.shift(), hash));
    assert.deepEqual(await sendSignedShares(signedXdr, ENDPOINTS), { ok: true, hash });
    assert.equal(network.requests.filter((request) => request.json.method === 'sendTransaction').length, 1);
  });
  await onStandIn(async (network) => {
    // Refused on the network with the contract's number (the limit was reached meanwhile): the explorer shows it.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () =>
      transactionAnswer('FAILED', hash, { diagnosticEventsXdr: [diagnosticContractError(SHARES_REFUSALS.pastTheLimit).toXDR('base64')] }),
    );
    assert.deepEqual(await sendSignedShares(signedXdr, ENDPOINTS), {
      ok: false,
      reason: 'call-refused',
      code: SHARES_REFUSALS.pastTheLimit,
      hash,
    });
  });
  await onStandIn(async (network) => {
    // Never confirmed within the wait: it may still go through, so it keeps its reference.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () => transactionAnswer('NOT_FOUND', hash));
    assert.deepEqual(await sendSignedShares(signedXdr, ENDPOINTS), { ok: false, reason: 'still-pending', hash });
  });
  await onStandIn(async (network) => {
    // The network did not take it: there is nothing to look up.
    network.rpc('sendTransaction', () => sendAnswer('TRY_AGAIN_LATER', hash));
    assert.deepEqual(await sendSignedShares(signedXdr, ENDPOINTS), { ok: false, reason: 'busy', hash: null });
  });
  await onStandIn(async (network) => {
    assert.deepEqual(await sendSignedShares('', ENDPOINTS), { ok: false, reason: 'not-a-transaction', hash: null });
    assert.equal(network.requests.length, 0);
  });
});
