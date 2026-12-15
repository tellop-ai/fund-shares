'use client';

import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { isAccountAddress } from '../lib/stellar/network.ts';
import { approveWallet, issueShares, pauseShares, readHolding, removeWallet, resumeShares } from '../lib/stellar/shares.ts';
import type { HoldingReading } from '../lib/stellar/shares.ts';

import type { CheckAgain } from './check-again.tsx';
import { issueView } from './fund-view.ts';
import type { FundFacts, IssueView } from './fund-view.ts';
import { OutcomeLine } from './outcome-line.tsx';
import { useShareChange } from './share-change.ts';
import type { ShareChangeState } from './share-change.ts';
import { readSharesText, shareProblemWords, sharesTextProblemWords, sharesWords } from './share-text.ts';
import { shortAddress } from './short-address.ts';
import { problemWords } from './stellar-problems.ts';
import { WaitButton } from './wait-button.tsx';
import type { ConnectedWallet } from './wallet-card.tsx';

/**
 * The manager's view, drawn only for the fund manager's own wallet (the
 * contract takes these changes from no other wallet): check, approve and
 * remove a wallet, issue shares up to the upper limit, and pause or resume
 * every movement.
 *
 * The contract keeps one yes or no for each wallet and no list of them, so
 * the manager checks one wallet at a time. An issue form is drawn only where
 * an issue can go through (`issueView` in `fund-view.ts`). Each change needs a
 * little test XLM for the network's fee, so the forms wait until the wallet
 * has some; the wallet card above offers it, and the desk says so.
 *
 * A change that did not go through, and may have left the page out of date,
 * ends in a line with "Check again" (`outcome-line.tsx`).
 */

const UNEXPECTED: HoldingReading = Object.freeze({ ok: false, reason: 'unexpected-answer' });

/** What "Check" found out about one wallet. */
type Checked =
  | { readonly kind: 'reading' }
  | { readonly kind: 'known'; readonly wallet: string; readonly shares: bigint; readonly approved: boolean }
  | { readonly kind: 'problem'; readonly words: string };

/** Check a wallet, approve it or remove it: one field, three buttons. */
function WalletListForm(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly wallet: ConnectedWallet;
  readonly check: CheckAgain;
  readonly onChanged: () => void;
}) {
  const { locale, wallet, contractId } = props;
  const ids = useId();
  const [typed, setTyped] = useState('');
  const [typedProblem, setTypedProblem] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [pressed, setPressed] = useState<'approve' | 'remove' | null>(null);
  const change = useShareChange(locale, wallet.onBusy);

  /** The typed wallet when it is one; otherwise the field says what is wrong and nothing goes ahead. */
  const typedWallet = (): string | null => {
    const address = typed.trim();
    const right = isAccountAddress(address);
    setTypedProblem(right ? null : problemWords('invalid-address', locale));
    setChecked(null);
    change.clear();
    return right ? address : null;
  };

  const check = async () => {
    if (wallet.busy) return;
    const address = typedWallet();
    if (address === null) return;
    setChecked({ kind: 'reading' });
    wallet.onBusy(true);
    const answer = await readHolding(contractId, address).catch(() => UNEXPECTED);
    wallet.onBusy(false);
    setChecked(
      answer.ok
        ? { kind: 'known', wallet: address, shares: answer.shares, approved: answer.approved }
        : { kind: 'problem', words: shareProblemWords(answer, null, locale) },
    );
  };

  const approve = async () => {
    if (wallet.busy) return;
    const address = typedWallet();
    if (address === null) return;
    setPressed('approve');
    const went = await change.start(
      'approve',
      (onStage) => approveWallet(contractId, wallet.address, address, onStage),
      t('fund.approved', locale, { wallet: shortAddress(address) }),
    );
    if (went) props.onChanged();
  };

  const remove = async () => {
    if (wallet.busy) return;
    const address = typedWallet();
    if (address === null) return;
    setPressed('remove');
    const went = await change.start(
      'remove',
      (onStage) => removeWallet(contractId, wallet.address, address, onStage),
      t('fund.removed', locale, { wallet: shortAddress(address) }),
    );
    if (went) props.onChanged();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void check();
  };

  return (
    <form className="desk-form" noValidate onSubmit={submit}>
      <h4 className="font-heading">{t('fund.listTitle', locale)}</h4>
      <p className="statement-note">{t('fund.listIntro', locale)}</p>
      <Field data-invalid={typedProblem !== null}>
        <FieldLabel htmlFor={`${ids}-wallet`}>{t('fund.listWallet', locale)}</FieldLabel>
        <Input
          aria-invalid={typedProblem !== null}
          autoCapitalize="characters"
          autoComplete="off"
          disabled={wallet.busy}
          id={`${ids}-wallet`}
          onChange={(event) => setTyped(event.target.value)}
          spellCheck={false}
          value={typed}
        />
        <FieldDescription>{t('fund.listWalletHint', locale)}</FieldDescription>
        {typedProblem === null ? null : <FieldError>{typedProblem}</FieldError>}
      </Field>
      <div className="flex flex-wrap items-start gap-3">
        <Button disabled={wallet.busy} type="submit" variant="outline">
          {checked?.kind === 'reading' ? t('fund.checking', locale) : t('fund.checkAction', locale)}
        </Button>
        <WaitButton busy={wallet.busy} locale={locale} onClick={() => void approve()} wait={pressed === 'approve' ? change.wait : null}>
          {t('fund.approveAction', locale)}
        </WaitButton>
        <WaitButton
          busy={wallet.busy}
          locale={locale}
          onClick={() => void remove()}
          variant="outline"
          wait={pressed === 'remove' ? change.wait : null}
        >
          {t('fund.removeAction', locale)}
        </WaitButton>
      </div>
      {checked?.kind === 'known' ? (
        <p className="fund-answer" role="status">
          {checked.approved
            ? t('fund.checkedApproved', locale, { wallet: shortAddress(checked.wallet), shares: sharesWords(checked.shares, locale) })
            : t('fund.checkedNotApproved', locale, { wallet: shortAddress(checked.wallet), shares: sharesWords(checked.shares, locale) })}
        </p>
      ) : null}
      {checked?.kind === 'problem' ? (
        <p className="fund-refusal" role="alert">
          {checked.words}
        </p>
      ) : null}
      <OutcomeLine check={props.check} locale={locale} outcome={change.outcome} resting={wallet.busy} />
      <p className="statement-note">{t('fund.removeNote', locale)}</p>
    </form>
  );
}

