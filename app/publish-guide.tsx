import { useId } from 'react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

import { PUBLISH_GUIDE_ID } from './guide-link.tsx';

/**
 * What the page shows before the fund is published: how to publish it on
 * Tellop's Stellar page, and what goes into each of the contract's four values
 * there. The values are fixed when the person publishes, and the contract
 * refuses a wrong name, symbol or limit, so their bounds are said here.
 *
 * The contract counts a name of 64 bytes and a symbol of 12. Letters such as
 * "ö" and "ı" take two, so the words say 32 and 6 letters, which always fit.
 *
 * Each value is shown under the label that Tellop's Stellar page draws for
 * it, so the person finds it there: "Owner", "Share name", "Share symbol" and
 * "Share limit". Tellop makes each label from the value's name in the contract
 * and in `stellar/contracts/shares.values.json` (`owner`, `share_name`, ...),
 * in every language alike, so the labels read the same in both locale files.
 * A check in `tests/` holds the labels to those names. The buttons are named
 * by the words on them, in the reader's language.
 *
 * The letterhead's link "How to publish this fund" (`guide-link.tsx`) leads
 * to this part, by its id.
 *
 * On a wide screen it is two columns: what to do, in four steps, at the left,
 * and the four values as a ruled form at the right (`globals.css`).
 */

/** The contract's four values, in the order Tellop's Stellar page shows them. */
const VALUES = Object.freeze(['owner', 'name', 'symbol', 'limit'] as const);

type Value = (typeof VALUES)[number];

/** The label Tellop's Stellar page draws for one value. Each key is written out, so Tellop's word checks see it. */
function valueLabel(value: Value, locale: Locale): string {
  switch (value) {
    case 'owner':
      return t('fund.labelOwner', locale);
    case 'name':
      return t('fund.labelName', locale);
    case 'symbol':
      return t('fund.labelSymbol', locale);
    case 'limit':
      return t('fund.labelLimit', locale);
  }
}

/** What goes into one value. Each key is written out, so Tellop's word checks see it. */
function valueWords(value: Value, locale: Locale): string {
  switch (value) {
    case 'owner':
      return t('fund.valueOwner', locale);
    case 'name':
      return t('fund.valueName', locale);
    case 'symbol':
      return t('fund.valueSymbol', locale);
    case 'limit':
      return t('fund.valueLimit', locale);
  }
}

export function PublishGuide({ locale }: { readonly locale: Locale }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="fund-guide" id={PUBLISH_GUIDE_ID}>
      <div className="guide-steps">
        <p className="statement-kicker">{t('fund.guideKicker', locale)}</p>
        <h2 className="font-heading" id={titleId}>
          {t('fund.guideTitle', locale)}
        </h2>
        <p className="guide-intro">{t('fund.guideIntro', locale)}</p>
        <ol className="fund-steps">
          <li>{t('fund.guideAccount', locale)}</li>
          <li>{t('fund.guideValues', locale)}</li>
          <li>{t('fund.guidePublish', locale)}</li>
          <li>{t('fund.guideOpen', locale)}</li>
        </ol>
      </div>
      <div className="guide-form">
        <h3 className="font-heading">{t('fund.guideValuesTitle', locale)}</h3>
        <dl className="guide-values">
          {VALUES.map((value) => (
            <div key={value}>
              <dt>{valueLabel(value, locale)}</dt>
              <dd>{valueWords(value, locale)}</dd>
            </div>
          ))}
        </dl>
        <p className="statement-note">{t('fund.guideFixed', locale)}</p>
      </div>
    </section>
  );
}
