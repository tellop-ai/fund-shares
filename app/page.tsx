import { BookMarked } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

import { getLocale, t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { loadContractRecord } from '../lib/stellar/server.ts';

import { FundArea } from './fund-area.tsx';
import { GuideLink } from './guide-link.tsx';

/**
 * The first page: example fund shares on Stellar's test network. It opens
 * with the letterhead (the name, what the fund is in one short paragraph, a
 * link to how the fund is published while it is not, and the line that the
 * shares are an example with no value), then the working
 * part (`fund-area.tsx`): the share register at the left, and at the right the
 * wallet with the holder's and the manager's views, with "How it works" under
 * it.
 *
 * `data-tellop-app-marker` is what Tellop's health probe looks for: a page that
 * renders it has really mounted. Keep it on the outermost element of the first
 * page.
 *
 * Whether the fund is published is the contract's record
 * (`stellar/contracts/shares.json`), which Tellop writes when the person
 * publishes. So this page reads it on every request (never imports it: it is
 * not there until then) and hands only the contract's address down. Until the
 * record is there, the page asks the network for nothing and shows an example.
 *
 * The page keeps no records of its own, so the kit's notes card is not on it.
 *
 * The look (`globals.css`, "The Fund Shares page"): a fund's letterhead on
 * cool white paper with its share register under it, like a bank statement.
 */
export const dynamic = 'force-dynamic';

/** How it works, in the order it happens. Each key is written out, so Tellop's word checks see it. */
function steps(locale: Locale): readonly string[] {
  return [
    t('fund.stepPublish', locale),
    t('fund.stepApprove', locale),
    t('fund.stepIssue', locale),
    t('fund.stepSend', locale),
    t('fund.stepPause', locale),
  ];
}

/** The five steps, and under them what the fund shows about Stellar. Drawn beside the register, under the wallet. */
function HowItWorks({ locale }: { readonly locale: Locale }) {
  return (
    <section aria-labelledby="how-it-works" className="fund-how">
      <h2 className="font-heading" id="how-it-works">
        {t('fund.howTitle', locale)}
      </h2>
      <ol className="fund-steps">
        {steps(locale).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="statement-note">{t('fund.about', locale)}</p>
    </section>
  );
}

export default async function Page() {
  const locale = getLocale();
  const record = await loadContractRecord('shares');
  const contractId = record.published ? record.contractId : null;

  return (
    <main className="fund-page" data-tellop-app-marker="ok">
      <div className="fund-sheet">
        <header className="fund-letterhead">
          <div className="fund-letterhead-name">
            <span aria-hidden="true" className="fund-crest">
              <BookMarked />
            </span>
            <h1 className="font-heading">{t('app.title', locale)}</h1>
          </div>
          <div className="fund-lead">
            <p>{t('fund.lead', locale)}</p>
            {/* Until the fund is published, the way on: the guide is drawn at the foot of the page in the same case (`fund-area.tsx`). */}
            {contractId === null ? <GuideLink locale={locale} /> : null}
          </div>
          <div className="fund-letterhead-ref">
            <Badge variant="outline">{t('stellar.testNetwork', locale)}</Badge>
            <p className="fund-notice">{t('fund.noValue', locale)}</p>
          </div>
        </header>

        <FundArea aside={<HowItWorks locale={locale} />} contractId={contractId} locale={locale} />
      </div>
    </main>
  );
}
