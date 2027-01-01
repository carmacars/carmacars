import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { HandoversToday } from '@/features/handover/HandoversToday';
import { BookedBoard } from '@/features/handover/BookedBoard';
import { door } from '@/server/door';
import { adminCounts } from '@/server/admin-counts';
import { BookingLink, Card, PageHead, t } from '@/features/admin/ui';
import { TodayBoard, boardTiles, dayWords as longDay, type Dash } from '@/features/admin/today/TodayBoard';
import { phoneFigures } from '@/features/admin/today/board';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork, type WorkRow } from '@/features/phone/Work';
import { bookingPics, carPics } from '@/server/car-pics';
import { Prompts } from '@/features/admin/todo/Prompts';
import type { Todo } from '@/features/admin/todo/types';
import { Teams } from '@/features/admin/todo/Teams';
import { greetName } from '@/features/admin/today/greeting';
import { needCount, needSentence, ownClear, ownLines } from '@/features/admin/todo/need';
import { UsageBanner, UsageCards } from '@/features/usage/UsageCards';
import { More } from '@/features/portal/Chrome';
import { DataHealthCard } from '@/features/admin/data-health/DataHealthCard';
import { TownhallCard } from '@/features/townhall/TownhallCard';
import { OnboardingApprovals } from '@/features/staff-onboarding/Approvals';
import type { ApprovalRow } from '@/features/staff-onboarding/model';
import { InterviewsToday } from '@/features/careers/admin/InterviewsToday';
import { UnfinishedRentals } from '@/features/supply/UnfinishedRentals';
import type { DraftRow } from '@/server/actions/supply';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'To do', path: '/admin', noindex: true, description: 'What needs an Admin now, in order.' });

interface Health {
  enabled: boolean; interval: number; alert_email: string;
  rules?: { page_minutes: number; email_minutes: number; max_emails: number; quiet_from: number; quiet_until: number; quiet_outage_minutes: number; emailed_today: number };
  checks: Array<{ key: string; label: string; kind: string; status: 'ok' | 'failing' | 'unknown' | 'waiting'; checked_at: string | null; ok_at: string | null; detail: string | null; failures: number; day: { checks: number; failed: number } }>;
  open: Array<{ id: string; label: string; opened_at: string; detail: string | null; emailed: boolean; real?: boolean; held?: string | null; advice: string }>;
  recent: Array<{ label: string; opened_at: string; resolved_at: string; detail: string | null }>;
  // text alerts (0096): texts a day from the CarmaCars number
  sms?: { days: Array<{ day: string; sent: number; alerts: number; failed: number; skipped: number; codes: number }>; waiting_quiet: number; queued_due: number; opted_out: number; quiet_from: number; quiet_until: number };
}

