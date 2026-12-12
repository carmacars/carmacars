import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { Card, PageHead } from '@/features/admin/ui';
import { ExpenseCapture } from '@/features/expenses/ExpenseCapture';
import { ExpenseEntries, type ExpenseEntry } from '@/features/expenses/ExpenseEntries';
import { Subscriptions, type SubData } from '@/features/expenses/Subscriptions';
import { ExpenseMonth, type ExpenseMonthView } from '@/features/expenses/ExpenseMonth';
import { ReceiptInbox, type ReceiptInboxRow } from '@/features/expenses/ReceiptInbox';
import { VendorInvoices, type VendorCtx, type VendorInvoiceRow } from '@/features/expenses/VendorInvoices';
import Link from '@/components/Link';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Expenses', path: '/staff/expenses', noindex: true, description: 'Log an expense from its receipt photos.' });

// R50 hotfix 2 (5143): Admin > Expenses' receipt capture for Finance and Fleet: take or upload the receipt photos, check what
// was read, save. The car's owner pays by default (the owner's next statement), or CarmaCars.
export default async function StaffExpenses({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ user, aal, fn }, sp] = await Promise.all([vaPage('/staff/expenses', ['finance', 'fleet']), searchParams]);
  // REQ-977 (Mahad doc 2 edit 20): Finance sees the month by person, category and car
  if (fn === 'finance' && sp.tab === 'month') {
    const m = typeof sp.month === 'string' && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : null;
    const v = await door<ExpenseMonthView>(user.id, 'ops_read', 'expense_month', { month: m }, aal);
    return (<><PageHead title="Expenses by month" /><p><Link prefetch={false} className="link" href="/staff/expenses">Back to Expenses</Link></p><ExpenseMonth v={v} base="/staff/expenses" payBack="/staff/field-spending" /></>);
  }
  const inbox = await door<ReceiptInboxRow[]>(user.id, 'ops_read', 'receipt_inbox', {}, aal).catch(() => [] as ReceiptInboxRow[]);
  // REQ-1018 (6520): vendor invoices we paid, waiting for a car, and the ones filed lately
  const [viReview, viFiled, viCtx] = await Promise.all([door<VendorInvoiceRow[]>(user.id, 'ops_read', 'vendor_invoices', { status: 'review' }, aal).catch(() => [] as VendorInvoiceRow[]),
    door<VendorInvoiceRow[]>(user.id, 'ops_read', 'vendor_invoices', { status: 'filed', limit: 20 }, aal).catch(() => [] as VendorInvoiceRow[]),
    door<VendorCtx>(user.id, 'ops_read', 'expense_context', {}, aal).catch(() => null)]);
  const [logged, subs] = await Promise.all([door<ExpenseEntry[]>(user.id, 'ops_read', 'expense_entries', { limit: 30 }, aal).catch(() => [] as ExpenseEntry[]),
    // REQ-475 (5842): Finance keeps the subscriptions with Admin
    fn === 'finance' ? door<SubData>(user.id, 'ops_read', 'subscriptions', {}, aal).catch(() => null) : Promise.resolve(null)]);
  return (<><PageHead title="Expenses" purpose="Log what you paid for a car or the company from the receipt: a photo is enough. Check what was read, then save." />
    <ReceiptInbox rows={inbox} base="/staff" />
    <VendorInvoices review={viReview} filed={viFiled} ctx={viCtx} base="/staff" />
    <ExpenseCapture inbox={typeof sp.inbox === 'string' && /^[0-9a-f-]{36}$/.test(sp.inbox) ? sp.inbox : undefined} />
    {fn === 'finance' && <p><Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/expenses?tab=month">This month by person, category and car</Link></p>}
    <Card title="Logged from receipts"><ExpenseEntries rows={logged ?? []} base="/staff" /></Card>
    {subs && <Subscriptions data={subs} refresh="/staff/expenses" />}</>);
}
