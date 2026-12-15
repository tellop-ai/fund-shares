'use client';

import { Copy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { readHolding } from '../lib/stellar/shares.ts';
import type { HoldingReading } from '../lib/stellar/shares.ts';

import type { CheckAgain } from './check-again.tsx';
import { addressUse, holdingState, isManager, keptHolding } from './fund-view.ts';
import type { AddressUse, HoldingState, StatementView } from './fund-view.ts';
import { HolderPart } from './holder-part.tsx';
import { ManagerPart } from './manager-part.tsx';
import { shortAddress } from './short-address.ts';
import type { ConnectedWallet } from './wallet-card.tsx';

/**
 * The app's own part of the wallet card, drawn once a wallet is connected:
 * the wallet's whole address to copy, then the holder's view, and the
 * manager's view when the wallet is the fund manager's.
 *
 * What it reads, and when: the connected wallet's holding (two small reads),
 * once the fund's statement is read, once more after each change that went
 * through, and on each press of "Check again". After a change and on "Check
 * again" the card also reads the wallet's test XLM again (a change pays a
 * fee). Nothing on a timer. Before the fund is published it reads nothing: the
 * address is there to copy into the value that names the fund manager.
 */

const UNEXPECTED: HoldingReading = Object.freeze({ ok: false, reason: 'unexpected-answer' });

/** What the wallet's address is for right now, in words. Each key is written out, so Tellop's word checks see it. */
function addressUseWords(use: AddressUse, locale: Locale): string {
  switch (use) {
    case 'for-owner':
      return t('fund.addressForOwner', locale);
    case 'for-manager':
      return t('fund.addressForManager', locale);
    case 'for-approval':
      return t('fund.addressForApproval', locale);
  }
}

/** The wallet's whole address with a button that copies it, and what the address is for right now. */
function OwnAddress(props: { readonly address: string; readonly locale: Locale; readonly use: string }) {
  const { locale } = props;
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);

  const copy = async () => {
    setCopied(null);
    try {
      await navigator.clipboard.writeText(props.address);
      setCopied('copied');
    } catch {
      // A browser that does not allow copying here: the address stays on screen to select by hand.
      setCopied('failed');
    }
  };

  return (
    <div className="desk-address">
      <p className="statement-kicker">{t('fund.addressTitle', locale)}</p>
      <p className="desk-address-text">{props.address}</p>
      <p className="statement-note">{props.use}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void copy()} size="sm" variant="outline">
          <Copy aria-hidden="true" data-icon="inline-start" />
          {t('fund.copyAction', locale)}
        </Button>
        <span className="text-sm text-muted-foreground" role="status">
          {copied === 'copied' ? t('fund.copied', locale) : null}
          {copied === 'failed' ? t('fund.copyFailed', locale) : null}
        </span>
      </div>
    </div>
  );
}

export function FundDesk(props: {
  readonly locale: Locale;
  /** The published fund's address, or `null` before it is published. */
  readonly contractId: string | null;
  readonly statement: StatementView;
  readonly wallet: ConnectedWallet;
  /** A change went through: the page reads the fund again, once. */
  readonly onChanged: () => void;
  /** The page's "Check again" (`check-again.tsx`). */
  readonly check: CheckAgain;
}) {
  const { locale, contractId, statement, wallet, check } = props;
  const [holding, setHolding] = useState<HoldingState>({ kind: 'reading' });
  const turn = useRef(0);
  const shown = statement.kind === 'shown';
  const address = wallet.address;

  const readMine = useCallback(
    (keep: boolean) => {
      if (contractId === null) return;
      turn.current += 1;
      const mine = turn.current;
      if (!keep) setHolding({ kind: 'reading' });
      void readHolding(contractId, address)
        .catch(() => UNEXPECTED)
        .then((answer) => {
          if (mine !== turn.current) return;
          const next = holdingState(answer);
          setHolding((before) => (keep ? keptHolding(before, next) : next));
        });
    },
    [contractId, address],
  );

  // The holding is read once the fund is shown, and again on each press of "Check again" (`check.asked` counts them).
  // A reading on "Check again" keeps what is shown while it reads; the first one shows that it is reading.
  const asked = check.asked;
  useEffect(() => {
    if (shown) readMine(asked > 0);
  }, [shown, readMine, asked]);

  const changed = () => {
    readMine(true);
    wallet.onFeePaid();
    props.onChanged();
  };

  /** "Check again" pressed in the wallet's part: the page's own check, and the wallet's test XLM with it. */
  const deskCheck: CheckAgain = {
    ...check,
    onCheck: () => {
      wallet.onFeePaid();
      check.onCheck();
    },
  };

  return (
    <div className="desk-stack">
      <OwnAddress address={address} locale={locale} use={addressUseWords(addressUse(statement, address), locale)} />

      {statement.kind === 'gone' || statement.kind === 'problem' ? <p className="statement-note">{t('fund.deskRests', locale)}</p> : null}

      {statement.kind === 'shown' && contractId !== null ? (
        <>
          <HolderPart
            check={deskCheck}
            contractId={contractId}
            fund={statement.fund}
            holding={holding}
            locale={locale}
            onChanged={changed}
            onReadHolding={() => readMine(false)}
            wallet={wallet}
          />
          {isManager(statement.fund, address) ? (
            <ManagerPart check={deskCheck} contractId={contractId} fund={statement.fund} locale={locale} onChanged={changed} wallet={wallet} />
          ) : (
            <p className="statement-note">{t('fund.notManager', locale, { manager: shortAddress(statement.fund.manager) })}</p>
          )}
        </>
      ) : null}
    </div>
  );
}
