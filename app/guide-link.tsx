import { ArrowDown } from 'lucide-react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

/** Where the publish guide stands on the page: `publish-guide.tsx` carries this id, and the link below leads to it. */
export const PUBLISH_GUIDE_ID = 'publish-guide';

/**
 * The way on from the first screen while the fund is not published: a link
 * down the page to how it is published (`publish-guide.tsx`). It is a link
 * inside the page, never another address, so draw it only where the guide is
 * drawn too.
 */
export function GuideLink({ locale }: { readonly locale: Locale }) {
  return (
    <a className="fund-next" href={`#${PUBLISH_GUIDE_ID}`}>
      {t('fund.guideLink', locale)}
      <ArrowDown aria-hidden="true" />
    </a>
  );
}