/** Why the issue form rests. Each key is written out, so Tellop's word checks see it. */
function issueRestWords(view: Exclude<IssueView, 'form'>, fund: FundFacts, locale: Locale): string {
  switch (view) {
    case 'all-issued':
      return t('fund.restAllIssued', locale, { limit: sharesWords(fund.limit, locale) });
    case 'paused':
      return t('fund.restIssuePaused', locale);
  }
}

function IssueForm(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly fund: FundFacts;
  readonly wallet: ConnectedWallet;
  readonly change: ShareChangeState;
  readonly check: CheckAgain;
  readonly onChanged: () => void;
}) {
  const { locale, wallet, fund, change } = props;
  const ids = useId();
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [toProblem, setToProblem] = useState<string | null>(null);
  const [amountProblem, setAmountProblem] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (wallet.busy) return;
    const receiver = to.trim();
    const typed = readSharesText(amount);
    const receiverWords = isAccountAddress(receiver) ? null : problemWords('invalid-address', locale);
    setToProblem(receiverWords);
    setAmountProblem(typed.ok ? null : sharesTextProblemWords(typed.problem, locale));
    change.clear();
    if (receiverWords !== null || !typed.ok) return;
    const went = await change.start(
      'issue',
      (onStage) => issueShares(props.contractId, wallet.address, receiver, typed.shares, onStage),
      t('fund.issued', locale, { shares: sharesWords(typed.shares, locale), wallet: shortAddress(receiver) }),
      fund.left,
    );
    if (!went) return;
    setAmount('');
    props.onChanged();
  };

  return (
    <form className="desk-form" noValidate onSubmit={submit}>
      <h4 className="font-heading">{t('fund.issueTitle', locale)}</h4>
      <Field data-invalid={toProblem !== null}>
        <FieldLabel htmlFor={`${ids}-to`}>{t('fund.issueTo', locale)}</FieldLabel>
        <Input
          aria-invalid={toProblem !== null}
          autoCapitalize="characters"
          autoComplete="off"
          disabled={change.wait !== null}
          id={`${ids}-to`}
          onChange={(event) => setTo(event.target.value)}
          spellCheck={false}
          value={to}
        />
        <FieldDescription>{t('fund.issueToHint', locale)}</FieldDescription>
        {toProblem === null ? null : <FieldError>{toProblem}</FieldError>}
      </Field>
      <Field data-invalid={amountProblem !== null}>
        <FieldLabel htmlFor={`${ids}-amount`}>{t('fund.sharesLabel', locale)}</FieldLabel>
        <Input
          aria-invalid={amountProblem !== null}
          autoComplete="off"
          disabled={change.wait !== null}
          id={`${ids}-amount`}
          inputMode="numeric"
          onChange={(event) => setAmount(event.target.value)}
          value={amount}
        />
        <FieldDescription>{t('fund.issueLeft', locale, { left: sharesWords(fund.left, locale) })}</FieldDescription>
        {amountProblem === null ? null : <FieldError>{amountProblem}</FieldError>}
      </Field>
      <WaitButton busy={wallet.busy} locale={locale} type="submit" wait={change.wait}>
        {t('fund.issueAction', locale)}
      </WaitButton>
      <OutcomeLine check={props.check} locale={locale} outcome={change.outcome} resting={wallet.busy} />
    </form>
  );
}

