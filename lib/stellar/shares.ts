/**
 * The app's calls to its `shares` contract (`contracts/shares/`): example fund
 * shares that only approved wallets can hold. The fund manager (the contract's
 * owner) approves and removes wallets, issues shares up to a fixed upper limit,
 * and pauses or resumes every movement. A holder sends their own shares to
 * another approved wallet. Shares are whole numbers, counted as a `bigint`.
 *
 * Built on the three general calls of `contract.ts`
 * (`docs/stellar/contracts.md`, "Calling it from the page"):
 *
 *  - {@link readShareCard}: the fund's own facts, six read-only questions;
 *  - {@link readHolding}: one wallet's shares and whether it is approved, two
 *    read-only questions;
 *  - `prepare...`: one change, prepared for the connected wallet to sign;
 *  - {@link approveWallet}, {@link removeWallet}, {@link issueShares},
 *    {@link sendShares}, {@link pauseShares} and {@link resumeShares}: one
 *    change prepared, signed in the wallet and sent, each step reported through
 *    `onStage` so the page can say what it waits for.
 *
 * Every answer is `{ ok: true, ... }` or `{ ok: false, reason, code? }`.
 * `reason` is one of `STELLAR_PROBLEMS`. `code` is the contract's own number
 * when it said no (`call-refused`): {@link SHARES_REFUSALS} names each one.
 * Every answer the network gives is checked for its shape before use.
 *
 * The contract's address comes from its record, through
 * `loadContractRecord('shares')` on the server. It is never written here.
 */

import { prepareCall, readContract, sendCall } from './contract.ts';
import type { ContractArgument } from './contract.ts';
import { signWithWallet } from './freighter.ts';
import { isAccountAddress, isContractAddress } from './network.ts';
import type { Endpoints, StellarProblem } from './network.ts';

/**
 * The numbers the contract answers when it refuses a call from a page. 900 and
 * 904 are the contract's own; the others are OpenZeppelin's, whose parts the
 * contract is made of. The page gives each number its own words.
 */
export const SHARES_REFUSALS = Object.freeze({
  /** A send of more shares than the sender holds. */
  notEnoughShares: 100,
  /** An issue so large that the shares cannot be counted: past the upper limit too. */
  sumTooLarge: 104,
  /** An issue that would pass the upper limit. */
  pastTheLimit: 106,
  /** The sender is not an approved wallet: never approved, or removed. */
  senderNotApproved: 113,
  /** An issue or a send of zero shares or fewer. */
  amountNotPositive: 900,
  /** The receiver of a send or an issue is not an approved wallet. */
  receiverNotApproved: 904,
  /** An issue or a send during a pause, or a pause during a pause. */
  paused: 1000,
  /** A resume when nothing is paused. */
  notPaused: 1001,
} as const);

/** The contract takes a name of at most 64 bytes, so no name it answers is longer than this. */
const MOST_NAME_CHARACTERS = 64;

/** The contract takes a short symbol of at most 12 bytes. */
const MOST_SYMBOL_CHARACTERS = 12;

/** A call that did not go ahead, and why. `code` is the contract's own number when it refused. */
export type SharesProblem = { readonly ok: false; readonly reason: StellarProblem; readonly code?: number };

export type ShareCardReading =
  | {
      readonly ok: true;
      /** The share's name, given when the contract was published ("Example Fund Share"). */
      readonly name: string;
      /** Its short symbol ("EFS"). */
      readonly symbol: string;
      /** The upper limit of shares, fixed when the contract was published. */
      readonly limit: bigint;
      /** The shares issued so far, never more than `limit`. */
      readonly issued: bigint;
      /** Whether every movement of shares is paused. */
      readonly paused: boolean;
      /** The fund manager's wallet: the only one that approves, removes, issues, pauses and resumes. */
      readonly manager: string;
    }
  | SharesProblem;

export type HoldingReading =
  | {
      readonly ok: true;
      /** The shares this wallet holds. */
      readonly shares: bigint;
      /** Whether this wallet is approved to receive and send shares. */
      readonly approved: boolean;
    }
  | SharesProblem;

export type PreparedShares = { readonly ok: true; readonly xdr: string } | SharesProblem;

/** How a change ended. `hash` is set when the change is, or may be, on the network. */
export type SharesChange =
  | { readonly ok: true; readonly hash: string }
  | (SharesProblem & { readonly hash: string | null });

/** The steps of a change, in order, named as the kit's waiting line names them (`app/wallet-wait.ts`). */
export type SharesStage = 'preparing' | 'approving' | 'sending';

