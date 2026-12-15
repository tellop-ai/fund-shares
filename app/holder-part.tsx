'use client';

import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { isAccountAddress } from '../lib/stellar/network.ts';
import { sendShares } from '../lib/stellar/shares.ts';

import { ApprovalBadge } from './approval-badge.tsx';
import { CheckAgainButton } from './check-again.tsx';
import type { CheckAgain } from './check-again.tsx';
import { isManager, sendView } from './fund-view.ts';
import type { FundFacts, HoldingState, SendView } from './fund-view.ts';
import { OutcomeLine } from './outcome-line.tsx';
import { useShareChange } from './share-change.ts';
import type { ShareChangeState } from './share-change.ts';
import { readSharesText, shareProblemWords, sharesTextProblemWords, sharesWords } from './share-text.ts';
import { shortAddress } from './short-address.ts';
import { StatementLine } from './statement-line.tsx';
import { problemWords } from './stellar-problems.ts';
import { WaitButton } from './wait-button.tsx';
import type { ConnectedWallet } from './wallet-card.tsx';

/**
 * The holder's view, for every connected wallet: the shares it holds, whether
 * the fund manager has approved it, and a form that sends shares to another
 * approved wallet.
 *
 * The send form is drawn only where a send can go through (`sendView` in
 * `fund-view.ts`); otherwise one line says why sending rests. The contract has
 * the last word: a send to a wallet that is not approved, or of more shares
 * than the wallet holds, is refused before Varial opens, in that refusal's
 * own words (`share-text.ts`).
 *
 * Only the fund manager changes whether a wallet is approved, and shares
 * arrive from other wallets, so "Check again" stands under the holding: a
 * holder who asked for approval sees it arrive with one press.
 */

/**
 * Why the send form rests. The fund manager's own wallet starts not approved
 * too, and it approves itself, so it reads its own words. Each key is written
 * out, so Tellop's word checks see it.
 */
function restWords(view: Exclude<SendView, 'form'>, manager: boolean, locale: Locale): string {
  switch (view) {
    case 'not-approved':
      return manager ? t('fund.restManagerNotApproved', locale) : t('fund.restNotApproved', locale);
    case 'no-shares':
      return t('fund.restNoShares', locale);
    case 'paused':
      return t('fund.restPaused', locale);
  }
}

function SendForm(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly wallet: ConnectedWallet;
  readonly change: ShareChangeState;
  readonly check: CheckAgain;
  readonly onChanged: () => void;
}) {
  const { locale, wallet, change } = props;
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
      'send',
      (onStage) => sendShares(props.contractId, wallet.address, receiver, typed.shares, onStage),
      t('fund.sent', locale, { shares: sharesWords(typed.shares, locale), wallet: shortAddress(receiver) }),
    );
    if (!went) return;
    setAmount('');
    props.onChanged();
  };

  return (
    <form className="desk-form" noValidate onSubmit={submit}>
      <h4 className="font-heading">{t('fund.sendTitle', locale)}</h4>
      <Field data-invalid={toProblem !== null}>
        <FieldLabel htmlFor={`${ids}-to`}>{t('wallet.sendTo', locale)}</FieldLabel>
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
        <FieldDescription>{t('fund.sendToHint', locale)}</FieldDescription>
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
        {amountProblem === null ? null : <FieldError>{amountProblem}</FieldError>}
      </Field>
      <WaitButton busy={wallet.busy} locale={locale} type="submit" wait={change.wait}>
        {t('fund.sendAction', locale)}
      </WaitButton>
      <OutcomeLine check={props.check} locale={locale} outcome={change.outcome} resting={wallet.busy} />
    </form>
  );
}

export function HolderPart(props: {
  readonly locale: Locale;
  readonly contractId: string;
  readonly fund: FundFacts;
  readonly holding: HoldingState;
  readonly wallet: ConnectedWallet;
  /** Reads this wallet's holding again from nothing, on a press, when it could not be read. */
  readonly onReadHolding: () => void;
  /** "Check again" under a holding that is shown (`check-again.tsx`). */
  readonly check: CheckAgain;
  /** A send went through: the page reads the fund and the holding again, once. */
  readonly onChanged: () => void;
}) {
  const { locale, holding, wallet } = props;
  const titleId = useId();
  const send = useShareChange(locale, wallet.onBusy);
  const view = holding.kind === 'known' ? sendView(props.fund, holding) : null;

  return (
    <section aria-labelledby={titleId} className="desk" data-desk="holder">
      <h3 className="font-heading" id={titleId}>
        {t('fund.holderTitle', locale)}
      </h3>

      {holding.kind === 'reading' ? (
        <p className="statement-wait" role="status">
          <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />
          {t('fund.holdingReading', locale)}
        </p>
      ) : null}

      {holding.kind === 'problem' ? (
        <>
          <p className="fund-refusal" role="alert">
            {shareProblemWords(holding.problem, null, locale)}
          </p>
          <Button className="self-start" disabled={wallet.busy} onClick={props.onReadHolding} variant="outline">
            {t('wallet.tryAgain', locale)}
          </Button>
        </>
      ) : null}

      {holding.kind === 'known' ? (
        <dl className="statement-lines">
          <StatementLine label={t('fund.holdingShares', locale, { symbol: props.fund.symbol })}>{sharesWords(holding.shares, locale)}</StatementLine>
          <StatementLine label={t('fund.holdingApproval', locale)}>
            <ApprovalBadge approved={holding.approved} locale={locale} />
          </StatementLine>
        </dl>
      ) : null}

      {holding.kind === 'known' && holding.old ? (
        <p className="statement-note" role="status">
          {t('fund.mayBeOld', locale)}
        </p>
      ) : null}

      {view !== null && view !== 'form' ? <p className="fund-notice">{restWords(view, isManager(props.fund, wallet.address), locale)}</p> : null}

      {holding.kind === 'known' ? <CheckAgainButton check={props.check} locale={locale} resting={wallet.busy} /> : null}

      {/* A send pays the network's small fee: without test XLM the form waits, and says where to get some. */}
      {view === 'form' && wallet.testMoney === 'none' ? <p className="fund-notice">{t('fund.formsNeedTestMoney', locale)}</p> : null}

      {view === 'form' && wallet.testMoney === 'some' ? (
        <SendForm change={send} check={props.check} contractId={props.contractId} locale={locale} onChanged={props.onChanged} wallet={wallet} />
      ) : (
        // The form went away, as it does once the last share is sent: how the last send ended stays on the page.
        <OutcomeLine check={props.check} locale={locale} outcome={send.outcome} resting={wallet.busy} />
      )}
    </section>
  );
}
