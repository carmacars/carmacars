import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { vaPage, FN_LABEL } from '@/server/va';
import { Card, PageHead, Tiles, t, label } from '@/features/admin/ui';
import { plain, sentence } from '@/features/admin/words';
import { More } from '@/features/portal/Chrome';
import { HandoversToday } from '@/features/handover/HandoversToday';
import { BookedBoard } from '@/features/handover/BookedBoard';
import { UnfinishedRentals } from '@/features/supply/UnfinishedRentals';
import { seesUnfinished } from '@/features/supply/unfinished';
import type { DraftRow } from '@/server/actions/supply';
import { door } from '@/server/door';
import { FieldToday } from '@/features/staff-schedule/FieldToday';
import { TownhallCard } from '@/features/townhall/TownhallCard';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Today at a glance', path: '/staff/today', noindex: true, description: 'The day at a glance.' });

type Digest = { open: number; overdue: number; due_today: number; escalated: number; done_today: number; mine: number; by_type: Record<string, number>; pickups_today: number; returns_today: number;
  requests_waiting: number | null; payments_failed: number | null; next: Array<{ title: string; due_at: string }> };

// The digest of today (05-va.md section 1): what is open, late, due and done, and what comes next.
export default async function Today() {
  const { read, fn, user, aal } = await vaPage('/staff/today');
  const [d, drafts] = await Promise.all([read<Digest>('digest'), // r48 ops: Unfinished rentals belongs to Sales (and the Admin's own Today), not to every function's day
    seesUnfinished({ role: 'staff', fn }) ? door<DraftRow[]>(user.id, 'ops_read', 'drafts', { kind: 'rental' }, aal).catch(() => [] as DraftRow[]) : Promise.resolve([] as DraftRow[])]);
  return (
    <>
      <PageHead title="Today at a glance" kicker={FN_LABEL[fn]} purpose="Your open tasks in numbers, today's pickups and returns, and what comes next." />
      <div data-testid="digest"><Tiles items={[
        { k: 'Open', v: d.open, href: '/staff' }, { k: 'Overdue', v: d.overdue, warn: d.overdue > 0, href: '/staff?only=overdue' }, { k: 'Due today', v: d.due_today, href: '/staff?only=today' },
        { k: 'Mine', v: d.mine, href: '/staff?tab=mine' }]} />
        {/* REQ-1035: a figure that needs someone (above zero) stays in view; the rest fold */}
        <Tiles items={[...(d.escalated > 0 ? [{ k: 'Escalated', v: d.escalated, href: '/staff?only=escalated', warn: true }] : []),
          ...(d.requests_waiting ? [{ k: 'Requests waiting', v: d.requests_waiting, href: '/staff/requests', warn: true }] : []),
          ...(d.payments_failed ? [{ k: 'Payments failed (30 days)', v: d.payments_failed, href: '/staff/money', warn: true }] : [])]} />
        <More summary="More numbers" testId="digest-more"><Tiles items={[...(d.escalated > 0 ? [] : [{ k: 'Escalated', v: d.escalated, href: '/staff?only=escalated' }]), { k: 'Done today', v: d.done_today },
        { k: 'Pickups today', v: d.pickups_today }, { k: 'Returns today', v: d.returns_today }]} /></More></div>
      <TownhallCard userId={user.id} />
      <FieldToday userId={user.id} aal={aal} />
      <UnfinishedRentals rows={drafts} base="/staff" />
      <div className="adm-cols adm-cols--2">
        {fn !== 'finance' && <HandoversToday userId={user.id} aal={aal} base="/staff" />}
        {fn !== 'finance' && <BookedBoard userId={user.id} base="/staff" />}
        <Card title="Open by type">{Object.keys(d.by_type).length ? <ul className="adm-list">{Object.entries(d.by_type).map(([k, n]) => <li key={k}><Link prefetch={false} className="link" href={`/staff?type=${k}`}>{sentence(label(k))}</Link><span className="small muted">{n}</span></li>)}</ul> : <p className="small muted">Queue clear.</p>}</Card>
        <Card title="Coming next">{d.next.length ? <ul className="adm-list">{/* order: the task due first */ d.next.map((x, i) => <li key={i}><span>{plain(x.title)}</span><span className="adm-sub">{t(x.due_at)}</span></li>)}</ul> : <p className="small muted">Nothing scheduled.</p>}</Card>
      </div>
    </>
  );
}
