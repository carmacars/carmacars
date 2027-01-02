import Link from '@/components/Link';
import { VisitorPulse } from '@/features/pulse/VisitorPulse';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { pageMeta } from '@/features/seo/meta';
import { vaPage, FN_LABEL } from '@/server/va';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { Badge, Table, t } from '@/features/admin/ui';
import { plain, sentence } from '@/features/admin/words';
import { PortalHero } from '@/components/portal-ui/PortalHero';
import { StatCard } from '@/components/portal-ui/StatCard';
import { ProgressRing } from '@/components/portal-ui/ProgressRing';
import { WaitTimer } from '@/components/portal-ui/WaitTimer';
import { taskHref, type Task } from '@/features/va/tasks';
import { QueueLive } from '@/features/va/QueueLive';
import { buildLanes, laneOf, LANES, OTHER, requestNow, type Fn } from '@/features/va/lanes';
import { dayWords as longDay } from '@/features/admin/today/TodayBoard';
import { FigureLinks, Keys, LaneBoard, NextUp, ReplyBoard, type WaitingItem } from '@/features/va/QueueHome';
import { CarBoard, DayTimeline } from '@/features/va/FleetDay';
import { carBoard, type CalVehicle } from '@/features/va/carboard';
import { pctBps, type StaffCommissions } from '@/features/sales/Commissions';
import type { SalesFollowUp } from '@/features/va/SalesBoard';
import { signCount } from '@/features/manual/SignPages';
import { RemoteDuties, type SalesDuties } from '@/features/sales/RemoteDuties';
import { opensToYou, type ClaimInfo } from '@/features/offers/claim';
import { StaffDataHealthCard } from '@/features/admin/data-health/DataHealthCard';
import { LeadFollowUps, LeadsNotOpen, SalesDashboard } from '@/features/sales-leads/SalesDashboard';
import { SalesSteps } from '@/features/sales-leads/SalesSteps';
import type { Dashboard } from '@/features/sales-leads/model';
import { ClockCard } from '@/features/staff-clock/ClockCard';
import { TeamGroupCard } from '@/features/staff-clock/TeamGroupCard';
import { TownhallCard } from '@/features/townhall/TownhallCard';
import { MeetingsCard } from '@/features/meetings/MeetingsCard';
import { PayDetailsPrompt } from '@/features/staff/PayDetailsPrompt';
import { MyRewardsCard } from '@/features/staff-rewards/MyRewards';
import { PhoneFold } from '@/features/phone/Phone';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork, type WorkRow } from '@/features/phone/Work';
import { bookingPics, carPics } from '@/server/car-pics';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'To do', path: '/staff', noindex: true, description: 'The assistant\'s work queue.' });

type Digest = { open: number; overdue: number; due_today: number; escalated: number; done_today: number; mine: number };
type Req = { id: string; booking_number: string; status: string; state: string; vehicle: string; renter: string; returning: boolean; waiting_minutes: number; /** 5130 */ sample?: boolean; lead_id?: string;
  /** 0177 */ claim?: ClaimInfo | null; sales_opens_at?: string | null; sales_waits?: boolean };
