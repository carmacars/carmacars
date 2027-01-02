import { pageMeta } from '@/features/seo/meta';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { page } from '@/server/admin/api';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { adminTaskHref } from '@/features/va/tasks';
import { Badge, BookingLink, PageHead, Table, t } from '@/features/admin/ui';
import { fnWord, plain, sentence } from '@/features/admin/words';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork } from '@/features/phone/Work';
import { bookingPics, carPics } from '@/server/car-pics';
import { More } from '@/features/portal/Chrome';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Staff tasks', path: '/admin/tasks', noindex: true, description: 'Every queue.' });
type R = Record<string, unknown>;
const inADay = () => new Date(Date.now() + 86_400_000).toISOString();

// Tasks in every queue: assign, snooze, complete, escalate, and each one's link to where its work is done (0078).
export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ list, read, user }, sp] = await Promise.all([page('/admin/tasks'), searchParams]);
  const one = /^[0-9a-f-]{36}$/.test(sp.task ?? '') ? sp.task! : null;   // REQ-1529: an alert about a To do opens that one, done or not
  const eq: Record<string, unknown> = one ? { id: one } : { status: sp.status === 'done' ? ['done', 'cancelled'] : ['open', 'in_progress', 'waiting'] };
  if (sp.queue) eq.queue = sp.queue;
  if (sp.mine) eq.assigned_to = user.id;
  const person = /^[0-9a-f-]{36}$/.test(sp.person ?? '') ? sp.person! : null;   // REQ-990: from the person's page
  if (person) eq.assigned_to = person;
  const [{ rows: all, count: total }, who] = await Promise.all([list('tasks', { eq, order: 'due_at', asc: true, limit: 500 }),
    person ? read<{ staff: Array<{ id: string; full_name: string | null; email: string }> }>('settings').then((s) => s.staff.find((x) => x.id === person) ?? null) : null]);
  // REQ-1022: a deposit To do the site holds back until somebody can act on it (app.todo_held_back) shows only by its own link
  const rows = one ? all : all.filter((r) => !(r.status === 'waiting' && String(r.waiting_reason ?? '').startsWith('By itself: ')));
  const count = total === null || total === undefined ? total : total - (all.length - rows.length);
  const R = ['/admin/tasks'];
  const tomorrow = inADay();
  const [byCar, byBooking] = await Promise.all([carPics(rows), bookingPics(rows.map((r) => r.booking_number as string | null))]);
  const where = (r: R) => { const href = adminTaskHref({ task_type: String(r.task_type ?? ''), booking_number: (r.booking_number as string | null) ?? null, vehicle_id: (r.vehicle_id as string | null) ?? null,
    related_table: (r.related_table as string | null) ?? null, related_id: (r.related_id as string | null) ?? null, owner_id: (r.owner_id as string | null) ?? null });
    return href === '/admin/tasks' ? null : href; };
  const lateOf = (r: R) => typeof r.due_at === 'string' && new Date(r.due_at) < new Date();
  const overdue = rows.filter(lateOf).length;
  const act = {
    mine: (r: R) => <Act action="task_assign" payload={{ id: r.id }} label="Mine" refresh={R} />,
    snooze: (r: R) => <Act action="task_snooze" payload={{ id: r.id }} label="Snooze" fields={[{ name: 'until', label: 'Until', type: 'datetime', required: true, value: tomorrow }, { name: 'reason', label: 'Reason' }]} refresh={R} />,
    done: (r: R) => <Act action="task_complete" payload={{ id: r.id }} label="Done" variant="primary" fields={[{ name: 'note', label: 'Note' }]} refresh={R} />,
    escalate: (r: R) => (r.escalated ? null : <Act action="task_escalate" payload={{ id: r.id }} label="Escalate" fields={[{ name: 'reason', label: 'Reason', required: true }]} refresh={R} />)
  };
  return (<PhoneOrder>
    <PhoneSlot at={1}><PhoneTop testId="tasks-top" lead={sp.status === 'done' ? `${count} done` : count ? `${count} open ${count === 1 ? 'task' : 'tasks'}` : 'No open tasks'} day={who ? `For ${who.full_name ?? who.email}` : sp.status === 'done' ? 'Done and cancelled' : overdue ? `${overdue} overdue` : 'None overdue'}
      menu={[{ href: '/admin/tasks?queue=finance', label: 'Finance tasks', icon: 'money' }, sp.status === 'done' ? { href: '/admin/tasks', label: 'Open tasks', icon: 'list' } : { href: '/admin/tasks?status=done', label: 'Done tasks', icon: 'tick' }]}>
    <PageHead title={one ? 'One task' : who ? `Tasks of ${who.full_name ?? who.email}` : 'Staff tasks'} kicker={`${count} shown`} purpose={person || one ? undefined : 'Every open task in every queue. Your own list is To do.'}>
      {(person || one) && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/tasks">Everyone&apos;s tasks</Link>}
    </PageHead></PhoneTop></PhoneSlot>
    <PhoneSlot at={2}><ListFilters id="admin-tasks-queue" base="/admin/tasks" sp={sp} chips={{ name: 'queue', label: 'Queue', value: sp.queue ?? '', options: [['', 'All queues'], ['admin', 'Admin'], ['cs', 'Customer service'], ['sales', 'Sales'], ['fleet', 'Fleet'], ['tech', 'Website (Claude)']] }} /></PhoneSlot>
    {/* r32: five chips; Finance's tasks and the done ones are links (the old ?queue= and ?status= still work) */}
    <p className="small"><Link prefetch={false} className="link" href="/admin/tasks?queue=finance">Finance tasks</Link> · <Link prefetch={false} className="link" href="/admin/tasks?status=done">Done tasks</Link></p>
    <PhoneSlot at={3}><PhoneWork testId="tasks" empty={{ icon: 'tick', title: 'No open tasks' }} rows={rows.map((r) => { const done = ['done', 'cancelled'].includes(String(r.status)); const href = where(r); return {
      id: String(r.id), title: plain(r.title), sub: [r.booking_number, r.assignee_name, r.due_at ? `Due ${t(r.due_at)}` : null].filter(Boolean).join(' · ') || null, quote: r.detail ? plain(r.detail) : null, icon: 'check', href,
      pic: byCar[String(r.vehicle_id ?? '')] ?? byBooking[String(r.booking_number ?? '')] ?? (r.booking_number ? null : undefined),
      pills: [...(r.escalated ? [{ label: 'Escalated', tone: 'red' as const }] : []), ...(!done && lateOf(r) ? [{ label: 'Overdue', tone: 'red' as const }] : []), { label: sentence(r.priority), tone: r.priority === 'urgent' ? 'red' as const : 'grey' as const }, { label: fnWord(r.queue) }, ...(r.status === 'open' ? [] : [{ label: sentence(r.status) }])],
      act: done ? null : <>{href ? <Link prefetch={false} className="btn btn--ghost btn--sm" href={href} data-testid="task-go">Open</Link> : null}{act.done(r)}</>, more: done ? null : <>{act.mine(r)}{act.snooze(r)}{act.escalate(r)}</> }; })}>
    <Table<R> list="tasks" order="To do: what is due first" testId="tasks" limit={25} carOf={(r) => String(r.vehicle_id ?? r.id)} rows={rows} empty="No open tasks." cols={[{ key: 'due_at', label: 'Due', render: (r) => <span className={typeof r.due_at === 'string' && new Date(r.due_at) < new Date() ? 'adm-late' : undefined}>{t(r.due_at)}</span> },
      { key: 'title', label: 'Task', className: 'wrap', render: (r) => <>{r.priority && r.priority !== 'normal' ? <><Badge s={r.priority === 'urgent' ? 'failed' : 'open'}>{sentence(r.priority)}</Badge> </> : null}{(() => { const href = where(r); return href ? <Link prefetch={false} className="link" href={href} data-testid="task-go">{plain(r.title)}</Link> : plain(r.title); })()}{r.escalated ? <span className="adm-flag adm-flag--red">escalated</span> : null}<span className="adm-sub muted small"> {fnWord(r.queue)}</span>{r.detail ? plain(r.detail).length > 160 ? <More summary="Details" testId="task-detail"><span className="muted small">{plain(r.detail)}</span></More> : <span className="adm-sub muted small"> {plain(r.detail)}</span> : null}</> },
      { key: 'booking_number', label: 'Booking', render: (r) => r.booking_number ? <BookingLink n={r.booking_number} /> : null },
      { key: 'assignee_name', label: 'Assigned', render: (r) => r.assigned_to && r.assignee_name ? <Link prefetch={false} className="link" href={`/admin/staff/${String(r.assigned_to)}`}>{String(r.assignee_name)}</Link> : <span className="muted">nobody</span> }, { key: 'status', label: 'Status', render: (r) => sentence(r.status) },
      { key: 'act', label: 'Actions', className: 'task-acts', render: (r) => ['done', 'cancelled'].includes(String(r.status)) ? null : <span className="adm-actions">
        {act.done(r)}{act.mine(r)}
        <details className="adm-more" data-testid="task-more"><summary className="link small">More</summary><span className="adm-actions">{act.snooze(r)}{act.escalate(r)}</span></details></span> }]} /></PhoneWork></PhoneSlot>
  </PhoneOrder>);
}
