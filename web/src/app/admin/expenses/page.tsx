import { listOrder } from '@/server/list-sorts';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act, SaveForm } from '@/features/admin/Act';
import { $, Card, PageHead, Table, d } from '@/features/admin/ui';
import { CarCell } from '@/features/admin/revamp/CarCell';
import { carPhotos } from '@/server/car-photos';
import { door, sessionAal } from '@/server/door';
import { ExpenseCapture } from '@/features/expenses/ExpenseCapture';
import { ExpenseEntries, type ExpenseEntry } from '@/features/expenses/ExpenseEntries';
import { Subscriptions, type SubData } from '@/features/expenses/Subscriptions';
import { ExpenseMonth, type ExpenseMonthView } from '@/features/expenses/ExpenseMonth';
import { ReceiptInbox, type ReceiptInboxRow } from '@/features/expenses/ReceiptInbox';
import { VendorInvoices, type VendorCtx, type VendorInvoiceRow } from '@/features/expenses/VendorInvoices';
import Link from '@/components/Link';
import { carScope } from '@/server/car-scope';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Expenses', path: '/admin/expenses', noindex: true, description: 'Company expenses entered by hand.' });
type R = Record<string, unknown>;

export default async function Expenses({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ list, user }, sp] = await Promise.all([page('/admin/expenses'), searchParams]);
  const aal = await sessionAal();
  // REQ-977 (the co-owner doc 2 edit 20): the month's receipts by person, category and car, and what is owed back
  if (sp.tab === 'month') {
    const v = await door<ExpenseMonthView>(user.id, 'ops_read', 'expense_month', { month: /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month : null }, aal);
    return (<><PageHead title="Expenses by month" /><p><Link prefetch={false} className="link" href="/admin/expenses">Back to Expenses</Link></p><ExpenseMonth v={v} base="/admin/expenses" payBack="/admin/money/field-pay" /></>);
  }
  const [{ rows }, cats, vehicles, logged] = await Promise.all([list('company_expenses', { eq: await carScope(user.id, sp), ...(await listOrder(sp.sort, 'expenses')), limit: 300 }), list<{ code: string; label: string }>('company_expense_categories', { eq: { is_active: true }, order: 'label', asc: true }), list<{ id: string; plate: string | null; model: string; make: string }>('vehicles', { order: 'make', asc: true, limit: 500 }),
    door<ExpenseEntry[]>(user.id, 'ops_read', 'expense_entries', { limit: 30 }, aal).catch(() => [] as ExpenseEntry[])]);
  const subs = await door<SubData>(user.id, 'ops_read', 'subscriptions', {}, aal).catch(() => null);
  const inbox = await door<ReceiptInboxRow[]>(user.id, 'ops_read', 'receipt_inbox', {}, aal).catch(() => [] as ReceiptInboxRow[]);
  // REQ-1018 (6520): vendor invoices we paid, waiting for a car, and the ones filed lately
  const [viReview, viFiled, viCtx] = await Promise.all([door<VendorInvoiceRow[]>(user.id, 'ops_read', 'vendor_invoices', { status: 'review' }, aal).catch(() => [] as VendorInvoiceRow[]),
    door<VendorInvoiceRow[]>(user.id, 'ops_read', 'vendor_invoices', { status: 'filed', limit: 20 }, aal).catch(() => [] as VendorInvoiceRow[]),
    door<VendorCtx>(user.id, 'ops_read', 'expense_context', {}, aal).catch(() => null)]);
  const photos = await carPhotos(rows);
  return (<>
    <PageHead title="Expenses" kicker="A final month accepts no new or changed expense" />
    {/* R50 hotfix 2 (5143): phone first, from the receipt's photos */}
    <ReceiptInbox rows={inbox} base="/admin" />
    <VendorInvoices review={viReview} filed={viFiled} ctx={viCtx} base="/admin" />
    <ExpenseCapture inbox={typeof sp.inbox === 'string' && /^[0-9a-f-]{36}$/.test(sp.inbox) ? sp.inbox : undefined} />
    <p><Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/expenses?tab=month" data-testid="expense-month-link">This month by person, category and car</Link></p>
    {/* REQ-475 (5842): the subscriptions and their renewal dates */}
    {subs ? <Subscriptions data={subs} refresh="/admin/expenses" /> : <p className="alert alert--error" role="alert"><span>The subscriptions could not be read. Reload the page.</span></p>}
    <Card title="Logged from receipts"><ExpenseEntries rows={logged ?? []} base="/admin" categories={cats.rows} /></Card>
    <Card title="Enter an expense without a receipt photo"><SaveForm table="company_expenses" label="Add the expense" testId="expense-add" fields={[{ name: 'expense_on', label: 'Date', type: 'date', required: true, value: new Date().toISOString().slice(0, 10) }, { name: 'category', label: 'Category', type: 'select', required: true, options: cats.rows.map((c) => [c.code, c.label]) },
      { name: 'description', label: 'Description', required: true }, { name: 'amount_cents', label: 'Amount before HST', type: 'money', required: true }, { name: 'hst_cents', label: 'HST', type: 'money' }, { name: 'vehicle_id', label: 'Vehicle', type: 'car', options: vehicles.rows.map((v) => [v.id, `${v.make} ${v.model} ${v.plate ?? ''}`]) }]} /></Card>
    <Table<R> list="expenses" testId="expenses" rows={rows} empty="No expenses this month." cols={[{ key: 'expense_on', label: 'Date', render: (r) => d(r.expense_on) }, { key: 'category', label: 'Category', render: (r) => String(cats.rows.find((c) => c.code === r.category)?.label ?? r.category) }, { key: 'description', label: 'Description', className: 'wrap' }, { key: 'vehicle_name', label: 'Vehicle', render: (r) => <CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} /> },
      { key: 'amount_cents', label: 'Amount', num: true, render: (r) => $(r.amount_cents) }, { key: 'hst_cents', label: 'HST', num: true, render: (r) => $(r.hst_cents) },
      { key: 'act', label: '', render: (r) => r.voided_at ? `void: ${String(r.void_reason)}` : <Act action="expense_void" payload={{ id: r.id }} label="Void" fields={[{ name: 'reason', label: 'Reason', required: true }]} refresh={['/admin/expenses']} /> }]} />
  </>);
}
