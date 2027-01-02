import { listOrder } from '@/server/list-sorts';
import type { AdminPage } from '@/server/admin/api';
import { PageHead, Search, Table, t } from '@/features/admin/ui';

type R = Record<string, unknown>;
// the database's own words, said plainly (REQ-1516)
const DID: Record<string, string> = { INSERT: 'Added', UPDATE: 'Changed', DELETE: 'Removed' };
const words = (v: unknown) => { const w = String(v ?? '').replace(/[._]+/g, ' ').trim(); return w.charAt(0).toUpperCase() + w.slice(1); };
const diff = (b: unknown, a: unknown) => {
  const x = (b ?? {}) as R; const y = (a ?? {}) as R;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]) && !['updated_at'].includes(k)).slice(0, 8)
    .map((k) => `${k}: ${x[k] === undefined ? '' : JSON.stringify(x[k])} to ${y[k] === undefined ? '' : JSON.stringify(y[k])}`).join('; ');
};

// The audit log viewer (03-admin.md section 16): read only, before and after as a field diff. Settings > Logs > Changes and
// Data access since r27 (/admin/audit redirects).
export async function Audit({ ctx: { list }, sp, tab }: { ctx: AdminPage; sp: Record<string, string | undefined>; tab: 'changes' | 'access' }) {
  const eq: Record<string, unknown> = {};
  if (sp.table) eq.entity_table = sp.table;
  if (sp.record) eq.entity_id = sp.record;
  const { rows, count } = tab === 'access' ? await list('data_access_log', { q: sp.q, ...(await listOrder(sp.sort, 'data-access-log')), limit: 200 }) : await list('audit_log', { eq, q: sp.q, ...(await listOrder(sp.sort, 'audit-log')), limit: 200 });
  return (<>
    <PageHead title={tab === 'access' ? 'Data access' : 'Changes'} kicker={`${count} entries`} purpose={tab === 'access' ? 'Who opened personal data, and when.' : 'Who changed what: each change with its before and after.'}><Search action={`/admin/logs?tab=${tab}`} value={sp.q} placeholder="Table, record id, value" /></PageHead>
    {tab === 'access' ? <Table<R> list="data-access-log" rows={rows} empty="No entries match." cols={Object.keys(rows[0] ?? { at: 1 }).slice(0, 7).map((k) => ({ key: k, label: k.replace(/_/g, ' ') }))} />
      : <Table<R> list="audit-log" testId="audit" rows={rows} empty="No entries match." cols={[{ key: 'at', label: 'When', render: (r) => t(r.at) }, { key: 'actor_name', label: 'Who', render: (r) => String(r.actor_name ?? r.actor_db_role ?? '') }, { key: 'action', label: 'Action', render: (r) => DID[String(r.action)] ?? words(r.action) }, { key: 'entity_table', label: 'What', render: (r) => words(r.entity_table) }, { key: 'entity_id', label: 'Record' }, { key: 'diff', label: 'Change', className: 'wrap', render: (r) => diff(r.before, r.after) }]} />}
  </>);
}
