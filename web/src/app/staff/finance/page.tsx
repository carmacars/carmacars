import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { STAFF_ONLY } from '@/server/portal-access';
import { tabOf } from '@/features/admin/hubs';
import { FinancePage } from '@/features/finance/FinancePage';
import type { BankLinesView, Dashboard } from '@/features/finance/model';
import type { UnmatchedView } from '@/features/finance/Unmatched';
import type { MoneySyncState } from '@/features/finance/MoneySync';
import { listOrder } from '@/server/list-sorts';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Finance', path: '/staff/finance', noindex: true, description: 'Cash position, money in and out, HST, receivables and the bank reconciliation.' });
const TABS = ['overview', 'bank', 'record', 'invoices', 'unmatched'] as const;
const MONTH = /^\d{4}-\d{2}-01$/;

// r49 (3480): Finance > Money > Finance, Admin's Finance page for the Finance role (Finance only; the database checks each read)
export default async function StaffFinance({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, sp] = await Promise.all([vaPage('/staff/finance', STAFF_ONLY.finance), searchParams]);
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const tab = tabOf(TABS, sp.tab);
  const [dash, lines] = await Promise.all([
    tab === 'overview' ? ctx.read<Dashboard>('finance_dashboard', { month: MONTH.test(one('month') ?? '') ? one('month') : null }) : null,
    ctx.read<BankLinesView>('bank_lines', { status: one('status') ?? null, limit: tab === 'bank' ? 300 : 1 })]);
  // REQ-976/977: the unmatched payments (and the staff who may have received one), the monthly sync
  const [unmatched, sync] = await Promise.all([ctx.read<UnmatchedView>('money_in_unmatched', { status: tab === 'unmatched' ? one('status') ?? 'unmatched' : 'unmatched' }).catch(() => null),
    tab === 'overview' ? ctx.read<MoneySyncState>('money_sync', {}).catch(() => null) : null]);
  const q = Object.fromEntries(['booking', 'invoice', 'claim', 'car', 'owner', 'new'].map((k) => [k, one(k)]));
  const invoices = tab === 'invoices' ? { owner: (await ctx.list('owner_invoices', { ...(await listOrder(one('sort'), 'owner-invoices')), limit: 40 })).rows as Array<Record<string, unknown>>, insurer: null } : null;
  return <FinancePage tab={tab} invoices={invoices} dash={dash} lines={lines} base="/staff" bookingBase="/staff/bookings" unmatched={unmatched} sync={sync} me={ctx.user.id} sp={q} userId={ctx.user.id} aal={ctx.aal} />;
}
