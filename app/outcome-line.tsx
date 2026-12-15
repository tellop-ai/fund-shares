'use client';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { insideTellopPreview } from '../lib/stellar/freighter.ts';
import { explorerTxUrl } from '../lib/stellar/network.ts';

import { CheckAgainButton } from './check-again.tsx';
import type { CheckAgain } from './check-again.tsx';

/** How a wallet button's work ended, in words, with the change's reference when the network has it. */
export type Outcome = {
  readonly ok: boolean;
  readonly words: string;
  readonly hash: string | null;
  /** True when what the page shows may be out of date after this ending (`mayBeOutOfDate` in `fund-view.ts`). */
  readonly mayBeOld?: boolean;
  /** True when the change is taking longer than usual and may still go through: it is not known to have failed, so its line is not drawn as a refusal. */
  readonly waiting?: boolean;
};

/**
 * How a button's work ended: its words, a link to Stellar Expert when the
 * network has the change (never inside the preview), and "Check again" when
 * the page may be out of date and the part that draws the line hands a
 * `check` down. A rule at its left is ink for a change that went through, or
 * that may still go through, and the refusal colour for one that did not
 * (`globals.css`).
 */
export function OutcomeLine(props: { readonly outcome: Outcome | null; readonly locale: Locale; readonly check?: CheckAgain; readonly resting?: boolean }) {
  const { outcome, locale, check } = props;
  if (outcome === null) return null;
  const link = outcome.hash !== null && !insideTellopPreview() ? explorerTxUrl(outcome.hash) : null;
  return (
    <div className="fund-outcome" data-outcome={outcome.ok ? 'done' : outcome.waiting === true ? 'waiting' : 'refused'}>
      {outcome.ok ? (
        <p className="m-0 text-sm" role="status">
          {outcome.words}
        </p>
      ) : (
        <p className={outcome.waiting === true ? 'm-0 text-sm' : 'm-0 text-sm text-destructive'} role="alert">
          {outcome.words}
        </p>
      )}
      {link === null ? null : (
        <a className="text-sm underline underline-offset-4" href={link} rel="noopener noreferrer" target="_blank">
          {t('wallet.seeOnExplorer', locale)}
        </a>
      )}
      {outcome.mayBeOld === true && check !== undefined ? <CheckAgainButton check={check} locale={locale} resting={props.resting} /> : null}
    </div>
  );
}