const UNEXPECTED: SharesProblem = Object.freeze({ ok: false, reason: 'unexpected-answer' });
const NOT_A_WALLET: SharesProblem = Object.freeze({ ok: false, reason: 'invalid-address' });
const NOT_AN_AMOUNT: SharesProblem = Object.freeze({ ok: false, reason: 'amount-not-positive' });

/** A failed answer of `contract.ts`, with nothing but its reason and the contract's number. */
function problemOf(answer: { readonly reason: StellarProblem; readonly code?: number }): SharesProblem {
  return answer.code === undefined ? { ok: false, reason: answer.reason } : { ok: false, reason: answer.reason, code: answer.code };
}

function isText(value: unknown, most: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= most;
}

function isCount(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= BigInt(0);
}

const walletInput = (value: string): ContractArgument => ({ type: 'address', value });
const sharesInput = (value: bigint): ContractArgument => ({ type: 'i128', value });

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

/** The fund's facts: name, symbol, upper limit, shares issued, paused or not, and the manager. Nothing is signed. */
export async function readShareCard(contractId: string, endpoints?: Endpoints): Promise<ShareCardReading> {
  const [name, symbol, limit, issued, paused, manager] = await Promise.all([
    readContract(contractId, 'name', [], endpoints),
    readContract(contractId, 'symbol', [], endpoints),
    readContract(contractId, 'share_limit', [], endpoints),
    readContract(contractId, 'total_supply', [], endpoints),
    readContract(contractId, 'paused', [], endpoints),
    readContract(contractId, 'owner', [], endpoints),
  ]);
  if (!name.ok) return problemOf(name);
  if (!symbol.ok) return problemOf(symbol);
  if (!limit.ok) return problemOf(limit);
  if (!issued.ok) return problemOf(issued);
  if (!paused.ok) return problemOf(paused);
  if (!manager.ok) return problemOf(manager);
  if (!isText(name.value, MOST_NAME_CHARACTERS) || !isText(symbol.value, MOST_SYMBOL_CHARACTERS)) return UNEXPECTED;
  if (!isCount(limit.value) || limit.value === BigInt(0)) return UNEXPECTED;
  if (!isCount(issued.value) || issued.value > limit.value) return UNEXPECTED;
  if (typeof paused.value !== 'boolean') return UNEXPECTED;
  if (!isAccountAddress(manager.value) && !isContractAddress(manager.value)) return UNEXPECTED;
  return {
    ok: true,
    name: name.value,
    symbol: symbol.value,
    limit: limit.value,
    issued: issued.value,
    paused: paused.value,
    manager: manager.value,
  };
}

/** The shares `wallet` (`G...`) holds and whether it is approved. Nothing is signed. */
export async function readHolding(contractId: string, wallet: string, endpoints?: Endpoints): Promise<HoldingReading> {
  if (!isAccountAddress(wallet)) return NOT_A_WALLET;
  const [shares, approved] = await Promise.all([
    readContract(contractId, 'balance', [walletInput(wallet)], endpoints),
    readContract(contractId, 'is_approved', [walletInput(wallet)], endpoints),
  ]);
  if (!shares.ok) return problemOf(shares);
  if (!approved.ok) return problemOf(approved);
  if (!isCount(shares.value) || typeof approved.value !== 'boolean') return UNEXPECTED;
  return { ok: true, shares: shares.value, approved: approved.value };
}

/* ------------------------------------------------------------------------ */
/* Preparing a change                                                       */
/* ------------------------------------------------------------------------ */

/** One call of the contract, prepared for `signer`'s wallet. It is refused here when the contract would refuse it. */
async function prepareChange(
  contractId: string,
  method: string,
  inputs: readonly ContractArgument[],
  signer: string,
  endpoints?: Endpoints,
): Promise<PreparedShares> {
  const prepared = await prepareCall(contractId, method, inputs, signer, endpoints);
  return prepared.ok ? { ok: true, xdr: prepared.xdr } : problemOf(prepared);
}

/** The manager's approval of `wallet` (`G...`), prepared for the manager's wallet to sign. */
export async function prepareApproval(contractId: string, manager: string, wallet: string, endpoints?: Endpoints): Promise<PreparedShares> {
  if (!isAccountAddress(wallet)) return NOT_A_WALLET;
  return prepareChange(contractId, 'approve_wallet', [walletInput(wallet)], manager, endpoints);
}

/** The manager's removal of `wallet` (`G...`) from the approved wallets, prepared for the manager's wallet to sign. */
export async function prepareRemoval(contractId: string, manager: string, wallet: string, endpoints?: Endpoints): Promise<PreparedShares> {
  if (!isAccountAddress(wallet)) return NOT_A_WALLET;
  return prepareChange(contractId, 'remove_wallet', [walletInput(wallet)], manager, endpoints);
}

