import { listOrder } from '@/server/list-sorts';
import { pageMeta } from '@/features/seo/meta';
import { periodOf } from '@/features/owner/period';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { vaPage } from '@/server/va';
import { tabOf } from '@/features/admin/hubs';
import { $, Badge, PageHead, Table, Tiles, d } from '@/features/admin/ui';
import { PayoutBoard, type PayoutBoardData } from '@/features/payouts/PayoutBoard';
import { INVOICE_BADGE, OPEN_INVOICE, statusText } from '@/features/owner-billing/shared';
import { OwnerTermsList, type OwnerTermsData } from '@/features/owner-billing/OwnerTermsList';
import { PayoutRunChart, type PayoutRunData } from '@/features/payouts/PayoutRunChart';
import { carScope } from '@/server/car-scope';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner money', path: '/staff/owner-money', noindex: true, description: 'Owner invoices, owner statements and payouts.' });

type R = Record<string, unknown>;
const TABS = ['invoices', 'statements', 'run', 'payouts', 'terms'] as const;
const INV: Array<[string, string]> = [['', 'All'], ['open', 'Open'], ['partly_paid', 'Partly paid'], ['failed', 'Failed'], ['in_arrears', 'In arrears']];
const ST: Array<[string, string]> = [['', 'All'], ['draft', 'Draft'], ['approved', 'Approved'], ['paid', 'Paid'], ['void', 'Void']];

// Finance > Owner money (r27 consolidation: Admin's Owner money for the finance role): every owner invoice and owner
// statement, read only (recording an owner's payment is on Money > To handle; approving a statement stays Admin's). The
// rows come through va_list (finance lists owner_invoices and owner_statements, migration 0031).
export default async function StaffOwnerMoney({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ list, read, user }, sp] = await Promise.all([vaPage('/staff/owner-money', ['finance']), searchParams]);
  const tab = tabOf(TABS, sp.tab);
  // each tile counts its own statuses, whatever the list is filtered to
  const count = (rel: string, status: string | string[]) => list(rel, { eq: { status }, limit: 1 }).then((r) => String(r.count));
  // REQ-793: every payout and where it is at Airwallex, read only (approving stays Admin's, in the Admin call)
  // REQ-482, REQ-449, REQ-448 (7111): every owner's terms, one row per car, read only
  if (tab === 'terms') return <OwnerTermsList data={await read<OwnerTermsData>('owner_terms_list')} />;
  if (tab === 'run') return <PayoutRunChart data={await read<PayoutRunData>('payout_run_chart')} admin={false} statementHref={(id) => `/files/owner_statement/${id}`} />;
  if (tab === 'payouts') return <PayoutBoard data={await read<PayoutBoardData>('payouts_board', { status: sp.status ?? '' })} base="/staff/owner-money?tab=payouts" sp={sp} admin={false} />;
  if (tab === 'statements') {
    const status = ST.some(([k]) => k === sp.status) ? sp.status ?? '' : '';
    const [{ rows }, drafts, approved, paid] = await Promise.all([list<R>('owner_statements', { eq: status ? { status } : {}, ...(await listOrder(sp.sort, 'statements')), limit: 300 }), count('owner_statements', 'draft'), count('owner_statements', 'approved'), count('owner_statements', 'paid')]);
    return (<>
      <PageHead title="Owner statements" purpose="What each owner earned each month. Drafts wait for an Admin." />
      <Tiles items={[{ k: 'Drafts', v: drafts, href: '/staff/owner-money?tab=statements&status=draft' },
        { k: 'Approved', v: approved, href: '/staff/owner-money?tab=statements&status=approved' },
        { k: 'Paid', v: paid, href: '/staff/owner-money?tab=statements&status=paid' }]} />
      <ListFilters id="staff-owner-money-status" base="/staff/owner-money?tab=statements" sp={{ tab: 'statements', ...(status ? { status } : {}) }} chips={{ name: 'status', label: 'Status', value: status, options: ST }} />
      <Table<R> list="statements" testId="statements" rows={rows} empty="No statements yet." cols={[{ key: 'statement_number', label: 'Statement', render: (r) => <a className="link" href={`/files/owner_statement/${String(r.id)}`} target="_blank" rel="noopener" data-testid="statement-pdf">{String(r.statement_number ?? 'draft')}</a> },
        { key: 'owner_name', label: 'Owner' }, { key: 'statement_month', label: 'Period', render: (r) => periodOf(r as unknown as { statement_month: string }) },
        { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'owner_revenue_cents', label: 'Owner Revenue', num: true, render: (r) => $(r.owner_revenue_cents) },
        { key: 'deductions_cents', label: 'Deductions', num: true, render: (r) => $(r.deductions_cents) }, { key: 'payout_cents', label: 'Payout', num: true, render: (r) => $(r.payout_cents) }, { key: 'not_collected_cents', label: 'Not yet collected', num: true, render: (r) => Number(r.not_collected_cents ?? 0) > 0 ? <span data-testid="not-collected" title="Of this, this much is not yet collected (revenue counts when earned)">{$(r.not_collected_cents)}</span> : '' }, { key: 'payout_date', label: 'Payout date', render: (r) => d(r.payout_date) }]} />
    </>);
  }
  const status = INV.some(([k]) => k === sp.status) ? sp.status ?? '' : '';
  const partly = status === 'partly_paid';
  const [found, open, failed, paid] = await Promise.all([
    list<R>('owner_invoices', { eq: { ...(status === 'open' || partly ? { status: OPEN_INVOICE } : status ? { status } : {}), ...(await carScope(user.id, sp)) }, ...(await listOrder(sp.sort, 'owner-invoices')), limit: 300 }), count('owner_invoices', OPEN_INVOICE), count('owner_invoices', 'failed'), count('owner_invoices', 'paid')]);
  const rows = partly ? found.rows.filter((r) => Number(r.paid_cents) > 0) : found.rows;
  return (<>
    <PageHead title="Owner invoices" purpose="What owners owe. Record a payment an owner made another way on Money > To handle." />
    <Tiles items={[{ k: 'Open', v: open, href: '/staff/owner-money?tab=invoices&status=open' },
      { k: 'Failed', v: failed, href: '/staff/owner-money?tab=invoices&status=failed', warn: Number(failed) > 0 },
      { k: 'Paid', v: paid, href: '/staff/owner-money?tab=invoices&status=paid' }]} />
    <ListFilters id="staff-owner-money-status" base="/staff/owner-money?tab=invoices" sp={{ tab: 'invoices', ...(status ? { status } : {}) }} chips={{ name: 'status', label: 'Status', value: status, options: INV }} />
    <Table<R> list="owner-invoices" testId="owner-invoices" rows={rows} empty="No owner invoices." cols={[{ key: 'invoice_number', label: 'Invoice', render: (r) => <a className="link" href={`/files/owner_invoice/${String(r.id)}`} target="_blank" rel="noopener">{String(r.invoice_number)}</a> }, { key: 'owner_name', label: 'Owner' },
      { key: 'billing_date', label: 'Billed', render: (r) => d(r.billing_date) }, { key: 'status', label: 'Status', render: (r) => <Badge s={INVOICE_BADGE[String(r.status)] ?? String(r.status)}>{statusText(String(r.status), Number(r.paid_cents) > 0 && OPEN_INVOICE.includes(String(r.status)))}</Badge> },
      { key: 'total_cents', label: 'Total', num: true, render: (r) => $(r.total_cents) }, { key: 'balance_cents', label: 'Balance', num: true, render: (r) => $(r.balance_cents) }]} />
  </>);
}
