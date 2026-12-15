'use client';

import { ArrowUpRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { connectWallet, freighterStatus, insideTellopPreview } from '../lib/stellar/freighter.ts';
import type { ConnectResult } from '../lib/stellar/freighter.ts';
import { fundWithTestMoney } from '../lib/stellar/friendbot.ts';
import { loadBalances } from '../lib/stellar/horizon.ts';
import { balanceToStroops, formatTestMoney } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import { OutcomeLine } from './outcome-line.tsx';
import type { Outcome } from './outcome-line.tsx';
import { shortAddress } from './short-address.ts';
import { StatementLine } from './statement-line.tsx';
import { problemWords } from './stellar-problems.ts';
import { WaitButton, useWait } from './wait-button.tsx';
import type { ChangeWait } from './wallet-wait.ts';

/**
 * The kit's wallet card, and the app's one way to a wallet: it finds Varial,
 * connects it, checks its network, reads its test XLM and offers free test XLM.
 * The kit's form that sends test XLM is taken out, because no test XLM moves
 * in this app; in its place the card hands the connected wallet to the app's
 * own part ({@link ConnectedWallet}), drawn as its `children`.
 *
 * {@link WalletCard} finds things out and {@link WalletCardView} draws them,
 * so the checks in `tests/` can draw every state with no wallet and no network.
 * A button that works with the wallet is `wait-button.tsx`, and the line that
 * says how its work ended is `outcome-line.tsx`.
 *
 * The rules it keeps (`AGENTS.md`, section 11):
 *  - As the page loads, the only question is `freighterStatus()`, and only its
 *    `available` is used. The wallet's test XLM waits until the person
 *    connects, and everything else waits for a press.
 *  - Inside Tellop's preview no wallet can run: the card shows the one-line
 *    hint to open the app in a browser, and no button to connect.
 *  - No wallet, not connected, another network and no test XLM yet are
 *    ordinary states, shown in words and never written to the console.
 */

const VARIAL_SITE = 'https://varialwallet.com/';

/** The person's wallet, as far as the page has found out. */
export type WalletState =
  /** Not looked yet: the first paint, on the server and in the browser alike. */
  | { readonly kind: 'checking' }
  /** Inside Tellop's preview, where no wallet can run. */
  | { readonly kind: 'preview' }
  /** No Varial in this browser. */
  | { readonly kind: 'missing' }
  /** Varial is here; not connected on this visit. */
  | { readonly kind: 'ready'; readonly problem: StellarProblem | null }
  /** Waiting for the person to answer Varial. */
  | { readonly kind: 'connecting' }
  | { readonly kind: 'wrong-network'; readonly address: string; readonly busy: boolean }
  | { readonly kind: 'connected'; readonly address: string };

/** The connected wallet's test XLM. */
export type TestMoneyState =
  | { readonly kind: 'reading' }
  | { readonly kind: 'not-funded' }
  | { readonly kind: 'funded'; readonly testMoney: string }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** What the card hands the app's own part once a wallet is connected on the test network. */
export type ConnectedWallet = {
  readonly address: string;
  /**
   * The wallet's test XLM, which pays the network's small fee for a change:
   * `some` once it has any, `none` before its free test XLM, `unknown` when
   * the reading failed (the card says so itself and offers to try again).
   */
  readonly testMoney: 'reading' | 'none' | 'some' | 'unknown';
  /** True while any wallet button works: every other button rests. */
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  /** A change went through and paid its fee: the card reads the wallet's test XLM again, once. */
  readonly onFeePaid: () => void;
};

function afterConnect(answer: ConnectResult): WalletState {
  if (answer.ok) return { kind: 'connected', address: answer.address };
  if (answer.reason === 'wrong-network') return { kind: 'wrong-network', address: answer.address, busy: false };
  if (answer.reason === 'wallet-missing') return { kind: 'missing' };
  if (answer.reason === 'open-in-browser') return { kind: 'preview' };
  return { kind: 'ready', problem: answer.reason };
}

function testMoneyWords(amount: string, locale: Locale): string {
  const stroops = balanceToStroops(amount);
  const readable = stroops === null ? amount : formatDecimal(formatTestMoney(stroops), locale);
  return t('stellar.testMoney', locale, { amount: readable });
}

function testMoneyOf(balance: TestMoneyState): ConnectedWallet['testMoney'] {
  if (balance.kind === 'funded') return 'some';
  if (balance.kind === 'not-funded') return 'none';
  return balance.kind === 'reading' ? 'reading' : 'unknown';
}

/** The wallet card, drawn from what {@link WalletCard} has found out. */
export function WalletCardView(props: {
  readonly locale: Locale;
  /** The words under the card's title: what a connected wallet does in this app. */
  readonly intro: string;
  readonly wallet: WalletState;
  readonly balance: TestMoneyState;
  readonly busy: boolean;
  readonly connectWait: ChangeWait | null;
  readonly fundingWait: ChangeWait | null;
  readonly fundingProblem: StellarProblem | null;
  readonly fundingOutcome: Outcome | null;
  readonly onConnect: () => void;
  readonly onGetTestMoney: (address: string) => void;
  readonly onReadBalance: (address: string) => void;
  readonly onBusy: (busy: boolean) => void;
  readonly onFeePaid: (address: string) => void;
  /** The app's own part, drawn under the wallet's lines once it is connected. */
  readonly children?: (connected: ConnectedWallet) => ReactNode;
}) {
  const { locale, wallet, balance, busy } = props;
  return (
    <Card className="fund-panel" data-stellar-wallet-panel="">
      <CardHeader>
        <CardTitle>
          <h2 className="font-heading">{t('wallet.title', locale)}</h2>
        </CardTitle>
        <CardDescription>{props.intro}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {wallet.kind === 'checking' ? (
          <p className="statement-wait" role="status">
            <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />
            {t('wallet.checking', locale)}
          </p>
        ) : null}

        {wallet.kind === 'preview' ? <p className="fund-notice">{problemWords('open-in-browser', locale)}</p> : null}

        {wallet.kind === 'missing' ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0">{problemWords('wallet-missing', locale)}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled>{t('wallet.connect', locale)}</Button>
              {/* The one thing a person can do here, so the link has the kit's button look. It stays a link: it opens Varial's own site. */}
              <a className={cn(buttonVariants({ variant: 'outline' }), 'fund-link-button')} href={VARIAL_SITE} rel="noopener noreferrer" target="_blank">
                {t('wallet.getFreighter', locale)}
                <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}

        {wallet.kind === 'ready' || wallet.kind === 'connecting' ? (
          <div className="flex flex-col items-start gap-3">
            {wallet.kind === 'ready' && wallet.problem !== null ? (
              <p className="fund-refusal" role="alert">
                {problemWords(wallet.problem, locale)}
              </p>
            ) : null}
            <WaitButton busy={wallet.kind === 'connecting'} locale={locale} onClick={props.onConnect} wait={props.connectWait}>
              {t('wallet.connect', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'wrong-network' ? (
          <div className="flex flex-col items-start gap-3">
            <dl className="statement-lines self-stretch">
              <StatementLine label={t('wallet.address', locale)} title={wallet.address}>
                {shortAddress(wallet.address)}
              </StatementLine>
            </dl>
            <p className="fund-notice" role="alert">
              {t('wallet.wrongNetwork', locale)}
            </p>
            <WaitButton busy={wallet.busy} locale={locale} onClick={props.onConnect} variant="outline" wait={props.connectWait}>
              {t('wallet.checkAgain', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'connected' ? (
          <>
            <dl className="statement-lines">
              <StatementLine label={t('wallet.address', locale)} title={wallet.address}>
                {shortAddress(wallet.address)}
              </StatementLine>
              <StatementLine label={t('wallet.balance', locale)}>
                {balance.kind === 'funded' ? testMoneyWords(balance.testMoney, locale) : null}
                {balance.kind === 'not-funded' ? testMoneyWords('0', locale) : null}
                {balance.kind === 'reading' ? (
                  <span className="text-muted-foreground" role="status">
                    {t('wallet.balanceReading', locale)}
                  </span>
                ) : null}
              </StatementLine>
            </dl>

            <OutcomeLine locale={locale} outcome={props.fundingOutcome} />

            {balance.kind === 'not-funded' ? (
              <div className="flex flex-col items-start gap-3">
                <p className="fund-notice">{t('fund.feeNeedsTestMoney', locale)}</p>
                {props.fundingProblem === null ? null : (
                  <p className="fund-refusal" role="alert">
                    {problemWords(props.fundingProblem, locale)}
                  </p>
                )}
                <WaitButton busy={busy} locale={locale} onClick={() => props.onGetTestMoney(wallet.address)} wait={props.fundingWait}>
                  {t('wallet.getTestMoney', locale)}
                </WaitButton>
              </div>
            ) : null}

            {balance.kind === 'problem' ? (
              <div className="flex flex-col items-start gap-3">
                <p className="fund-refusal" role="alert">
                  {problemWords(balance.reason, locale)}
                </p>
                <Button disabled={busy} onClick={() => props.onReadBalance(wallet.address)} variant="outline">
                  {t('wallet.tryAgain', locale)}
                </Button>
              </div>
            ) : null}

            {props.children === undefined
              ? null
              : props.children({
                  address: wallet.address,
                  testMoney: testMoneyOf(balance),
                  busy,
                  onBusy: props.onBusy,
                  onFeePaid: () => props.onFeePaid(wallet.address),
                })}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** The wallet card with its own state: it looks for Varial as the page opens, and everything else waits for a press. */
export function WalletCard(props: {
  readonly locale: Locale;
  readonly intro: string;
  readonly children?: (connected: ConnectedWallet) => ReactNode;
}) {
  const { locale } = props;
  const [wallet, setWallet] = useState<WalletState>({ kind: 'checking' });
  const [balance, setBalance] = useState<TestMoneyState>({ kind: 'reading' });
  const [fundingProblem, setFundingProblem] = useState<StellarProblem | null>(null);
  const [fundingOutcome, setFundingOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const connectWait = useWait();
  const fundingWait = useWait();
  const balanceTurn = useRef(0);

  useEffect(() => {
    if (insideTellopPreview()) {
      setWallet({ kind: 'preview' });
      return undefined;
    }
    let wanted = true;
    void freighterStatus().then((status) => {
      if (wanted) setWallet(status.available ? { kind: 'ready', problem: null } : { kind: 'missing' });
    });
    return () => {
      wanted = false;
    };
  }, []);

  const readBalance = useCallback((address: string, keep: boolean) => {
    balanceTurn.current += 1;
    const turn = balanceTurn.current;
    if (!keep) setBalance({ kind: 'reading' });
    void loadBalances(address).then((answer) => {
      if (turn !== balanceTurn.current) return;
      if (!answer.ok) setBalance({ kind: 'problem', reason: answer.reason });
      else setBalance(answer.state === 'funded' ? { kind: 'funded', testMoney: answer.testMoney } : { kind: 'not-funded' });
    });
  }, []);

  /**
   * After a change paid its fee: one more reading, and what is shown stays
   * unless the new reading has a figure. A reading that fails here must not
   * take the app's forms away, with the line that says how the change ended.
   */
  const readBalanceAfterFee = useCallback((address: string) => {
    balanceTurn.current += 1;
    const turn = balanceTurn.current;
    void loadBalances(address).then((answer) => {
      if (turn !== balanceTurn.current || !answer.ok || answer.state !== 'funded') return;
      setBalance({ kind: 'funded', testMoney: answer.testMoney });
    });
  }, []);

  const connect = async () => {
    setWallet(wallet.kind === 'wrong-network' ? { ...wallet, busy: true } : { kind: 'connecting' });
    const answer = await connectWait.run((onStage) => {
      onStage('connecting');
      return connectWallet();
    });
    const next = afterConnect(answer);
    setWallet(next);
    if (next.kind === 'connected') readBalance(next.address, false);
  };

  const getTestMoney = async (address: string) => {
    setFundingProblem(null);
    const answer = await fundingWait.run((onStage) => {
      onStage('funding');
      return fundWithTestMoney(address);
    }, setBusy);
    setFundingProblem(answer.ok ? null : answer.reason);
    if (!answer.ok) return;
    if (answer.state === 'funded') setFundingOutcome({ ok: true, hash: answer.hash, words: t('wallet.funded', locale) });
    readBalance(address, true);
  };

  return (
    <WalletCardView
      balance={balance}
      busy={busy}
      connectWait={connectWait.wait}
      fundingOutcome={fundingOutcome}
      fundingProblem={fundingProblem}
      fundingWait={fundingWait.wait}
      intro={props.intro}
      locale={locale}
      onBusy={setBusy}
      onConnect={() => void connect()}
      onFeePaid={readBalanceAfterFee}
      onGetTestMoney={(address) => void getTestMoney(address)}
      onReadBalance={(address) => readBalance(address, false)}
      wallet={wallet}
    >
      {props.children}
    </WalletCardView>
  );
}