/** Pause every movement of shares, or resume it: one button, named for what a press does now. */
function PauseSwitch(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly fund: FundFacts;
  readonly wallet: ConnectedWallet;
  readonly check: CheckAgain;
  readonly onChanged: () => void;
}) {
  const { locale, wallet, fund } = props;
  const change = useShareChange(locale, wallet.onBusy);

  const press = async () => {
    if (wallet.busy) return;
    const went = fund.paused
      ? await change.start('resume', (onStage) => resumeShares(props.contractId, wallet.address, onStage), t('fund.resumedDone', locale))
      : await change.start('pause', (onStage) => pauseShares(props.contractId, wallet.address, onStage), t('fund.pausedDone', locale));
    if (went) props.onChanged();
  };

  return (
    <div className="desk-form">
      <h4 className="font-heading">{t('fund.pauseTitle', locale)}</h4>
      <p className="statement-note">{fund.paused ? t('fund.pauseOn', locale) : t('fund.pauseOff', locale)}</p>
      <WaitButton busy={wallet.busy} locale={locale} onClick={() => void press()} variant="outline" wait={change.wait}>
        {fund.paused ? t('fund.resumeAction', locale) : t('fund.pauseAction', locale)}
      </WaitButton>
      <OutcomeLine check={props.check} locale={locale} outcome={change.outcome} resting={wallet.busy} />
    </div>
  );
}

export function ManagerPart(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly fund: FundFacts;
  readonly wallet: ConnectedWallet;
  /** The page's "Check again", for the line of a change that may have left the page out of date. */
  readonly check: CheckAgain;
  /** A change went through: the page reads the fund and the holding again, once. */
  readonly onChanged: () => void;
}) {
  const { locale, wallet, fund, check } = props;
  const titleId = useId();
  const issueChange = useShareChange(locale, wallet.onBusy);
  const issue = issueView(fund);

  return (
    <section aria-labelledby={titleId} className="desk" data-desk="manager">
      <h3 className="font-heading" id={titleId}>
        {t('fund.managerTitle', locale)}
      </h3>
      <p className="statement-note">{t('fund.managerIntro', locale)}</p>
      {/* Every change here pays the network's small fee: without test XLM the forms wait, and the desk says where to get some. */}
      {wallet.testMoney === 'none' ? <p className="fund-notice">{t('fund.formsNeedTestMoney', locale)}</p> : null}
      {wallet.testMoney === 'some' ? (
        <>
          <WalletListForm check={check} contractId={props.contractId} locale={locale} onChanged={props.onChanged} wallet={wallet} />
          {issue === 'form' ? (
            <IssueForm
              change={issueChange}
              check={check}
              contractId={props.contractId}
              fund={fund}
              locale={locale}
              onChanged={props.onChanged}
              wallet={wallet}
            />
          ) : (
            <div className="desk-form">
              <h4 className="font-heading">{t('fund.issueTitle', locale)}</h4>
              <p className="statement-note">{issueRestWords(issue, fund, locale)}</p>
              {/* The form went away, as it does once the last share is issued: how the last issue ended stays on the page. */}
              <OutcomeLine check={check} locale={locale} outcome={issueChange.outcome} resting={wallet.busy} />
            </div>
          )}
          <PauseSwitch check={check} contractId={props.contractId} fund={fund} locale={locale} onChanged={props.onChanged} wallet={wallet} />
        </>
      ) : null}
    </section>
  );
}
