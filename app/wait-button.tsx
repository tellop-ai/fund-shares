'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

import type { Locale } from '../lib/i18n/index.js';

import { waitView, watchChanges } from './wallet-wait.ts';
import type { ChangeWait } from './wallet-wait.ts';

/**
 * A button that works with the wallet, and the wait it shows while it works
 * (`wallet-wait.ts`): the wallet card's own buttons and every form's button
 * are this one.
 */

/** One button's wait: followed while the button is on the page, and ended however its work ends. */
export function useWait() {
  const [wait, setWait] = useState<ChangeWait | null>(null);
  const [watch] = useState(() => watchChanges(setWait));
  useEffect(() => {
    watch.start();
    return watch.stop;
  }, [watch]);
  return { wait, run: watch.run };
}

/**
 * A wallet button: its own words at rest; while it works, a working mark and
 * its step in words instead, and under it the lines about Varial.
 */
export function WaitButton(props: {
  readonly wait: ChangeWait | null;
  readonly locale: Locale;
  /** Whether the button rests, as it does while anything on the page is underway. */
  readonly busy: boolean;
  readonly variant?: 'outline';
  readonly onClick?: () => void;
  readonly type?: 'submit';
  readonly children: ReactNode;
}) {
  const view = waitView(props.wait, props.locale);
  return (
    <div className="flex flex-col items-start">
      {/* Always a type: with none, a button inside a form is a second "submit", and pressing it would also run the form's own action. */}
      <Button disabled={props.busy} onClick={props.onClick} type={props.type ?? 'button'} variant={props.variant}>
        {view.working ? (
          <Spinner
            aria-hidden="true"
            aria-label={undefined}
            className="motion-reduce:animate-none"
            data-icon="inline-start"
            role={undefined}
          />
        ) : null}
        {view.step ?? props.children}
      </Button>
      <div aria-atomic="false" role="status">
        {view.lines.map((line) => (
          <p className="m-0 mt-2 text-sm text-muted-foreground" key={line}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}
