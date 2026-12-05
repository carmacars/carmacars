import { $, Badge, Card, Table, d } from '@/features/admin/ui';
import { Act } from '@/features/admin/Act';

// REQ-475 (the owner, Nov 8: "make sure that we dont pay another month of onlinejobs or any other subscriptions that arent
// necessary"; "note those expenses in the website"): each subscription with its next renewal date (5842). Flag to cancel
// raises an Admin To do due on the renewal date; cancelling at the provider is a person's task, then Mark cancelled.
// Each renewal is noted as a company expense by the daily job. Admin > Expenses and Finance's Expenses.
export interface SubRow { id: string; name: string; purpose: string | null; amount_cents: number; hst_cents: number; cadence: 'monthly' | 'yearly'; renews_on: string; days_left: number;
  category: string; category_label: string | null; needed: boolean; cancel_reason: string | null; cancelled_on: string | null; status: 'active' | 'to_cancel' | 'cancelled' }
export interface SubData { rows: SubRow[]; monthly_cents: number; categories: Array<[string, string]> }

const STATUS: Record<SubRow['status'], string> = { active: 'Needed', to_cancel: 'Cancel before renewal', cancelled: 'Cancelled' };

export function Subscriptions({ data, refresh }: { data: SubData; refresh: string }) {
  const fields = (r?: SubRow) => [
    { name: 'name', label: 'Service', required: true, value: r?.name },
    { name: 'purpose', label: 'What it is for', value: r?.purpose ?? undefined },
    { name: 'amount_cents', label: 'Amount of one charge, before HST', type: 'money' as const, required: true, value: r?.amount_cents },
    { name: 'hst_cents', label: 'HST of one charge', type: 'money' as const, value: r?.hst_cents },
    { name: 'cadence', label: 'Renews', type: 'select' as const, required: true, options: [['monthly', 'Every month'], ['yearly', 'Every year']] as Array<[string, string]>, value: r?.cadence ?? 'monthly' },
    { name: 'renews_on', label: 'Next renewal date', type: 'date' as const, required: true, value: r?.renews_on },
    { name: 'category', label: 'Expense category', type: 'select' as const, options: data.categories, value: r?.category ?? 'software' }
  ];
  return (
    <Card title="Subscriptions" testId="subscriptions" aside={<span className="small muted num">{$(data.monthly_cents)} a month, with HST</span>}>
      <p className="small muted">Each renewal is noted as an expense on its date. Flag one that is not needed: an Admin To do reminds you to cancel it at the provider before it renews.</p>
      <Table<SubRow & Record<string, unknown>> rows={data.rows as Array<SubRow & Record<string, unknown>>} rowKey={(r) => r.id} testId="subscriptions-table"
        empty="No subscriptions entered. Add each service the company pays for, with its next renewal date."
        cols={[
          { key: 'name', label: 'Service', className: 'wrap', render: (r) => <><b>{r.name}</b>{r.purpose ? <span className="small muted"><br />{r.purpose}</span> : null}</> },
          { key: 'amount_cents', label: 'Each charge', num: true, render: (r) => <>{$(r.amount_cents + r.hst_cents)}<span className="small muted"> {r.cadence === 'yearly' ? 'a year' : 'a month'}</span></> },
          { key: 'renews_on', label: 'Renews', render: (r) => (r.cancelled_on ? '' : <>{d(r.renews_on)}<span className="small muted"> {r.days_left <= 0 ? 'today' : `in ${r.days_left} day${r.days_left === 1 ? '' : 's'}`}</span></>) },
          { key: 'status', label: 'Status', render: (r) => <Badge s={r.status === 'active' ? 'approved' : r.status === 'to_cancel' ? 'needs_review' : 'cancelled'}>{STATUS[r.status]}{r.cancelled_on ? ` ${d(r.cancelled_on)}` : ''}</Badge> },
          { key: 'act', label: '', render: (r) => r.cancelled_on ? (r.cancel_reason ?? '') : <span className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <Act ops action="subscription_save" payload={{ id: r.id }} fields={fields(r)} label="Edit" refresh={[refresh]} testId="subscription-edit" />
            {r.needed && <Act ops action="subscription_flag" payload={{ id: r.id }} fields={[{ name: 'reason', label: 'Why it is not needed', required: true }]} label="Flag to cancel" submitLabel="Flag to cancel" refresh={[refresh]} testId="subscription-flag" />}
            <Act ops action="subscription_cancelled" payload={{ id: r.id }} fields={[{ name: 'on', label: 'Cancelled on', type: 'date', required: true, value: new Date().toISOString().slice(0, 10) }]} label="Mark cancelled" submitLabel="Mark cancelled" refresh={[refresh]} testId="subscription-cancelled" />
          </span> }
        ]} />
      <div><Act ops action="subscription_save" fields={fields()} label="Add a subscription" submitLabel="Add the subscription" variant="primary" refresh={[refresh]} testId="subscription-add" /></div>
    </Card>
  );
}
