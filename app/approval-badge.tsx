import { Check, Minus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

/**
 * Whether a wallet is approved, as the register marks it: the word with a
 * sign of its own, never a colour alone. The example's ledger and the
 * connected wallet's own entry both draw it.
 */
export function ApprovalBadge({ approved, locale }: { readonly approved: boolean; readonly locale: Locale }) {
  return (
    <Badge variant={approved ? 'secondary' : 'outline'}>
      {approved ? <Check aria-hidden="true" /> : <Minus aria-hidden="true" />}
      {approved ? t('fund.approvedYes', locale) : t('fund.approvedNo', locale)}
    </Badge>
  );
}
