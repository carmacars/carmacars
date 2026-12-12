import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { rpc } from '@/lib/db/repo';
import { PageHead } from '@/features/admin/ui';
import { filterUseRows, type FilterUse } from '@/features/list-filters/use-counts';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Filter use', path: '/admin/filter-use', noindex: true, description: 'How often each list filter was used.' });

// REQ-453: every filter of every list with how many times it was used in the last 30 days, least used last, so a filter
// nobody uses can be cut.
export default async function FilterUse() {
  const { user } = await requireAdmin('/admin/filter-use');
  const rows = await rpc('filter_use_report', { p_user: user.id, p_days: 30 }, { role: 'service_role' }).then((r) => r as unknown as FilterUse[]).catch(() => []);
  const list = filterUseRows(rows);
  return (<>
    <PageHead title="Filter use" kicker="Logs" purpose="Uses of each list filter in the last 30 days." />
    {list.length === 0 ? <p className="muted" data-testid="filter-use-empty">No filter used yet.</p> : (
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Filter use"><table className="data" data-testid="filter-use">
        <thead><tr><th scope="col">List</th><th scope="col">Filter</th><th scope="col">Uses</th><th scope="col">Days used</th></tr></thead>
        <tbody>{list.map((r) => <tr key={`${r.list}:${r.filter}`}><th scope="row">{r.list}</th><td>{r.filter}</td><td className="num">{r.uses}</td><td className="num">{r.days}</td></tr>)}</tbody>
      </table></div>)}
  </>);
}
