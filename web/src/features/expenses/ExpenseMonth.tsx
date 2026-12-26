import Link from '@/components/Link';
import { $, Card, Table } from '@/features/admin/ui';

// REQ-977 (the co-owner doc 2 edit 20): the month's receipts for Admin and Finance: by person, by category (the co-owner's groups) and by
// car, and what is owed back to each person now (approve and pay on Field spending / reimbursements).
export interface ExpenseMonthView { month: string; month_label: string; count: number; total_cents: number; hst_cents: number;
  by_person: Array<{ user_id: string; name: string | null; count: number; total_cents: number; own_cents: number; reimburse_cents: number }>;
  by_category: Array<{ group: string; label: string; count: number; total_cents: number }>; by_car: Array<{ vehicle_id: string | null; name: string; count: number; total_cents: number }>;
  owing: Array<{ staff_id: string; name: string | null; owed_cents: number; pending_cents: number }> }
const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y!, mo! - 1 + n, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };

export function ExpenseMonth({ v, base, payBack }: { v: ExpenseMonthView; base: string; payBack: string }) {
  type Row = Record<string, unknown>;
  return (
    <div className="stack" data-testid="expense-month">
      <p className="row"><Link prefetch={false} className="btn btn--quiet btn--sm" href={`${base}?tab=month&month=${shift(v.month, -1)}`}>Previous month</Link>
        <b>{v.month_label}: {v.count} receipts, {$(v.total_cents)} (HST {$(v.hst_cents)})</b>
        <Link prefetch={false} className="btn btn--quiet btn--sm" href={`${base}?tab=month&month=${shift(v.month, 1)}`}>Next month</Link></p>
      <Card title="Owed back now"><Table<Row> order="totals by person" rows={v.owing as unknown as Row[]} empty="Nothing is owed back." cols={[{ key: 'name', label: 'Person' },
        { key: 'owed_cents', label: 'Owed', num: true, render: (r) => $(r.owed_cents) }, { key: 'pending_cents', label: 'To approve', num: true, render: (r) => $(r.pending_cents) }]} />
        <p className="small"><Link prefetch={false} className="link" href={payBack}>Approve and record what was paid back</Link></p></Card>
      <Card title="By person"><Table<Row> order="totals by person" rows={v.by_person as unknown as Row[]} empty="No receipts this month." cols={[{ key: 'name', label: 'Person' }, { key: 'count', label: 'Receipts', num: true },
        { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }, { key: 'own_cents', label: 'Own money', num: true, render: (r) => $(r.own_cents) }, { key: 'reimburse_cents', label: 'To pay back', num: true, render: (r) => $(r.reimburse_cents) }]} /></Card>
      <Card title="By category"><Table<Row> order="totals by category" rows={v.by_category as unknown as Row[]} empty="No receipts this month." cols={[{ key: 'label', label: 'Category' }, { key: 'count', label: 'Receipts', num: true }, { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }]} /></Card>
      <Card title="By car"><Table<Row> order="totals by car" rows={v.by_car as unknown as Row[]} empty="No receipts this month." cols={[{ key: 'name', label: 'Car' }, { key: 'count', label: 'Receipts', num: true }, { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }]} /></Card>
    </div>
  );
}
