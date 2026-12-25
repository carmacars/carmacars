import { listOrder } from '@/server/list-sorts';
import Link from '@/components/Link';
import { periodOf } from '@/features/owner/period';
import { ListFilters } from '@/features/list-filters/ListFilters';
import type { AdminPage } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { $, Badge, PageHead, Table, Tiles, d } from '@/features/admin/ui';

type R = Record<string, unknown>;
const lastMonth = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 1, 1)).toISOString().slice(0, 10); };

// Owner statements (11-statements-and-reports.md section 2).
export async function Statements({ ctx: { list }, sp }: { ctx: AdminPage; sp: Record<string, string | undefined> }) {
  // each tile counts its own status, whatever the list is filtered to
  const n = (status: string) => list('owner_statements', { eq: { status }, limit: 1 }).then((r) => r.count);
  const [{ rows }, drafts, approved, paid, owners] = await Promise.all([list('owner_statements', { eq: sp.status ? { status: sp.status } : {}, ...(await listOrder(sp.sort, 'statements')), limit: 300 }), n('draft'), n('approved'), n('paid'), list<{ id: string; legal_name: string; kind?: string }>('owners', { order: 'legal_name', asc: true, limit: 500 })]);
  return (<>
    <PageHead title="Owner statements">
      <Act action="statements_build_all" label="Build all for a month" fields={[{ name: 'month', label: 'Month (first day)', type: 'date', required: true, value: lastMonth() }]} refresh={['/admin/owner-money']} />
      <Act action="statement_build" label="Build one" variant="primary" testId="statement-build" go="/admin/statements/{id}" fields={[{ name: 'owner', label: 'Owner', type: 'select', required: true, options: owners.rows.filter((o) => o.kind !== 'company').map((o) => [o.id, o.kind === 'partner' ? `${o.legal_name} (partner)` : o.legal_name]) }, { name: 'month', label: 'Month (first day)', type: 'date', required: true, value: lastMonth() }]} />
    </PageHead>
    <Tiles items={[{ k: 'Drafts to approve', v: String(drafts), href: '/admin/owner-money?tab=statements&status=draft', warn: drafts > 0 },
      { k: 'Approved', v: String(approved), href: '/admin/owner-money?tab=statements&status=approved' },
      { k: 'Paid', v: String(paid), href: '/admin/owner-money?tab=statements&status=paid' }]} />
    <ListFilters id="admin-owner-money-statements-status" base="/admin/owner-money?tab=statements" sp={sp} chips={{ name: 'status', label: 'Status', value: sp.status ?? '', options: [['', 'All'], ['draft', 'Draft'], ['approved', 'Approved'], ['paid', 'Paid'], ['void', 'Void']] }} />
    <Table<R> list="statements" testId="statements" rows={rows} empty="No statements yet." cols={[{ key: 'statement_number', label: 'Statement', render: (r) => <Link prefetch={false} className="link" href={`/admin/statements/${String(r.id)}`}>{String(r.statement_number ?? 'draft')}</Link> },
      { key: 'owner_name', label: 'Owner' }, { key: 'statement_month', label: 'Period', render: (r) => periodOf(r as { statement_month: string }) }, { key: 'version', label: 'v', num: true },
      { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'owner_revenue_cents', label: 'Owner Revenue', num: true, render: (r) => $(r.owner_revenue_cents) },
      { key: 'deductions_cents', label: 'Deductions', num: true, render: (r) => $(r.deductions_cents) }, { key: 'payout_cents', label: 'Payout', num: true, render: (r) => $(r.payout_cents) }, { key: 'not_collected_cents', label: 'Not yet collected', num: true, render: (r) => Number(r.not_collected_cents ?? 0) > 0 ? <span data-testid="not-collected" title="Of this, this much is not yet collected (revenue counts when earned)">{$(r.not_collected_cents)}</span> : '' }, { key: 'payout_date', label: 'Payout date', render: (r) => d(r.payout_date) }]} />
  </>);
}
