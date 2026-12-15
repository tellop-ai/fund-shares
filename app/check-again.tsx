'use client';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

/**
 * "Check again": the one press that reads the fund, and the connected
 * wallet's shares with it, from the test network again.
 *
 * Other wallets change a fund (the manager approves a wallet, issues shares
 * or pauses; a holder sends shares), and the page never asks the network on a
 * timer. So this press is how a person sees what changed since the page last
 * read: an approval they asked for, shares that arrived, a pause, or a change
 * of their own that took longer than usual.
 */
export type CheckAgain = {
  /** Reads the fund again, and tells every part that reads something of its own to read it again too. */
  readonly onCheck: () => void;
  /** True from a press until the fund's new reading is in. */
  readonly checking: boolean;
  /** How many times the person has pressed. A part that reads something of its own reads it again when this grows. */
  readonly asked: number;
};

export function CheckAgainButton(props: {
  readonly check: CheckAgain;
  readonly locale: Locale;
  /** Whether the button rests, as it does while a wallet button works. */
  readonly resting?: boolean;
}) {
  const { check, locale } = props;
  return (
    <Button className="self-start" disabled={check.checking || props.resting === true} onClick={check.onCheck} size="sm" variant="outline">
      {check.checking ? t('fund.checking', locale) : t('wallet.checkAgain', locale)}
    </Button>
  );
}