// The home page (the owner's request of October 16, 2026; redesigned October 25, 2026): the board of today's counts,
// then one list of what needs you, most urgent first. Each piece of work is a prompt that says what to do and why, with
// a pop-up that does it in place (0078); then the counts with one button each; beside it today's pickups, returns and
// chauffeur bookings by time. Everything else is one tap away in the menu or Ctrl+K (the money, fleet and queue figures
// are under Today > Overview).
export default async function AdminToDo({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, gate, read }, sp] = await Promise.all([page('/admin'), searchParams]);
  if (/^[0-9a-f-]{36}$/.test(sp.todo ?? '')) return <OneToDo userId={user.id} task={sp.todo!} />;
  // the frame's counts first (two small reads, shared with the layout): they are not queued behind the five heavy reads below
  await adminCounts(user.id);
  const [drafts, d, h, dash, approvals] = await Promise.all([
    // r48 ops: the rentals started and not finished, on Today as on Bookings
    door<DraftRow[]>(user.id, 'ops_read', 'drafts', { kind: 'rental' }).catch(() => [] as DraftRow[]),
    door<Todo>(user.id, 'ops_read', 'admin_todo'),
    door<Health>(user.id, 'admin_read', 'site_health').catch(() => null),
    // the counts on the board (the same read as Overview); the page works without them
    read<Dash>('dashboard').catch(() => null),
    // r43: staff waiting for onboarding approval: Approve or Reject right on Today
    door<ApprovalRow[]>(user.id, 'ops_read', 'staff_onboarding_approvals', {}).catch(() => [] as ApprovalRow[])]);
  // the guided prompts (0078): each piece of work on its own line with its pop-up; the counts below are what has no
  // prompt of its own. 0320: only the Admin's own lines; each staff team's work is one quiet line in Your teams, and the
  // headline counts lines, never records (need.ts, app.todo_need)
  const prompts = d.prompts ?? [];
  const open = ownLines(d.items);
  const clear = ownClear(d.items);
  const time = (iso: string) => t(iso).split(', ').pop();
  const need = needCount(d);
  const siteProblems = h ? h.checks.filter((c) => c.status === 'failing').length : 0;
  const tiles = boardTiles(dash, d, siteProblems);
  // the cars the app's rows show (features/phone/Work.tsx)
  const [byCar, byBooking] = await Promise.all([carPics(prompts), bookingPics([...prompts.map((p) => p.booking_number), ...d.pickups.map((r) => r.booking_number), ...d.returns.map((r) => r.booking_number)])]);
  const bookingAt = (n: string) => `/admin/bookings/${encodeURIComponent(n)}`;
  const handRow = (r: { booking_number: string; at: string; vehicle: string; renter: string }, pill: { label: string; tone: 'ok' | 'red' | 'grey' }): WorkRow =>
    ({ id: r.booking_number, href: bookingAt(r.booking_number), title: r.vehicle, sub: `${r.renter} · ${r.booking_number}`, right: time(r.at), pic: byBooking[r.booking_number] ?? null, pills: [pill] });
  return (
    <>
      <UsageBanner userId={user.id} />
      {d.crawler_guard && <p className="small muted ug-note" data-testid="crawler-guard-note">AI training crawlers are limited to core pages until {new Date(`${d.crawler_guard.until}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: 'UTC' })}: projected Worker CPU cost is US${Number(d.crawler_guard.projected_usd ?? 0).toFixed(2)}, past the US${Number(d.crawler_guard.line_usd).toFixed(2)} limit.</p>}
      <PhoneOrder>
      <PhoneSlot at={1}>
      <PhoneTop testId="today-board" day={longDay()} lead={need ? `${need} thing${need > 1 ? 's' : ''} need${need > 1 ? '' : 's'} you` : 'Nothing needs you right now'}
        figures={phoneFigures(tiles)} menu={[{ label: 'Add a rental', href: '/admin/bookings/new', icon: 'plus', testId: 'today-add-rental' }, { label: 'Cars out now', href: '/admin/bookings', icon: 'car', testId: 'today-cars-now' }, { label: 'Overview', href: '/admin/overview', icon: 'chart' }]}>
      <TodayBoard name={greetName(gate)} tiles={tiles}
        lead={needSentence(need)}
        actions={<><Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/bookings" data-testid="today-cars-now">Cars out now</Link><Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/overview">Overview</Link><Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/bookings/new">Add a rental</Link></>} />
      </PhoneTop>
      </PhoneSlot>
      <PhoneSlot at={2}>
      {approvals.length > 0 && <Card title="Waiting for your approval" id="today-onboarding" testId="today-onboarding-approvals" tone="next"><OnboardingApprovals admin refresh={['/admin']} rows={approvals} /></Card>}
      </PhoneSlot>
      <div className="adm-home">
        <div className="adm-home__main">
          <PhoneSlot at={3}>
          <section className="pt-card adm-card adm-needs" aria-labelledby="todo-h" data-testid="todo-list">
            <div className="pt-card__head"><h2 className="d4" id="todo-h">Needs you</h2>{need > 0 && <span className="adm-needs__count" aria-hidden="true">{need}</span>}</div>
            <Prompts prompts={prompts} pics={{ ...byCar, ...byBooking }} />
            {open.length ? (
              <ol className="todo">{open.map((i) => (
                <li key={i.key} className="todo__item" data-testid={`todo-${i.key}`}>
                  <span className="todo__count num" data-count>{i.count}</span>
                  <span className="todo__label">{i.label}</span>
                  <Link prefetch={false} className="btn btn--primary btn--sm" href={i.href}>{i.button}</Link>
                </li>))}
              </ol>
            ) : prompts.length ? null : (
              <div className="adm-allclear" data-testid="todo-empty">
                <span className="adm-allclear__mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg></span>
                <p><b>All clear.</b> New requests, applications and anything that needs you will show up here.</p>
              </div>)}
            {clear.length > 0 && <details className="todo__clear"><summary className="small muted">{clear.length} more with nothing waiting</summary>
              <ul className="small muted">{clear.map((i) => <li key={i.key}><Link prefetch={false} className="link" href={i.href}>{i.label}</Link>: none</li>)}</ul></details>}
          </section>
          </PhoneSlot>
          <PhoneSlot at={8}><UnfinishedRentals rows={drafts} base="/admin" /></PhoneSlot>
          <PhoneSlot at={9} side>{d.teams && d.teams.length > 0 && <Teams teams={d.teams} />}</PhoneSlot>
          <PhoneSlot at={4}><HandoversToday userId={user.id} base="/admin" /></PhoneSlot>
          <PhoneSlot at={7}><BookedBoard userId={user.id} base="/admin" /></PhoneSlot>
          {/* REQ-817: usage, data checks and site health are one folded section (open when a site check fails), so
              the page is the work first and the checks one tap away */}
          <PhoneSlot at={12}><More summary={siteProblems ? `Usage, data checks and site health: ${siteProblems} site problem${siteProblems > 1 ? 's' : ''}` : 'Usage, data checks and site health'} open={siteProblems > 0} testId="today-health">
            <div className="stack">
              <UsageCards userId={user.id} />
              <DataHealthCard userId={user.id} />
              {h && <SiteHealth h={h} />}
            </div>
          </More></PhoneSlot>
        </div>
        <div className="adm-home__side">
          {/* 2590: the weekly townhall from the day before, and the day's interview calls */}
          <PhoneSlot at={10} side><TownhallCard userId={user.id} admin />
          <InterviewsToday userId={user.id} /></PhoneSlot>
          <PhoneSlot at={5} side><PhoneWork fold title="Pickups today" icon="key" count={d.pickups.length} testId="todo-pickups" urgent={d.pickups.some((r) => !r.ready)} hint={d.pickups.length ? (d.pickups.some((r) => !r.ready) ? `${d.pickups.filter((r) => !r.ready).length} not ready` : 'All ready') : 'No pickups today'}
            action={{ label: 'Calendar', href: '/admin/calendar' }} rows={d.pickups.map((r) => handRow(r, r.ready ? { label: 'Ready', tone: 'ok' } : { label: 'Not ready', tone: 'red' }))}>
          <Card title={`Pickups today (${d.pickups.length})`} testId="todo-pickups" aside={<Link prefetch={false} className="link small" href="/admin/calendar">Calendar</Link>}>
            {d.pickups.length ? <><CarBar rows={d.pickups} /><ul className="adm-sched">{/* order: the day's pickups by time */ <CarItems rows={d.pickups}>{(r) => (
              <li key={r.booking_number}><time className="adm-sched__time">{time(r.at)}</time>
                <span className="adm-sched__body"><span><BookingLink n={r.booking_number} /> {r.renter}</span><span className="adm-sub">{r.vehicle}</span></span>
                <span className={r.ready ? 'adm-pill adm-pill--ok' : 'adm-pill adm-pill--red'}>{r.ready ? 'ready' : 'not ready'}</span></li>)}</CarItems>}</ul></>
              : <p className="adm-none">No pickups today.</p>}
          </Card></PhoneWork></PhoneSlot>
          <PhoneSlot at={5} side><PhoneWork fold title="Returns today" icon="swap" count={d.returns.length} testId="todo-returns" urgent={d.late > 0} hint={d.late ? `${d.late} late now` : d.returns.length ? 'None late' : 'No returns today'}
            action={d.late ? { label: 'Late cars', href: '/admin/bookings?status=on_rent' } : null} rows={d.returns.map((r) => handRow(r, r.late ? { label: 'Late', tone: 'red' } : { label: 'Due', tone: 'grey' }))}>
          <Card title={`Returns today (${d.returns.length})`} testId="todo-returns" tone={d.late ? 'warn' : undefined}>
            {d.returns.length ? <><CarBar rows={d.returns} /><ul className="adm-sched">{/* order: the day's returns by time */ <CarItems rows={d.returns}>{(r) => (
              <li key={r.booking_number}><time className="adm-sched__time">{time(r.at)}</time>
                <span className="adm-sched__body"><span><BookingLink n={r.booking_number} /> {r.renter}</span><span className="adm-sub">{r.vehicle}</span></span>
                <span className={r.late ? 'adm-pill adm-pill--red' : 'adm-pill'}>{r.late ? 'late' : 'due'}</span></li>)}</CarItems>}</ul></>
              : <p className="adm-none">No returns today.</p>}
            {d.late > 0 && <p className="small"><Link prefetch={false} className="link" href="/admin/bookings?status=on_rent">{d.late} car{d.late > 1 ? 's' : ''} late now</Link></p>}
          </Card></PhoneWork></PhoneSlot>
          {/* 0093: the chauffeur bookings confirmed for today */}
          <PhoneSlot at={6} side><PhoneWork fold title="Chauffeur today" icon="user" count={d.chauffeur_today?.length ?? 0} testId="todo-chauffeur" hint={d.chauffeur_today?.length ? null : 'No chauffeur bookings today'} action={{ label: 'Chauffeur', href: '/admin/requests?tab=chauffeur' }}
            rows={(d.chauffeur_today ?? []).map((r) => ({ id: r.reference, title: r.vehicle, sub: `${r.name} · ${r.reference}`, right: r.start_time, rightSub: `${r.hours} hours`, icon: 'user' }))}>
          <Card title={`Chauffeur today (${d.chauffeur_today?.length ?? 0})`} testId="todo-chauffeur" aside={<Link prefetch={false} className="link small" href="/admin/requests?tab=chauffeur">Chauffeur</Link>}>
            {d.chauffeur_today?.length ? <><CarBar rows={d.chauffeur_today} /><ul className="adm-sched">{/* order: the day's chauffeur rides by time */ <CarItems rows={d.chauffeur_today}>{(r) => (
              <li key={r.reference}><time className="adm-sched__time">{r.start_time}</time>
                <span className="adm-sched__body"><span>{r.reference} {r.name}</span><span className="adm-sub">{r.vehicle}</span></span><span className="adm-pill">{r.hours} hours</span></li>)}</CarItems>}</ul></>
              : <p className="adm-none">No chauffeur bookings today.</p>}
          </Card></PhoneWork></PhoneSlot>
        </div>
      </div>
      </PhoneOrder>
    </>
  );
}

// REQ-1529: an alert about a To do opens that To do alone, with its buttons. One that is done says so.
async function OneToDo({ userId, task }: { userId: string; task: string }) {
  const mine = ((await door<Todo>(userId, 'ops_read', 'admin_todo')).prompts ?? []).filter((p) => p.task_id === task);
  const [byCar, byBooking] = await Promise.all([carPics(mine), bookingPics(mine.map((p) => p.booking_number))]);
  return (
    <>
      <PageHead title={mine.length ? 'One To do' : 'This is not on your list now'} kicker="From an alert">
        <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin">All To do</Link>
        {!mine.length && <Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/tasks?task=${task}`} data-testid="todo-one-record">See what happened to it</Link>}
      </PageHead>
      {mine.length > 0 && <section className="pt-card adm-card adm-needs" data-testid="todo-one"><Prompts prompts={mine} pics={{ ...byCar, ...byBooking }} /></section>}
    </>);
}