type R = Record<string, unknown>;
// 0169: the bookings with a licence image or selfie waiting, for Sales
type LicenceWaiting = { booking_number: string; status: string; vehicle_label: string; renter_first_name: string | null; waiting: number; waiting_since: string };
type Board = { payments_failed: R[]; deposits_due: R[]; deposits_to_take: R[]; refunds: R[]; cancellations: R[]; owner_invoices: R[]; statements: R[] };
const REPLY: Record<string, { what: string; cta: string }> = {
  renter_message: { what: 'Renter message', cta: 'Reply' }, phone_missed_call: { what: 'Missed call', cta: 'Call back' }, account_phone_review: { what: 'Text to check', cta: 'Open' },
  live_chat_waiting: { what: 'Live chat', cta: 'Answer' }, chat_request: { what: 'Chat request', cta: 'Answer' }, chat_contact: { what: 'Chat contact', cta: 'Answer' }
};
/** The app's icon of a place in the page's menu. */
const QUICK_ICON: Array<[RegExp, string]> = [[/offers|quotes/, 'tag'], [/bookings/, 'plus'], [/renters/, 'search'], [/leads|pipeline/, 'users'], [/sales|growth|marketing/, 'chart'], [/money/, 'money'], [/trips|checks/, 'check'], [/calendar/, 'calendar'], [/fleet/, 'car']];
const QUICK: Record<Fn, Array<[string, string]>> = {
  cs: [['/staff/offers/new', 'Send an offer'], ['/staff/bookings/new', 'Add a rental'], ['/staff/renters', 'Find a renter']],
  sales: [['/staff/sales-leads', 'Leads'], ['/staff/quotes/new', 'New quote'], ['/staff/offers/new', 'Send an offer'], ['/staff/my-sales', 'My sales']],
  finance: [['/staff/money?tab=day', 'Payments by day'], ['/staff/money', 'Money to handle'], ['/staff/owner-money?tab=invoices', 'Owner money'], ['/staff/past-trips', 'Unfinished check-outs']],
  fleet: [['/staff/fleet', 'Field jobs'], ['/staff/checks', 'Daily checks'], ['/staff/calendar', 'Calendar']],
  growth: [['/staff/growth', 'Growth'], ['/staff/marketing', 'Marketing'], ['/staff/owner-pipeline', 'Owner pipeline']]
};

