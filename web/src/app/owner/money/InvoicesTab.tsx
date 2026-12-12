import { More } from '@/features/portal/Chrome';
import { InvoiceRows } from '@/features/owner/Blocks';
import type { OwnerCtx } from '@/features/owner/ctx';
import { INVOICES } from '@/features/app-words/owner-money';
import { CombineMyInvoices } from '@/features/owner/CombineInvoices';
import { PayoutChoiceCard } from '@/features/owner/PayoutChoice';

// Money > Invoices: your program fees, one invoice per vehicle; pay one that is due from its page.
export function InvoicesTab({ home }: OwnerCtx) {
  return (
    <>
      <p className="ph__purpose">{INVOICES.purpose}</p>
      <More summary={INVOICES.howSummary}>
        <p className="small muted">{INVOICES.how(home.auto_debit.terms.debit_day_text, home.auto_debit.terms.late_fee_rule)}</p>
      </More>
      {home.payout_choice && <PayoutChoiceCard c={home.payout_choice} />}
      <CombineMyInvoices count={home.combinable ?? 0} />
      <InvoiceRows items={home.invoices} empty={INVOICES.empty} />
    </>
  );
}