// Site health (migrations 0062, 0063): the site check's last result for each page and service, open problems with what
// to do, and the last week's resolved ones. The check runs from the database every few minutes. Only a real outage
// emails (the rules line); short problems such as an Error 1102 show here and in the morning digest.
const hourWords = (h: number) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);
function SiteHealth({ h }: { h: Health }) {
  const failing = h.checks.filter((c) => c.status === 'failing').length;
  const words = (s: string) => (s === 'ok' ? 'Working' : s === 'failing' ? 'Problem' : s === 'waiting' ? 'Waiting for the website deploy' : 'Not checked yet');
  const r = h.rules;
  return (
    <Card id="site-health" title={failing ? `Site health: ${failing} problem${failing > 1 ? 's' : ''}` : 'Site health'} testId="site-health" tone={failing ? 'warn' : undefined}
      aside={<span className="small muted sh-aside">{h.enabled ? `Checked every ${h.interval} minutes. Alerts go to ${h.alert_email}` : 'The site check is off (Program settings)'}
        {' '}<Link prefetch={false} className="link" href="/admin/self-healing" data-testid="site-health-self-healing">Self-healing</Link></span>}>
      {/* portal cleanup (October 23, 2026): every check in one line while nothing is wrong; the details one tap away */}
      {!failing && !h.open.length && <p className="small" data-testid="site-health-summary">{h.checks.every((c) => c.status === 'ok') ? `All ${h.checks.length} checks working.` : h.checks.some((c) => c.status === 'ok') ? `${h.checks.filter((c) => c.status === 'ok').length} of ${h.checks.length} checks working; the others are not checked yet.` : 'Not checked yet.'}</p>}
      {h.open.length > 0 && (
        <ul className="adm-list" data-testid="site-alerts">{newestFirst(h.open, 'opened_at').map((a) => (
          <li key={a.id}><span><b>{a.label}</b>: {a.detail} <span className="small muted">since {t(a.opened_at)}{a.emailed ? ', emailed' : a.held ? `, not emailed: ${a.held}` : a.real ? '' : ', short problem: not emailed'}</span></span>
            <span className="adm-sub">{a.advice}</span></li>))}</ul>
      )}
      <More summary={failing || h.open.length ? 'Every check' : 'Every check, the alert rules and texts'} open={!!failing} testId="site-health-more">
      <ul className="sh-list">{/* order: the checks, a fixed order */ h.checks.map((c) => (
        <li key={c.key} data-testid={`check-${c.key}`} data-status={c.status}>
          <span className={`sh-dot is-${c.status}`} aria-hidden="true" />
          <span>{c.label}</span>
          <span className={c.status === 'failing' ? 'small adm-late' : 'small'} data-testid={`check-${c.key}-words`}>{words(c.status)}</span>
          <span className="adm-sub">{c.detail ?? ''}{c.checked_at ? ` · ${t(c.checked_at)}` : ''}{c.day.checks ? ` · ${c.day.failed} of ${c.day.checks} checks failed in 24 hours` : ''}</span>
        </li>))}</ul>
      {r && <p className="small muted" data-testid="site-health-rules">Outage emails: page down {r.page_minutes} min, emails {r.email_minutes} min, or backup failing. Max {r.max_emails} a day ({r.emailed_today} today), none {hourWords(r.quiet_from)} to {hourWords(r.quiet_until)}.</p>}
      {h.sms && <SmsVolume s={h.sms} />}
      {h.recent.length > 0 && <details className="todo__clear"><summary className="small muted">{h.recent.length} resolved in the last 7 days</summary>
        <ul className="small muted">{newestFirst(h.recent, 'opened_at').map((r, i) => <li key={i}>{r.label}: {r.detail} ({t(r.opened_at)} to {t(r.resolved_at)})</li>)}</ul></details>}
      </More>
    </Card>
  );
}

