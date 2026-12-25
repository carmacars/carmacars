import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { tabOf } from '@/features/admin/hubs';
import { FinancePage } from '@/features/finance/FinancePage';
import type { BankLinesView, Dashboard } from '@/features/finance/model';
import type { UnmatchedView } from '@/features/finance/Unmatched';
import type { MoneySyncState } from '@/features/finance/MoneySync';
import { listOrder } from '@/server/list-sorts';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Finance', path: '/admin/finance', noindex: true, description: 'Cash position, money in and out, HST, receivables and the bank reconciliation.' });
const TABS = ['overview', 'bank', 'record', 'invoices', 'unmatched'] as const;
const MONTH = /^\d{4}-\d{2}-01$/;

// r49 (3480): Admin > Company > Finance
export default async function AdminFinance({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, list }, sp] = await Promise.all([page('/admin/finance'), searchParams]);
  const tab = tabOf(TABS, sp.tab);
  const [dash, lines] = await Promise.all([
    tab === 'overview' ? door<Dashboard>(user.id, 'admin_read', 'finance_dashboard', { month: MONTH.test(sp.month ?? '') ? sp.month : null }) : null,
    door<BankLinesView>(user.id, 'admin_read', 'bank_lines', { status: sp.status ?? null, limit: tab === 'bank' ? 300 : 1 })]);
  // REQ-976/977: the unmatched payments (and the staff who may have received one), the monthly sync
  const [unmatched, sync] = await Promise.all([door<UnmatchedView>(user.id, 'ops_read', 'money_in_unmatched', { status: tab === 'unmatched' ? sp.status ?? 'unmatched' : 'unmatched' }).catch(() => null),
    tab === 'overview' ? door<MoneySyncState>(user.id, 'ops_read', 'money_sync', {}).catch(() => null) : null]);
  const invoices = tab === 'invoices' ? { owner: (await list('owner_invoices', { ...(await listOrder(sp.sort, 'owner-invoices')), limit: 40 })).rows, insurer: (await list('insurer_invoices', { ...(await listOrder(sp.sort, 'insurer-invoices')), limit: 40 })).rows } : null;
  return <FinancePage tab={tab} invoices={invoices} dash={dash} lines={lines} base="/admin" bookingBase="/admin/bookings" unmatched={unmatched} sync={sync} me={user.id} sp={sp} userId={user.id} />;
}
