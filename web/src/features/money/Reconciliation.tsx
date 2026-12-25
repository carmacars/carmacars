import { newestFirst } from '@/lib/sort';
import { Act } from '@/features/admin/Act';
import { door } from '@/server/door';
import { ManualMonth, type ManualMonthData } from '@/features/manual/ManualMonth';
import { $, Badge, Card, PageHead, Table, d, t } from '@/features/admin/ui';
import { KIND_LABEL, friendly } from '@/features/money/ledger';

type R = Record<string, unknown>;
type Read = <T>(what: string, p?: Record<string, unknown>) => Promise<T>;

// The one Payout reconciliation tab (REQ-1234; Admin Payments and Finance's Money page both draw it): processor payouts
// against the payments, an unmatched item matched to a payment, and the month of payments taken another way. aal is the
// staff session's level (undefined: the door reads it). purpose: the Admin page's one-line lead; footer: Finance's note.
export async function Reconciliation({ read, userId, aal, month: m, base, purpose, footer }: { read: Read; userId: string; aal?: 'aal1' | 'aal2' | null; month?: string; base: '/admin/money' | '/staff/money'; purpose?: string; footer?: string }) {
  const month = /^\d{4}-\d{2}-\d{2}$/.test(m ?? '') ? m : undefined;
  const [rows, manual] = await Promise.all([read<Array<R & { items: R[] }>>('reconciliation'),
    door<ManualMonthData>(userId, 'ops_read', 'manual_payments_month', { month }, aal).catch(() => null)]);
  const RF = [base];
  return (<>
    <PageHead title="Payout reconciliation" purpose={purpose}><Act action="reconcile_record" label="Record a processor payout" variant="primary" testId="reconcile-record" refresh={RF}
      fields={[{ name: 'payout_ref', label: 'Payout reference', required: true }, { name: 'paid_on', label: 'Paid on', type: 'date', required: true }, { name: 'amount_cents', label: 'Amount', type: 'money', required: true }, { name: 'items', label: 'Items (from the processor report)', type: 'json', value: [] }]} done="Payout recorded." /></PageHead>
    {rows.length ? newestFirst(rows, 'paid_on').map((r) => (
      <Card key={String(r.id)} title={`${String(r.processor_payout_ref)} · ${d(r.paid_on)}`} aside={<span className="small"><Badge s={String(r.status)} /> {$(r.amount_cents)}, unmatched {$(r.unmatched_cents)}</span>}>
        <Table list="reconciliation-items" rows={r.items} empty="Nothing to match." cols={[{ key: 'occurred_at', label: 'When', render: (x) => t(x.occurred_at) }, { key: 'kind', label: 'Kind', render: (x) => friendly(KIND_LABEL, x.kind) }, { key: 'processor_payment_ref', label: 'Processor ref' }, { key: 'amount_cents', label: 'Amount', num: true, render: (x) => $(x.amount_cents) }, { key: 'fee_cents', label: 'Fee', num: true, render: (x) => $(x.fee_cents) },
          { key: 'status', label: 'Status', render: (x) => <Badge s={String(x.status)} /> }, { key: 'act', label: '', render: (x) => x.status !== 'matched' ? <Act action="reconcile_match" payload={{ item: x.id }} label="Match" fields={[{ name: 'payment', label: 'Payment id' }, { name: 'note', label: 'Note' }]} refresh={RF} /> : null }]} />
      </Card>)) : <p className="adm-empty" data-testid="reconcile-empty">No processor payouts recorded.</p>}
    {manual && <ManualMonth data={manual} base={`${base}?tab=reconciliation`} />}
    {footer ? <p className="small muted">{footer}</p> : null}
  </>);
}