// My queue (05-va.md section 1.1; redesigned October 25, 2026, the owner: "extremely easy to use"): the next thing to do,
// the function's lanes as tiles with counts and live timers against the first reply target, the replies waiting (customer
// service and Sales), the function's own panel, then every open task by priority and due time. Each task opens the
// screen where it is done.
export default async function Queue({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read, fn, user, aal }, sp] = await Promise.all([vaPage('/staff'), searchParams]);
  const talk = fn === 'cs' || fn === 'sales';
  const now = requestNow();
  const [all, toSign, dg, target, reqs, chat, sales, board, jobs, cal, licences, duties, leadDash, mins] = await Promise.all([
    read<Task[]>('queue'), signCount(user.id),
    read<Digest>('digest').catch(() => null),
    door<{ minutes: number; words: string }>(user.id, 'ops_read', 'reply_target', {}, aal).catch(() => ({ minutes: 5, words: '5 minutes' })),
    talk ? read<Req[]>('requests').catch(() => [] as Req[]) : Promise.resolve([] as Req[]),
    talk ? read<{ waiting: number }>('chat_counts').catch(() => ({ waiting: 0 })) : Promise.resolve({ waiting: 0 }),
    fn === 'sales' ? read<{ commissions: StaffCommissions; follow_ups: SalesFollowUp[] }>('my_sales', { period: 'month' }).catch(() => null) : Promise.resolve(null),
    fn === 'finance' ? read<Board>('finance_board').catch(() => null) : Promise.resolve(null),
    fn === 'fleet' ? read<{ jobs: R[] }>('fleet_board').then((b) => b.jobs).catch(() => [] as R[]) : Promise.resolve([] as R[]),
    fn === 'fleet' ? read<{ vehicles: CalVehicle[] }>('calendar', { from: new Date(now - 86_400_000).toISOString(), to: new Date(now + 2 * 86_400_000).toISOString() }).then((c) => c.vehicles).catch(() => [] as CalVehicle[]) : Promise.resolve([] as CalVehicle[]),
    fn === 'sales' ? read<LicenceWaiting[]>('licences_waiting').catch(() => [] as LicenceWaiting[]) : Promise.resolve([] as LicenceWaiting[]),
    // 0174: in person or remote; a remote rep's checklist, touches, cover and reply time
    fn === 'sales' ? read<SalesDuties>('sales_duties').catch(() => null) : Promise.resolve(null),
    fn === 'sales' ? read<Dashboard>('sales_dashboard').catch(() => null) : Promise.resolve(null),
    // r35 (0970): the rep's outbound minutes through the site's Call button (to decide a full move to Twilio later); r48: with the rest
    fn === 'sales' ? read<{ today: number; week: number; month: number; calls_month: number }>('my_call_minutes').catch(() => null) : Promise.resolve(null)
  ]);
  const tm = target.minutes;
  const waiting = reqs.filter((r) => r.status === 'requested');
  const sinceOf = (min: number) => new Date(now - min * 60_000).toISOString();
  const oldestReq = waiting.reduce((m, r) => Math.max(m, r.waiting_minutes), -1);
  const lanes = buildLanes(fn, all, now, tm, {
    ...(talk ? { requests: { count: waiting.length, since: oldestReq >= 0 ? sinceOf(oldestReq) : null }, chat: { count: chat.waiting } } : {})
  });
  const top = lanes.find((l) => l.first) ?? null;
  const done = dg?.done_today ?? 0;

  // the cars the app's rows show (features/phone/Work.tsx)
  const [byBooking, byCar] = await Promise.all([bookingPics([...waiting.map((r) => r.booking_number), ...all.map((x) => x.booking_number), ...licences.map((l) => l.booking_number), ...(sales?.follow_ups ?? []).map((f) => f.booking_number)]), carPics([...all, ...jobs, ...cal.map((v) => ({ vehicle_id: v.id }))])]);
  const picOf = (x: Task) => byCar[x.vehicle_id ?? ''] ?? byBooking[x.booking_number ?? ''] ?? null;

  // the replies waiting: requests from the requests read, messages, calls and chats from the queue
  const replies: WaitingItem[] = talk ? [
    // 5130: a request for a sample car opens its enquiry (there is no booking), with the real cars to offer
    ...waiting.filter((r) => r.sample).map((r): WaitingItem => ({ key: `r-${r.id}`, what: 'Sample car request', who: r.renter, name: r.renter, detail: `${r.vehicle} · ${r.booking_number}`,
      since: sinceOf(r.waiting_minutes), href: `/staff/sales-leads/${r.lead_id ?? r.id}`, cta: 'Offer a real car', testId: `va-reply-${r.booking_number}` })),
    ...waiting.filter((r) => !r.sample).map((r): WaitingItem => ({ key: `r-${r.id}`, what: 'Booking request', name: r.renter, pic: byBooking[r.booking_number] ?? null, who: <>{r.renter} <span className="muted">{r.returning ? 'returning' : 'new'}</span></>, detail: [`${r.vehicle} · ${r.booking_number}`, r.sales_waits ? opensToYou(r.sales_opens_at) : r.claim && !r.claim.mine ? r.claim.text : null].filter(Boolean).join(' · '),
      since: sinceOf(r.waiting_minutes), ...(r.sales_waits || (r.claim && !r.claim.mine) ? { href: `/staff/bookings/${encodeURIComponent(r.booking_number)}`, cta: 'Open' } : { href: `/staff/bookings/${encodeURIComponent(r.booking_number)}?tab=review#rv-send`, cta: 'Send an offer' }), testId: `va-reply-${r.booking_number}` })),
    ...all.filter((x) => REPLY[x.task_type]).map((x): WaitingItem => ({ key: x.id, what: REPLY[x.task_type]!.what, who: x.renter_first_name ?? x.title, name: x.renter_first_name ?? x.title, detail: x.booking_number ?? undefined,
      since: x.created_at, href: taskHref(x), cta: REPLY[x.task_type]!.cta }))
  ].sort((a, b) => a.since.localeCompare(b.since)) : [];

  // REQ-1430: Sales' licences to check are work too: the page never says the queue is clear above one
  const toCheck: WaitingItem[] = fn === 'sales' ? licences.map((l): WaitingItem => ({ key: `l-${l.booking_number}`, what: 'Licence to check', who: l.renter_first_name ?? 'Renter', name: l.renter_first_name ?? 'Renter', pic: byBooking[l.booking_number] ?? null, detail: `${l.vehicle_label} · ${l.booking_number}`,
    since: l.waiting_since, href: `/staff/verify/${encodeURIComponent(l.booking_number)}`, cta: 'Review the licence' })) : [];
  // the full list below, filtered as before, and by lane
  const tab = sp.tab ?? 'all';
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date(now));
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date(iso)) : '');
  const laneDef = sp.lane ? [...LANES[fn], OTHER].find((l) => l.key === sp.lane) ?? null : null;
  const rows = all.filter((r) => (tab === 'all' || r.bucket === tab)
    && (!sp.only || (sp.only === 'overdue' ? r.overdue : sp.only === 'escalated' ? r.escalated : sp.only === 'today' ? day(r.due_at) === today : true))
    && (!sp.type || r.task_type === sp.type)
    && (!laneDef || laneOf(fn, r.task_type) === laneDef.key));
  const count = (b: string) => all.filter((r) => r.bucket === b).length;
  const dateWords = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(now));
  // the same number everywhere on the page: the tasks, and the requests and chats waiting that are not tasks (REQ-1454)
  const needs = lanes.reduce((n, l) => n + l.count, 0) + toCheck.length;
  const late = lanes.filter((l) => l.heat >= 2).length;
  const m = sales?.commissions.month;

  const money = board ? [
    { icon: 'alert', k: 'Failed payments', v: board.payments_failed.length, sub: 'last 30 days', href: '/staff/money#failed', warn: board.payments_failed.length > 0 },
    { icon: 'lock', k: 'Deposits to take', v: board.deposits_to_take.length, sub: 'pickups in two days', href: '/staff/money#deposits' },
    { icon: 'swap', k: 'Deposits due back', v: board.deposits_due.length, sub: 'this week', href: '/staff/money#deposits-back', warn: board.deposits_due.length > 0 },
    { icon: 'money', k: 'Refunds to request', v: board.cancellations.length, sub: 'after a cancellation', href: '/staff/money#refunds', warn: board.cancellations.length > 0 },
    { icon: 'clock', k: 'Refunds waiting', v: board.refunds.length, sub: 'in progress or to decide', href: '/staff/money#refunds-progress' },
    { icon: 'file', k: 'Owner statements', v: board.statements.length, sub: 'drafts to prepare', href: '/staff/money#statements' }] : [];

  return (
    <div className="va-home">
      <QueueLive open={all.length} />
      <PhoneOrder>
      {/* 1061: clock in and out (customer service, Fleet, Finance) */}
      <PhoneSlot at={3}>{(fn === 'cs' || fn === 'fleet' || fn === 'finance') && <ClockCard userId={user.id} aal={aal} />}</PhoneSlot>
      <PhoneSlot at={7}><TeamGroupCard userId={user.id} aal={aal} refresh="/staff" />
      {/* 2590: the weekly townhall, from the day before until it ends */}
      <PayDetailsPrompt userId={user.id} portal="va" />
      <TownhallCard userId={user.id} />
      {/* the co-owner doc 2 edit 8: the meetings this person is invited to, Join from 15 minutes before */}
      <MeetingsCard userId={user.id} /></PhoneSlot>
      <PhoneSlot at={1}>
      <PhoneTop testId="va-hero" day={longDay()} lead={needs ? `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you` : 'Your queue is clear'}
        menu={[...QUICK[fn].map(([href, label]) => ({ href, label, icon: QUICK_ICON.find(([re]) => re.test(href))?.[1] ?? 'list' })), { href: '/staff/today', label: 'Today at a glance', icon: 'clock' }]}
        figures={dg ? [{ key: 'open', icon: 'list', value: needs, label: 'Open', testId: 'va-stat-open' }, { key: 'overdue', icon: 'alert', value: dg.overdue, label: 'Overdue', urgent: dg.overdue > 0, hint: dg.overdue ? 'first' : null, href: '/staff?only=overdue', testId: 'va-stat-overdue' },
          { key: 'done', icon: 'tick', value: done, label: 'Done today', testId: 'va-stat-done' },
          m && m.scheme === 'sales_tier' ? { key: 'days', icon: 'chart', value: m.days, label: `of ${m.target_days} rental days`, hint: pctBps(m.rate_bps), href: '/staff/my-sales', testId: 'va-commission-ring' } : { key: 'due', icon: 'clock', value: dg.due_today, label: 'Due today', href: '/staff?only=today' }] : []}>
      <PortalHero testId="va-hero" titleId="va-title" kicker={<>{FN_LABEL[fn]} <span aria-hidden="true">/</span> {dateWords}, Toronto time</>} title="To do"
        lead={needs ? `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you${late ? `, ${late === 1 ? 'one lane is' : `${late} lanes are`} running late` : ''}. Start at Next up and work down.` : 'Your queue is clear. New work appears here by itself.'}
        stats={dg ? <>
          <StatCard label="Open" value={needs} testId="va-stat-open" />
          <StatCard label="Overdue" value={dg.overdue} testId="va-stat-overdue" sub={dg.overdue ? 'do these first' : 'none late'} />
          <StatCard label="Done today" value={done} testId="va-stat-done" sub={`${dg.due_today} due today`} />
        </> : undefined}
        actions={<>{QUICK[fn].map(([href, text], i) => <Link key={href} prefetch={false} className={`btn btn--sm ${i === 0 ? 'btn--primary' : 'btn--ghost'}`} href={href}>{text}</Link>)}
          <Link prefetch={false} className="btn btn--sm btn--ghost" href="/staff/today">Today at a glance</Link></>}
        media={m && m.scheme === 'sales_tier' ? (
          <Link prefetch={false} href="/staff/my-sales" className="va-hero-ring" data-testid="va-commission-ring">
            <ProgressRing value={m.days} max={m.target_days} size={132} stroke={11} accent label={`${m.days}`} sub={`of ${m.target_days} days`} title={`Rental days this month: ${m.days} of ${m.target_days}. Your rate now ${pctBps(m.rate_bps)}.`} />
            <span className="va-hero-ring__text"><b>{pctBps(m.rate_bps)} commission now</b>{duties?.mode ? <span data-testid="va-sales-mode">{duties.mode === 'remote' ? 'Remote' : 'In person'}</span> : null}<span>{m.next ? `${m.next.to_go} more rental days to ${pctBps(m.next.bps)}` : 'Top tier this month'}</span><span className="va-hero-ring__more">Open My sales</span></span>
          </Link>) : undefined} />

      </PhoneTop>
      </PhoneSlot>
      <PhoneSlot at={2}>
      {toSign > 0 && <PhoneWork grouped testId="va-to-sign" rows={[{ id: 'sign', icon: 'pencil', urgent: true, title: `${toSign === 1 ? 'A document' : `${toSign} documents`} to sign`, sub: 'Read and sign', href: '/staff/sign' }]}><p className="alert alert--warn" role="status" data-testid="va-to-sign"><span>You have {toSign === 1 ? 'a document' : `${toSign} documents`} to sign. <Link prefetch={false} className="link" href="/staff/sign">Read and sign</Link></span></p></PhoneWork>}

      <NextUp task={top?.first ?? null} lane={top} now={now} target={tm} userId={user.id} pic={top?.first ? picOf(top.first) : null} waiting={replies.find((r) => r.cta !== 'Open') ?? toCheck[0] ?? null} />
      {leadDash?.leads_open === false && <LeadsNotOpen />}</PhoneSlot>
      <PhoneSlot at={5}><LaneBoard lanes={lanes} now={now} target={tm} /></PhoneSlot>
      {/* r27 consolidation: Admin's Data health, this role's problem lines (fleet: car gaps; customer service: licences;
          Sales: stalled leads; finance: unmatched payments and deposits held). Shown only when something is open. */}
      <PhoneSlot at={9}><StaffDataHealthCard read={read} /></PhoneSlot>

      <PhoneSlot at={6}><LeadFollowUps rows={leadDash?.follow_ups} base="/staff/sales-leads" /></PhoneSlot>

      <div className="va-cols">
        <PhoneSlot at={4}>{talk && <ReplyBoard items={replies.slice(0, 8)} now={now} target={tm} moreHref="/staff/requests" more={replies.length > 8 ? <p className="small"><Link prefetch={false} className="link" href="/staff/requests">See all {replies.length}</Link></p> : null} />}</PhoneSlot>
        <PhoneSlot at={6}>{fn === 'sales' && (
          <PhoneWork title="Licences to check" testId="va-licences" count={licences.length} empty={null} rows={licences.slice(0, 8).map((l): WorkRow => ({ id: l.booking_number, title: l.renter_first_name ?? 'Renter', sub: `${l.vehicle_label} · ${l.booking_number}`, pic: byBooking[l.booking_number] ?? null, pills: [{ label: `${l.waiting} ${l.waiting === 1 ? 'image' : 'images'} to check`, tone: 'warn' }],
            href: `/staff/verify/${encodeURIComponent(l.booking_number)}`, testId: `va-licence-${l.booking_number}`, act: <Link prefetch={false} className="btn btn--sm btn--ghost" href={`/staff/verify/${encodeURIComponent(l.booking_number)}`}>Review the licence</Link> }))}>
          <section className="va-section pu-panel" aria-labelledby="va-lic-h" data-testid="va-licences">
            <div className="va-section__head"><h2 className="va-section__title" id="va-lic-h">Licences to check</h2><p className="va-section__note">{licences.length ? `${licences.length} ${licences.length === 1 ? 'booking' : 'bookings'} with a licence or selfie waiting` : 'Nothing waiting'}</p></div>
            {licences.length ? <ul className="va-replies">{licences.slice(0, 8).map((l) => (
              <li key={l.booking_number} className="va-reply" data-testid={`va-licence-${l.booking_number}`}>
                <WaitTimer since={l.waiting_since} now={now} label="Waiting" />
                <span className="va-reply__text"><span className="va-reply__what">{l.waiting} {l.waiting === 1 ? 'image' : 'images'} to check</span><span className="va-reply__who">{l.renter_first_name ?? 'Renter'}<span className="va-reply__detail">{l.vehicle_label} · {l.booking_number}</span></span></span>
                <Link prefetch={false} className="btn btn--sm btn--primary va-reply__cta" href={`/staff/verify/${encodeURIComponent(l.booking_number)}`}>Review the licence</Link>
              </li>))}</ul> : <p className="va-empty-line">Every licence sent is decided.</p>}
          </section></PhoneWork>)}</PhoneSlot>
        <PhoneSlot at={11}>{fn === 'sales' && mins && (
          <PhoneWork grouped testId="va-call-minutes" rows={[{ id: 'calls', icon: 'phone', title: 'My call minutes', sub: `Today ${mins.today} · This week ${mins.week} · ${mins.calls_month} ${mins.calls_month === 1 ? 'call' : 'calls'} this month`, right: `${mins.month} min`, rightSub: 'this month' }]}>
          <section className="va-section pu-panel" aria-labelledby="va-calls-h" data-testid="va-call-minutes">
            <div className="va-section__head"><h2 className="va-section__title" id="va-calls-h">My call minutes</h2><p className="va-section__note">Connected calls from the site&apos;s Call button</p></div>
            <p className="small">Today <b>{mins.today}</b> min · This week <b>{mins.week}</b> min · This month <b>{mins.month}</b> min ({mins.calls_month} {mins.calls_month === 1 ? 'call' : 'calls'})</p>
          </section></PhoneWork>)}</PhoneSlot>
        <PhoneSlot at={6}>{fn === 'sales' && sales && (
          <PhoneWork title="Follow-ups due" testId="va-followups" count={sales.follow_ups.length} empty={null} rows={sales.follow_ups.slice(0, 6).map((f): WorkRow => ({ id: f.booking_number, title: f.renter ?? 'Renter', sub: `${f.vehicle} · ${f.booking_number}`, pic: byBooking[f.booking_number] ?? null, pills: [{ label: f.step, tone: 'warn' }], href: `/staff/bookings/${encodeURIComponent(f.booking_number)}` }))}>
          <section className="va-section pu-panel" aria-labelledby="va-fu-h" data-testid="va-followups">
            <div className="va-section__head"><h2 className="va-section__title" id="va-fu-h">Follow-ups due</h2><p className="va-section__note">{sales.follow_ups.length ? `${sales.follow_ups.length} deals to move on` : 'Nothing to follow up'}</p></div>
            {sales.follow_ups.length ? <><CarBar rows={sales.follow_ups} /><ul className="va-replies">{/* order: the follow-up due first */ <CarItems rows={sales.follow_ups} max={6}>{(f) => (
              <li key={f.booking_number} className="va-reply">
                {f.due_at ? <WaitTimer since={f.due_at} now={now} label="Due since" /> : <span className="pu-timer pu-timer--calm"><span className="pu-timer__clock">open</span></span>}
                <span className="va-reply__text"><span className="va-reply__what">{f.step}</span><span className="va-reply__who">{f.renter ?? 'Renter'}<span className="va-reply__detail">{f.vehicle} · {f.booking_number}</span></span></span>
                <Link prefetch={false} className="btn btn--sm btn--ghost va-reply__cta" href={`/staff/bookings/${encodeURIComponent(f.booking_number)}`}>Open</Link>
              </li>)}</CarItems>}</ul></> : <p className="va-empty-line">Every deal is confirmed or closed.</p>}
          </section></PhoneWork>)}</PhoneSlot>
        <PhoneSlot at={4}>{fn === 'finance' && board && (
          <PhoneWork grouped title="Money today" testId="va-money" action={{ label: 'Open the money board', href: '/staff/money' }} rows={money.map((x): WorkRow => ({ id: x.k, icon: x.icon, title: x.k, sub: x.sub, right: String(x.v), urgent: x.warn, href: x.href }))}>
          <section className="va-section pu-panel" aria-labelledby="va-money-h" data-testid="va-money">
            <div className="va-section__head"><h2 className="va-section__title" id="va-money-h">Money today</h2><Link prefetch={false} className="link small" href="/staff/money">Open the money board</Link></div>
            <FigureLinks label="Money to handle" items={money} />
          </section></PhoneWork>)}</PhoneSlot>
        <PhoneSlot at={4}>{fn === 'fleet' && <DayTimeline jobs={jobs} now={now} pics={byCar} />}</PhoneSlot>
        <PhoneSlot at={6}>{fn === 'fleet' && <CarBoard rows={carBoard(cal, now)} now={now} pics={byCar} compact carHref={(id) => `/staff/vehicles/${id}`} />}</PhoneSlot>
        <PhoneSlot at={10}><section className="va-section pu-panel" aria-labelledby="va-find-h" data-testid="va-find">
          <div className="va-section__head"><h2 className="va-section__title" id="va-find-h">{fn === 'sales' ? 'Find a car' : 'Find a renter'}</h2><p className="va-section__note va-kbdhint">Press <kbd>/</kbd> to search from anywhere on this page.</p></div>
          <form className="va-find" action={fn === 'sales' ? '/staff/cars' : '/staff/renters'} role="search">
            <label className="vh" htmlFor="va-find-q">{fn === 'sales' ? 'Car code, plate, VIN or name' : 'Name, email or booking number'}</label>
            <input className="input" id="va-find-q" name="q" type="search" minLength={3} placeholder={fn === 'sales' ? 'Car code, plate, VIN or name' : 'Name, email or booking number'} data-shortcut="/" />
            <button className="btn btn--primary btn--sm" type="submit">Find</button>
          </form>
          <p className="small muted">{fn === 'sales' ? 'At least 3 characters. Send an offer from the car you find.' : 'Every search is logged. At least 3 characters.'}</p>
        </section></PhoneSlot>
      </div>

      <PhoneSlot at={8}>{duties?.mode === 'remote' && <RemoteDuties d={duties} own />}
      {leadDash && leadDash.leads_open !== false && <SalesDashboard d={leadDash} base="/staff/sales-leads" />}</PhoneSlot>
      <PhoneSlot at={14}>{leadDash && leadDash.leads_open !== false && <PhoneFold title="Your steps for every lead" icon="list"><SalesSteps /></PhoneFold>}</PhoneSlot>
      {/* REQ-677: the live visitor map and the visitor totals, anonymous, for every staff function */}
      <PhoneSlot at={13}><PhoneFold title="Visitors" hint="Who is on the site now" icon="eye"><VisitorPulse /></PhoneFold></PhoneSlot>

      {/* r48 (3261): the staff member's discount, tier and free rental days */}
      <PhoneSlot at={12}><MyRewardsCard userId={user.id} aal={aal} href="/staff/rewards" /></PhoneSlot>

      <PhoneSlot at={8}><section className="va-section" aria-labelledby="va-all-h">
        <div className="va-section__head"><h2 className="va-section__title" id="va-all-h">Every open task</h2>
          <p className="va-section__note">{all.length} open, most urgent first. Open a task to do it, or take one nobody has yet.</p></div>
        {laneDef && <p className="va-chip" data-testid="va-lane-filter">Showing {laneDef.label.toLowerCase()} <Link prefetch={false} className="link" href="/staff">Show every task</Link></p>}
        <ListFilters id="staff-queue" base="/staff" sp={sp.tab === 'all' ? { ...sp, tab: undefined } : sp}
          chips={{ name: 'tab', label: 'Whose', options: [['', `All (${all.length})`], ['mine', `Mine (${count('mine')})`], ['unassigned', `Unassigned (${count('unassigned')})`], ['waiting', `Waiting (${count('waiting')})`]] }}
          kept={['only', 'type']} />
        <PhoneWork testId="queue" rows={rows.map((r): WorkRow => ({ id: r.id, href: taskHref(r), title: plain(r.title), sub: [r.booking_number ?? r.plate ?? r.vehicle_name, r.due_at ? `Due ${t(r.due_at)}` : null].filter(Boolean).join(' · ') || null, icon: 'check', testId: `task-${r.task_type}`,
          pic: picOf(r) ?? (r.booking_number ? null : undefined), pills: [...(r.escalated ? [{ label: 'Escalated', tone: 'red' as const }] : []), ...(r.overdue ? [{ label: 'Overdue', tone: 'red' as const }] : []), { label: sentence(r.priority), tone: r.priority === 'urgent' ? 'red' as const : r.priority === 'high' ? 'warn' as const : 'grey' as const }, ...(r.assigned_to === user.id ? [{ label: 'Mine', tone: 'ink' as const }] : r.assignee_name ? [{ label: r.assignee_name }] : [])],
          act: <><Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/tasks/${r.id}`}>Sheet</Link>{r.assigned_to !== user.id && <Act action="task_take" payload={{ id: r.id }} label="Take it" refresh={['/staff']} />}</> }))}
          empty={{ icon: 'tick', title: all.length ? 'No task matches these filters' : 'Queue clear' }}>
        <Table<Task & Record<string, unknown>> list="staff-queue" order="To do: urgent and due first" testId="queue" limit={20 /* REQ-1299: 84 tasks were 30 phone screens; the sort and the car filter still read every task */} carOf={(r) => r.id} caption="Open tasks" rows={rows as Array<Task & Record<string, unknown>>} empty={all.length ? 'No task matches these filters. Choose All to see every open task.' : 'No open tasks. New tasks appear here as they come in.'} cols={[
          { key: 'priority', label: 'Priority', render: (r) => <Badge s={r.priority === 'urgent' ? 'failed' : r.priority === 'high' ? 'needs_review' : 'open'}>{sentence(r.priority)}</Badge> },
          { key: 'title', label: 'Task', className: 'wrap', render: (r) => <><Link prefetch={false} className="link" href={taskHref(r)} data-testid={`task-${r.task_type}`}>{plain(r.title)}</Link>{r.escalated ? <span className="adm-flag adm-flag--red">escalated</span> : null}</> },
          { key: 'record', label: 'Record', render: (r) => r.booking_number ?? r.plate ?? r.vehicle_name ?? '' },
          { key: 'due_at', label: 'Due', render: (r) => <span className={r.overdue ? 'adm-late' : undefined}>{t(r.due_at)}</span> },
          { key: 'created_at', label: 'Waiting', render: (r) => <WaitTimer since={r.created_at} now={now} /> },
          { key: 'assignee_name', label: 'Assigned to', render: (r) => r.assigned_to === user.id ? 'me' : (r.assignee_name ?? '') },
          { key: 'procedure_no', label: 'Procedure', render: (r) => r.procedure_no ? `P${r.procedure_no}` : '' },
          { key: 'act', label: 'Actions', render: (r) => <span className="adm-actions"><Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/tasks/${r.id}`}>Sheet</Link>
            {r.assigned_to !== user.id && <Act action="task_take" payload={{ id: r.id }} label="Take it" refresh={['/staff']} />}</span> }]} /></PhoneWork>
      </section></PhoneSlot>
      </PhoneOrder>
      <Keys items={[['/', fn === 'sales' ? 'find a car' : 'find a renter'], ['g t', 'To do'], ...(talk ? [['g r', 'Requests'] as [string, string]] : []), ['g c', 'Calendar']]} />
    </div>
  );
}
