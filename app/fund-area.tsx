'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { readShareCard } from '../lib/stellar/shares.ts';
import type { ShareCardReading } from '../lib/stellar/shares.ts';

import type { CheckAgain } from './check-again.tsx';
import { FundDesk } from './fund-desk.tsx';
import { FundStatement } from './fund-statement.tsx';
import { CARD_NOT_READ, keptCard, statementView } from './fund-view.ts';
import type { CardKept } from './fund-view.ts';
import { PublishGuide } from './publish-guide.tsx';
import { WalletCard } from './wallet-card.tsx';

/**
 * The working part of the first page, in two columns on a wide screen: the
 * share register at the left (`fund-statement.tsx`), and at the right the
 * wallet card with the holder's and the manager's views inside it, then
 * whatever the page hands in as `aside` ("How it works"). While the fund is
 * not published, how to publish it follows under both columns.
 *
 * `contractId` is the published fund's address, or `null` before the person
 * publishes it. What the page shows is decided in `fund-view.ts`; this file
 * finds things out and lays the parts out.
 *
 * The rules that keep the page working inside Tellop, where the app is checked
 * in a browser with no wallet at all:
 *  - As the page loads, the only network question is the published fund's own
 *    reading (six small reads, shared by React's two mounts while the app is
 *    being made). Before the fund is published nothing is asked at all.
 *  - A wallet's holding and its test XLM wait until the person connects it.
 *  - After a change goes through, one reading again. The person reads again
 *    by pressing ("Try again", "Check again"), never on a timer. Other wallets
 *    change a fund, so "Check again" is on the statement and in the wallet's
 *    part whenever the fund is shown (`check-again.tsx`).
 *  - "Not published", "the test network was cleared" and every reason the fund
 *    could not be read are states shown in words, never written to the console.
 */

const UNEXPECTED: ShareCardReading = Object.freeze({ ok: false, reason: 'unexpected-answer' });

/** The reading underway for each published fund, shared so that one reading serves every mount. */
const readingsUnderway = new Map<string, Promise<ShareCardReading>>();

function readCardShared(contractId: string): Promise<ShareCardReading> {
  const underway = readingsUnderway.get(contractId);
  if (underway !== undefined) return underway;
  const reading = readShareCard(contractId)
    .catch(() => UNEXPECTED)
    .then((answer) => {
      readingsUnderway.delete(contractId);
      return answer;
    });
  readingsUnderway.set(contractId, reading);
  return reading;
}

export function FundArea({
  contractId,
  locale,
  aside,
}: {
  readonly contractId: string | null;
  readonly locale: Locale;
  /** Drawn under the wallet card, in the side column. */
  readonly aside?: ReactNode;
}) {
  const [kept, setKept] = useState<CardKept>(CARD_NOT_READ);
  const [checking, setChecking] = useState(false);
  const [asked, setAsked] = useState(0);
  const turn = useRef(0);

  /**
   * Reads the fund. `keep` holds what is shown while it reads, and keeps it,
   * marked as possibly out of date, if the new reading fails (`keptCard`).
   */
  const read = useCallback(
    (keep: boolean) => {
      if (contractId === null) return;
      turn.current += 1;
      const mine = turn.current;
      if (!keep) setKept(CARD_NOT_READ);
      void readCardShared(contractId).then((answer) => {
        if (mine !== turn.current) return;
        setKept((before) => (keep ? keptCard(before, answer) : { reading: answer, old: false }));
        setChecking(false);
      });
    },
    [contractId],
  );

  useEffect(() => {
    read(false);
  }, [read]);

  /** "Check again": the fund is read again, and `asked` tells the wallet's part to read its holding again too. */
  const check: CheckAgain = {
    checking,
    asked,
    onCheck: () => {
      setChecking(true);
      setAsked((count) => count + 1);
      read(true);
    },
  };

  const statement = statementView(contractId !== null, kept.reading, kept.old);

  return (
    <div className="fund-work">
      <FundStatement check={check} locale={locale} onReadAgain={() => read(false)} view={statement} />
      <div className="fund-side">
        <WalletCard intro={t('fund.walletIntro', locale)} locale={locale}>
          {(wallet) => (
            <FundDesk check={check} contractId={contractId} locale={locale} onChanged={() => read(true)} statement={statement} wallet={wallet} />
          )}
        </WalletCard>
        {aside}
      </div>
      {statement.kind === 'not-published' ? <PublishGuide locale={locale} /> : null}
    </div>
  );
}
