'use client';

import { useId } from 'react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress, ProgressLabel, ProgressValue } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

import { ApprovalBadge } from './approval-badge.tsx';
import { CheckAgainButton } from './check-again.tsx';
import type { CheckAgain } from './check-again.tsx';
import { EXAMPLE_HOLDERS, EXAMPLE_ISSUED, EXAMPLE_LIMIT, EXAMPLE_MANAGER } from './example-fund.ts';
import { issuedPercent } from './fund-view.ts';
import type { StatementView } from './fund-view.ts';
import { sharesNumber, sharesWords } from './share-text.ts';
import { shortAddress } from './short-address.ts';
import { StatementLine } from './statement-line.tsx';
import { problemWords } from './stellar-problems.ts';

/**
 * The share register, which the code calls the fund's statement: the share's
 * name and symbol, a bar of the shares issued against the upper limit with
 * its three figures (issued, left, the limit), whether movements are open or
 * paused, and the fund manager's wallet. It draws exactly one of the states
 * `statementView` (`fund-view.ts`) decides:
 *
 *  - not published: an example register with a ledger of example wallets,
 *    stamped as an example, that needs no network;
 *  - reading;
 *  - shown, with "Check again": other wallets change a fund, and the page
 *    reads it again only on a press. While the manager has paused the fund, a
 *    "Paused" seal lies across the register. While no share is issued yet, a
 *    note says what comes next;
 *  - gone: the test network was cleared, and how to bring the fund back;
 *  - any other reason the fund could not be read, in the kit's words.
 *
 * Reading again is a press, never a timer. How it looks is `globals.css`
 * ("The Fund Shares page"): a ruled sheet, like a page of a bank's register.
 * The bar is the kit's progress piece and the ledger is the kit's table.
 */

/** No shares at all. `BigInt(...)`, not a literal: the kit targets ES2017. */
const NO_SHARES = BigInt(0);

/** What the register's figures are drawn from: the real fund, or the example. */
type Lines = {
  readonly limit: bigint;
  readonly issued: bigint;
  readonly left: bigint;
  readonly paused: boolean;
  /** The manager's wallet as shown, and the whole address when there is one. */
  readonly manager: string;
  readonly managerTitle?: string;
};