// Texts a day (migration 0096): sent (and how many were notifications), failed, not sent (STOP, the US gate, a changed
// choice) and sign-in codes, the last 7 Toronto days; texts waiting for the quiet hours to end.
const dayWords = (iso: string) => new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
function SmsVolume({ s }: { s: NonNullable<Health['sms']> }) {
  const today = s.days[0];
  return (
    <details className="todo__clear" data-testid="sms-volume">
      <summary className="small">Texts today: {today ? `${today.sent} sent${today.failed ? `, ${today.failed} failed` : ''}, ${today.codes} sign-in codes` : 'none'}{s.waiting_quiet ? `; ${s.waiting_quiet} waiting for ${hourWords(s.quiet_until)}` : ''}</summary>
      <div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label="Texts a day">
        <table className="adm-table adm-table--dense"><thead><tr><th scope="col">Day</th><th scope="col" className="num">Sent</th><th scope="col" className="num">Alerts</th><th scope="col" className="num">Failed</th><th scope="col" className="num">Not sent</th><th scope="col" className="num">Sign-in codes</th></tr></thead>
          <tbody>{newestFirst(s.days, 'day').map((d) => <tr key={d.day}><td>{dayWords(d.day)}</td><td className="num">{d.sent}</td><td className="num">{d.alerts}</td><td className="num">{d.failed}</td><td className="num">{d.skipped}</td><td className="num">{d.codes}</td></tr>)}</tbody></table>
      </div>
      <p className="small muted">Not sent: the number replied STOP ({s.opted_out} numbers now), a US number before A2P 10DLC, or the person chose email meanwhile; their email went instead. Quiet hours {hourWords(s.quiet_from)} to {hourWords(s.quiet_until)}.</p>
    </details>
  );
}