/** The manager's issue of `amount` new shares to the approved wallet `to` (`G...`), prepared for the manager's wallet to sign. */
export async function prepareIssue(
  contractId: string,
  manager: string,
  to: string,
  amount: bigint,
  endpoints?: Endpoints,
): Promise<PreparedShares> {
  if (!isAccountAddress(to)) return NOT_A_WALLET;
  if (typeof amount !== 'bigint' || amount <= BigInt(0)) return NOT_AN_AMOUNT;
  return prepareChange(contractId, 'issue', [walletInput(to), sharesInput(amount)], manager, endpoints);
}

/** A holder's send of `amount` of their own shares to the approved wallet `to` (`G...`), prepared for the holder's wallet to sign. */
export async function prepareSend(
  contractId: string,
  from: string,
  to: string,
  amount: bigint,
  endpoints?: Endpoints,
): Promise<PreparedShares> {
  if (!isAccountAddress(to)) return NOT_A_WALLET;
  if (typeof amount !== 'bigint' || amount <= BigInt(0)) return NOT_AN_AMOUNT;
  return prepareChange(contractId, 'transfer', [walletInput(from), walletInput(to), sharesInput(amount)], from, endpoints);
}

/** The manager's pause of every movement of shares, prepared for the manager's wallet to sign. */
export function preparePause(contractId: string, manager: string, endpoints?: Endpoints): Promise<PreparedShares> {
  return prepareChange(contractId, 'pause', [], manager, endpoints);
}

/** The manager's resume after a pause, prepared for the manager's wallet to sign. */
export function prepareResume(contractId: string, manager: string, endpoints?: Endpoints): Promise<PreparedShares> {
  return prepareChange(contractId, 'unpause', [], manager, endpoints);
}

/* ------------------------------------------------------------------------ */
/* Signing and sending a change                                             */
/* ------------------------------------------------------------------------ */

/**
 * Sends what the wallet signed and waits a bounded time. A change that may
 * still go through is `still-pending` and keeps its `hash`. A change refused
 * on the network keeps its `hash` too, because the explorer shows it. A change
 * the network never took has none.
 */
export async function sendSignedShares(signedXdr: string, endpoints?: Endpoints): Promise<SharesChange> {
  const sent = await sendCall(signedXdr, endpoints);
  if (sent.ok) return { ok: true, hash: sent.hash };
  const hash = sent.hash ?? null;
  if (sent.status === 'pending') return { ok: false, reason: 'still-pending', hash };
  return { ...problemOf(sent), hash: sent.status === 'failed' ? hash : null };
}

/** One change from start to end: prepared, signed in `signer`'s wallet, sent. */
async function makeChange(
  signer: string,
  prepare: () => Promise<PreparedShares>,
  onStage: (stage: SharesStage) => void,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  onStage('preparing');
  const prepared = await prepare();
  if (!prepared.ok) return { ...prepared, hash: null };
  onStage('approving');
  const signed = await signWithWallet(prepared.xdr, signer);
  if (!signed.ok) return { ok: false, reason: signed.reason, hash: null };
  onStage('sending');
  return sendSignedShares(signed.signedXdr, endpoints);
}

const NO_STAGES = (): void => {};

/** The manager approves `wallet`, so that it can receive and send shares. */
export function approveWallet(
  contractId: string,
  manager: string,
  wallet: string,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(manager, () => prepareApproval(contractId, manager, wallet, endpoints), onStage, endpoints);
}

/** The manager removes `wallet` from the approved wallets. It keeps its shares but cannot send or receive. */
export function removeWallet(
  contractId: string,
  manager: string,
  wallet: string,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(manager, () => prepareRemoval(contractId, manager, wallet, endpoints), onStage, endpoints);
}

/** The manager issues `amount` new shares to the approved wallet `to`, never past the upper limit. */
export function issueShares(
  contractId: string,
  manager: string,
  to: string,
  amount: bigint,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(manager, () => prepareIssue(contractId, manager, to, amount, endpoints), onStage, endpoints);
}

/** A holder sends `amount` of their own shares to the approved wallet `to`. */
export function sendShares(
  contractId: string,
  from: string,
  to: string,
  amount: bigint,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(from, () => prepareSend(contractId, from, to, amount, endpoints), onStage, endpoints);
}

/** The manager pauses every movement of shares: nothing is issued or sent until a resume. */
export function pauseShares(
  contractId: string,
  manager: string,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(manager, () => preparePause(contractId, manager, endpoints), onStage, endpoints);
}

/** The manager resumes the movement of shares after a pause. */
export function resumeShares(
  contractId: string,
  manager: string,
  onStage: (stage: SharesStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<SharesChange> {
  return makeChange(manager, () => prepareResume(contractId, manager, endpoints), onStage, endpoints);
}
