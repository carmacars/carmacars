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
const PAGE = 40;
type Row = Req & Record<string, unknown>;
export default async function Progress({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, sp] = await Promise.all([page('/admin/progress'), searchParams]);
  const all = board as Req[];
  const c = counts(all);
  const rows = filter(all, { status: sp.status, area: sp.area, q: sp.q, noReason: sp.reason === 'missing' });
  // the newest first, a page at a time: all of them at once are hundreds of screens on a phone
  const show = Math.max(PAGE, Number(sp.show) || PAGE);
  const shown = [...rows].reverse().slice(0, show);
  const more = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1] && e[0] !== 'show')); more.set('show', String(show + PAGE));
  const base = '/admin/progress';
  return (<>
    <PageHead title="Progress board" kicker="Site health" purpose="Every requirement and its status." />
    <Tiles items={[
      { k: 'Done', v: `${c.done} of ${c.total}`, sub: `${c.pct}%`, href: `${base}?status=done` },
      { k: 'In progress', v: String(c['in progress']), href: `${base}?status=in+progress`, warn: c['in progress'] > 0 },
      { k: 'Not started', v: String(c['not started']), href: `${base}?status=not+started`, warn: c['not started'] > 0 },
      { k: 'Not done, no reason', v: String(c.noReason), href: `${base}?reason=missing`, warn: c.noReason > 0 }]} />
    <Card title="By area" testId="progress-areas">
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {areas(all).map((a) => (
          <li key={a.area}>
            <div className="row" style={{ gap: 12, justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'nowrap' }}>
              <Link prefetch={false} className="link" href={`${base}?area=${encodeURIComponent(a.area)}`} style={{ flex: '1 1 auto', minWidth: 0, overflowWrap: 'anywhere' }}>{a.area}</Link>
              <span className="small muted" style={{ flex: 'none', minWidth: '4.5rem', textAlign: 'right' }}>{a.done} of {a.total}</span>
            </div>
            <progress value={a.done} max={a.total} aria-label={`${a.area}: ${a.done} of ${a.total} done`} style={{ width: '100%' }} />
          </li>))}
      </ul>
    </Card>
    <Filters base={base} name="status" value={sp.status ?? ''} sp={sp} options={[['', 'All'], ...STATUSES.map((s) => [s, STATUS_WORDS[s]] as [string, string])]} />
    <Search action={base} value={sp.q} placeholder="Search by number, title or area" />
    <Table<Row> order="requirements, the newest number first" testId="progress-table" rows={shown as Row[]} empty="No requirement matches." cols={[
      { key: 'id', label: 'Requirement', render: (r) => <><b>{r.id}</b> {r.title}</> },
      { key: 'area', label: 'Area' },
      { key: 'asked', label: 'Asked' },
      { key: 'status', label: 'Status', render: (r) => <Badge s={r.status === 'done' ? 'published' : r.status === 'in progress' ? 'needs_review' : 'draft'}>{STATUS_WORDS[r.status]}</Badge> },
      { key: 'reason', label: 'Why it is not done', render: (r) => (r.status === 'done' ? '' : r.reason || <span className="small muted">No reason stated yet</span>) },
      { key: 'done_when', label: 'Done when' }]} />
    {rows.length > show ? <p><Link prefetch={false} scroll={false} className="btn btn--ghost" href={`${base}?${more}`}>Show {Math.min(PAGE, rows.length - show)} more of {rows.length - show}</Link></p> : null}
  </>);
}