/** One figure under the bar: what it counts, and the count. */
function Figure({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="statement-figure">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The bar and its figures. The filled part is the shares issued, the empty
 * part is what is left to issue, and the mark at the bar's end is the upper
 * limit. The three figures stand under the part of the bar they count.
 */
function StatementLines({ lines, locale }: { readonly lines: Lines; readonly locale: Locale }) {
  return (
    <>
      <div className="statement-meter">
        <Progress
          className="statement-bar"
          format={{ style: 'percent', maximumFractionDigits: 2 }}
          locale={locale}
          max={1}
          value={issuedPercent(lines.issued, lines.limit) / 100}
        >
          <ProgressLabel>{t('fund.barLabel', locale)}</ProgressLabel>
          <ProgressValue />
        </Progress>
        <dl className="statement-figures">
          <Figure label={t('fund.lineIssued', locale)}>{sharesWords(lines.issued, locale)}</Figure>
          <Figure label={t('fund.lineLeft', locale)}>{sharesWords(lines.left, locale)}</Figure>
          <Figure label={t('fund.lineLimit', locale)}>{sharesWords(lines.limit, locale)}</Figure>
        </dl>
      </div>
      <dl className="statement-lines">
        <StatementLine label={t('fund.lineMovements', locale)}>
          {lines.paused ? t('fund.movementsPaused', locale) : t('fund.movementsOpen', locale)}
        </StatementLine>
        <StatementLine label={t('fund.lineManager', locale)} title={lines.managerTitle}>
          {lines.manager}
        </StatementLine>
      </dl>
    </>
  );
}

function Head(props: { readonly titleId: string; readonly locale: Locale; readonly name?: string; readonly symbol?: string; readonly children?: ReactNode }) {
  const { locale } = props;
  return (
    <header className="statement-head">
      {props.name === undefined ? (
        <h2 className="font-heading" id={props.titleId}>
          {t('fund.statementTitle', locale)}
        </h2>
      ) : (
        <>
          <p className="statement-kicker">{t('fund.statementTitle', locale)}</p>
          <h2 className="font-heading" id={props.titleId}>
            {props.name} <span className="statement-symbol">{props.symbol}</span>
          </h2>
        </>
      )}
      {props.children === undefined ? null : <div className="statement-mark">{props.children}</div>}
    </header>
  );
}

function ExampleStatement({ titleId, locale }: { readonly titleId: string; readonly locale: Locale }) {
  return (
    <>
      <Head locale={locale} name={t('fund.exampleName', locale)} symbol={t('fund.exampleSymbol', locale)} titleId={titleId}>
        <p className="statement-stamp font-heading">{t('fund.exampleStamp', locale)}</p>
      </Head>
      <StatementLines
        lines={{
          limit: EXAMPLE_LIMIT,
          issued: EXAMPLE_ISSUED,
          left: EXAMPLE_LIMIT - EXAMPLE_ISSUED,
          paused: false,
          manager: EXAMPLE_MANAGER,
        }}
        locale={locale}
      />
      <div className="statement-ledger">
        <h3 className="font-heading">{t('fund.exampleHoldersTitle', locale)}</h3>
        <Table className="statement-ledger-table">
          <TableHeader className="">
            <TableRow className="">
              <TableHead className="">{t('fund.ledgerWallet', locale)}</TableHead>
              <TableHead className="">{t('fund.ledgerApproval', locale)}</TableHead>
              <TableHead className="statement-ledger-count">{t('fund.ledgerHolds', locale)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="">
            {EXAMPLE_HOLDERS.map((holder) => (
              <TableRow className="" key={holder.wallet}>
                <TableCell className="statement-wallet">{holder.wallet}</TableCell>
                <TableCell className="">
                  <ApprovalBadge approved={holder.approved} locale={locale} />
                </TableCell>
                <TableCell className="statement-ledger-count">{sharesNumber(holder.shares, locale)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="statement-note">{t('fund.exampleRefused', locale)}</p>
      </div>
      <p className="statement-note">{t('fund.exampleNote', locale)}</p>
    </>
  );
}

export function FundStatement(props: {
  readonly view: StatementView;
  readonly locale: Locale;
  /** Reads the fund again from nothing, on a press, when it is gone or could not be read. */
  readonly onReadAgain: () => void;
  /** "Check again" under a fund that is shown: what is shown stays while it is read again. */
  readonly check: CheckAgain;
}) {
  const { view, locale } = props;
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className="statement" data-paused={view.kind === 'shown' && view.fund.paused ? '' : undefined} data-statement={view.kind}>
      {view.kind === 'not-published' ? <ExampleStatement locale={locale} titleId={titleId} /> : null}

      {view.kind === 'reading' ? (
        <>
          <Head locale={locale} titleId={titleId} />
          <p className="statement-wait" role="status">
            <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />
            {t('fund.reading', locale)}
          </p>
        </>
      ) : null}

      {view.kind === 'shown' ? (
        <>
          <Head locale={locale} name={view.fund.name} symbol={view.fund.symbol} titleId={titleId}>
            <Badge variant={view.fund.paused ? 'default' : 'secondary'}>
              {view.fund.paused ? t('fund.movementsPaused', locale) : t('fund.movementsOpen', locale)}
            </Badge>
          </Head>
          {/* The seal across the register. The badge above and the notice below say the same in words, so a screen reader skips it. */}
          {view.fund.paused ? (
            <div aria-hidden="true" className="statement-seal-band">
              <p className="statement-seal font-heading">{t('fund.movementsPaused', locale)}</p>
            </div>
          ) : null}
          {view.fund.paused ? <p className="fund-notice">{t('fund.pausedNotice', locale)}</p> : null}
          <StatementLines
            lines={{
              limit: view.fund.limit,
              issued: view.fund.issued,
              left: view.fund.left,
              paused: view.fund.paused,
              manager: shortAddress(view.fund.manager),
              managerTitle: view.fund.manager,
            }}
            locale={locale}
          />
          {/* An empty register says what comes next. */}
          {view.fund.issued === NO_SHARES ? <p className="statement-note">{t('fund.noneIssued', locale)}</p> : null}
          <div className="statement-foot">
            {view.old ? (
              <p className="statement-note" role="status">
                {t('fund.mayBeOld', locale)}
              </p>
            ) : null}
            <CheckAgainButton check={props.check} locale={locale} />
          </div>
        </>
      ) : null}

      {view.kind === 'gone' ? (
        <>
          <Head locale={locale} titleId={titleId} />
          <div className="statement-empty" role="status">
            <p>{problemWords('contract-not-found', locale)}</p>
            <p>{t('fund.goneNext', locale)}</p>
          </div>
          <Button className="self-start" onClick={props.onReadAgain} variant="outline">
            {t('wallet.checkAgain', locale)}
          </Button>
        </>
      ) : null}

      {view.kind === 'problem' ? (
        <>
          <Head locale={locale} titleId={titleId} />
          <p className="statement-refusal" role="alert">
            {problemWords(view.reason, locale)}
          </p>
          <Button className="self-start" onClick={props.onReadAgain} variant="outline">
            {t('wallet.tryAgain', locale)}
          </Button>
        </>
      ) : null}
    </section>
  );
}
