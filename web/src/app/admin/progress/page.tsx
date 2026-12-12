import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Badge, Card, Filters, PageHead, Search, Table, Tiles } from '@/features/admin/ui';
import { STATUSES, STATUS_WORDS, areas, counts, filter, type Req } from '@/features/progress/model';
import board from '@/generated/requirements-board.json';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Progress board', path: '/admin/progress', noindex: true, description: 'Every requirement the owner has asked for, with its status and the reason when it is not done.' });

// REQ-530: Site health > Progress board. Every requirement of docs/owner/requirements.md (the file behind it is exported to
// docs/owner/requirements.json and to src/generated/requirements-board.json at each build), its status, and for a requirement
// that is not done the reason. The numbers on top follow the file: a deploy brings the latest.
type Row = Req & Record<string, unknown>;
export default async function Progress({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, sp] = await Promise.all([page('/admin/progress'), searchParams]);
  const all = board as Req[];
  const c = counts(all);
  const rows = filter(all, { status: sp.status, area: sp.area, q: sp.q, noReason: sp.reason === 'missing' });
  const base = '/admin/progress';
  return (<>
    <PageHead title="Progress board" kicker="Site health" purpose="Every requirement the owner has asked for, with its status. A requirement that is not done shows why." />
    <Tiles items={[
      { k: 'Done', v: `${c.done} of ${c.total}`, sub: `${c.pct}%`, href: `${base}?status=done` },
      { k: 'In progress', v: String(c['in progress']), href: `${base}?status=in+progress`, warn: c['in progress'] > 0 },
      { k: 'Not started', v: String(c['not started']), href: `${base}?status=not+started`, warn: c['not started'] > 0 },
      { k: 'Not done, no reason', v: String(c.noReason), href: `${base}?reason=missing`, warn: c.noReason > 0 }]} />
    <Card title="By area" testId="progress-areas">
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {areas(all).map((a) => (
          <li key={a.area} className="row" style={{ gap: 12, alignItems: 'center' }}>
            <Link prefetch={false} className="link" href={`${base}?area=${encodeURIComponent(a.area)}`} style={{ flex: '1 1 14rem', minWidth: 0, overflowWrap: 'anywhere' }}>{a.area}</Link>
            <progress value={a.done} max={a.total} aria-label={`${a.area}: ${a.done} of ${a.total} done`} style={{ flex: '0 1 10rem', minWidth: 0 }} />
            <span className="small muted">{a.done} of {a.total}</span>
          </li>))}
      </ul>
    </Card>
    <Filters base={base} name="status" value={sp.status ?? ''} sp={sp} options={[['', 'All'], ...STATUSES.map((s) => [s, STATUS_WORDS[s]] as [string, string])]} />
    <Search action={base} value={sp.q} placeholder="Search by number, title or area" />
    <Table<Row> testId="progress-table" sort={false} rows={rows as Row[]} empty="No requirement matches." cols={[
      { key: 'id', label: 'Requirement', render: (r) => <><b>{r.id}</b> {r.title}</> },
      { key: 'area', label: 'Area' },
      { key: 'status', label: 'Status', render: (r) => <Badge s={r.status === 'done' ? 'published' : r.status === 'in progress' ? 'needs_review' : 'draft'}>{STATUS_WORDS[r.status]}</Badge> },
      { key: 'reason', label: 'Why it is not done', render: (r) => (r.status === 'done' ? '' : r.reason || <span className="small muted">No reason stated yet</span>) },
      { key: 'done_when', label: 'Done when' }]} />
  </>);
}
