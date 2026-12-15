'use client';

import { useState } from 'react';

import type { Locale } from '../lib/i18n/index.js';
import type { SharesChange, SharesStage } from '../lib/stellar/shares.ts';

import { mayBeOutOfDate } from './fund-view.ts';
import type { Outcome } from './outcome-line.tsx';
import { shareProblemWords } from './share-text.ts';
import type { ShareChange } from './share-text.ts';
import { useWait } from './wait-button.tsx';

/**
 * One form's change to the fund, from the press to its last line: it shows
 * each step while the wallet works (`wallet-wait.ts`), holds every other
 * wallet button at rest through `onBusy`, and ends in words. A change that
 * went through reads `doneWords`. One that did not reads the words for its
 * reason, or for the contract's own refusal number (`share-text.ts`), and
 * offers "Check again" when the page may be out of date (`mayBeOutOfDate`).
 * A change that is only taking longer than usual is marked `waiting`, so its
 * line is not drawn as a refusal.
 *
 * An earlier line is cleared before a new try, and `start` answers whether the
 * change went through, so the form knows when to clear what the person typed.
 */
export function useShareChange(locale: Locale, onBusy: (busy: boolean) => void) {
  const { wait, run } = useWait();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const start = async (
    change: ShareChange,
    work: (onStage: (stage: SharesStage) => void) => Promise<SharesChange>,
    doneWords: string,
    left: bigint | null = null,
  ): Promise<boolean> => {
    setOutcome(null);
    const result = await run((onStage) => work(onStage), onBusy);
    setOutcome(
      result.ok
        ? { ok: true, words: doneWords, hash: result.hash }
        : {
            ok: false,
            words: shareProblemWords(result, change, locale, left),
            hash: result.hash,
            mayBeOld: mayBeOutOfDate(result),
            waiting: result.reason === 'still-pending',
          },
    );
    return result.ok;
  };

  return { wait, outcome, start, clear: () => setOutcome(null) };
}

/**
 * One change as its form holds it. The part that draws a form owns it and not
 * the form itself: a form that goes away once its change went through (the
 * last share was sent, the last share was issued) leaves its last line on the
 * page.
 */
export type ShareChangeState = ReturnType<typeof useShareChange>;
