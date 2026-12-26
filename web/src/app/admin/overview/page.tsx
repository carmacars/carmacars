import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { pct } from '@/lib/format';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { More } from '@/features/portal/Chrome';
import { $, ago, BookingLink, Card, PageHead, t, Tabs, Tiles, label } from '@/features/admin/ui';
import { TeamSales, type Team } from '@/features/va/TeamSales';
import { fnWord } from '@/features/admin/words';
import { PhoneTop, PhoneWork, type WorkRow } from '@/features/phone/Work';
import { bookingPics } from '@/server/car-pics';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Overview', path: '/admin/overview', noindex: true, description: 'Money, fleet, approvals and queues at a glance.' });

type Dash = {
  now: string; target_minutes: number;
  pickups: Array<{ booking_number: string; at: string; vehicle: string; plate: string; renter: string; missing: string[] | null; staff: string | null }>;
  returns: Array<{ booking_number: string; at: string; vehicle: string; plate: string; renter: string; status: string }>;
  requests: Array<{ booking_number: string; vehicle: string; renter: string; waiting_minutes: number; awaiting_renter: boolean; pickup_at: string }>;
  offers: Array<{ booking_number: string; vehicle: string; renter: string; status: string; expires_at: string | null }>;
  payments_failed: Array<{ id: string; amount_cents: number; purpose: string; booking_number: string | null; owner: string | null; decline: string | null; at: string }>;
  deposits_due: Array<{ kind: string; booking_number: string; amount_cents: number; due: string }>;
  late: Array<{ booking_number: string; vehicle: string; renter: string; minutes_late: number }>;
  keeping?: Array<{ booking_number: string; vehicle: string; renter: string; pay_by: string }>;
  tasks: Array<{ queue: string; open: number; overdue: number; escalated: number }>;
  escalations: Array<{ id: string; title: string; reason: string; booking_number: string | null }>;
  rented: { on_rent: number; not_recorded: number };
  fleet: { by_status: Record<string, number>; fleet_policy: number; min_fleet: number; days_in_program: number; days_rented: number; utilization_bps: number };
  cash: { in_cents: number; refunds_cents: number; payouts_cents: number; expenses_cents: number; deposits_held_cents: number };
  approvals: Record<string, number>;
  alerts: Array<{ field: string; message: string; blocks?: string | null; href?: string | null }>;
  email_today: number; email_cap: number;
  email?: { outbox: number; auth: number; total: number; cap: number; warn_at: number; held: number; failed_today: number };
};

// The overview (03-admin.md section 1; the To do list is the home page since October 16, 2026): needs you, today, money
// and fleet. Every card has its own zero state.
export default async function AdminOverview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read, user }, sp] = await Promise.all([page('/admin/overview'), searchParams]);
  const [d, team] = await Promise.all([read<Dash>('dashboard'),
    read<Team>('team_sales', { month: /^\d{4}-\d{2}$/.test(sp.sales_month ?? '') ? sp.sales_month : '' }).catch(() => null)]);
  // 0547: money partners owe on invoices sent to them (the tile; the detail is under Referral partners > Invoices)
  // r29 (0583): the one daily email cap and today's use, every provider
  const pi = await door<{ totals: { invoiced_cents: number; received_cents: number; outstanding_cents: number; overdue: number } }>(user.id, 'ops_read', 'partner_invoices', {}).catch(() => null);
  const target = d.target_minutes >= 60 && d.target_minutes % 60 === 0 ? `${d.target_minutes / 60}-hour` : `${d.target_minutes}-minute`;
  // REQ-1035: one view per tab: Today, Money and queues, Team sales
  // the month picker of Team sales is a plain form that sends no tab: a chosen month shows that tab
  const tab = sp.tab === 'money' ? 'money' : team && (sp.tab === 'sales' || sp.sales_month) ? 'sales' : 'today';
  const P = '/admin/overview';
  const over = d.requests.filter((r) => !r.awaiting_renter && r.waiting_minutes > d.target_minutes).length;
  // the app's rows (features/phone/Work.tsx): each booking with its car
  const pics = await bookingPics([...d.requests, ...d.offers, ...d.pickups, ...d.returns, ...d.late, ...(d.keeping ?? []), ...d.payments_failed, ...d.deposits_due].map((r) => r.booking_number));
  const at = (n: string) => `/admin/bookings/${encodeURIComponent(n)}`;
  const row = (r: { booking_number: string; renter: string; vehicle?: string }, more: Partial<WorkRow>): WorkRow => ({ id: r.booking_number, href: at(r.booking_number), title: r.vehicle ?? r.renter, sub: `${r.vehicle ? `${r.renter} · ` : ''}${r.booking_number}`, pic: pics[r.booking_number] ?? null, ...more });
  const hour = (iso: string) => t(iso).split(', ').pop() ?? '';
  const policyLow = d.fleet.fleet_policy < d.fleet.min_fleet;
  const none = (icon: string, title: string) => ({ icon, title });
  return (
    <>
      <PhoneTop testId="overview-top" lead={d.rented.on_rent ? `${d.rented.on_rent} ${d.rented.on_rent === 1 ? 'car' : 'cars'} on rent` : 'No car on rent'} day={t(d.now)}
        menu={[{ href: '/admin/requests', label: 'Work the requests', icon: 'list' }, { href: '/admin/calendar', label: 'Calendar', icon: 'calendar' }, { href: '/admin/reports', label: 'Reports', icon: 'chart' }]}
        figures={[
          { key: 'requests', icon: 'clock', value: d.requests.length, label: 'Requests waiting', hint: over ? `${over} late` : null, urgent: over > 0, href: '/admin/requests' },
          { key: 'offers', icon: 'send', value: d.offers.length, label: 'Offers out', href: '/admin/requests?state=offer_out' },
          { key: 'late', icon: 'swap', value: d.late.length, label: 'Late returns', urgent: d.late.length > 0, href: '/admin/bookings?status=on_rent' },
          { key: 'failed', icon: 'wallet', value: d.payments_failed.length, label: 'Payments failed', urgent: d.payments_failed.length > 0, href: '/admin/money?status=failed' },
          { key: 'rent', icon: 'key', value: d.rented.on_rent, label: 'On rent now', hint: d.rented.not_recorded ? `${d.rented.not_recorded} not recorded` : null, href: '/admin/bookings?status=on_rent' },
          { key: 'use', icon: 'chart', value: pct(d.fleet.utilization_bps), label: 'In use this month', href: '/admin/reports' },
          { key: 'policy', icon: 'shield', value: `${d.fleet.fleet_policy} / ${d.fleet.min_fleet}`, label: 'Fleet policy', urgent: policyLow, href: '/admin/vehicles' }]}>
      <PageHead title="Overview" kicker={t(d.now)}><Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/requests">Work the requests</Link><Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/calendar">Calendar</Link></PageHead>
      {pi && pi.totals.invoiced_cents > 0 && <Card title="Partner invoices" testId="dash-partner-invoices" tone={pi.totals.overdue ? 'warn' : undefined}>
        <p>Outstanding <b>{$(pi.totals.outstanding_cents)}</b> of {$(pi.totals.invoiced_cents)} invoiced; received {$(pi.totals.received_cents)}{pi.totals.overdue ? `; ${pi.totals.overdue} overdue` : ''}. <Link prefetch={false} className="link" href="/admin/referral-partners?tab=invoices">Partner invoices</Link></p></Card>}
      {d.alerts.length > 0 && (
        <Card title="Alerts" tone="warn" testId="dash-alerts">
          <ul className="adm-list">{d.alerts.map((a, i) => <li key={i}><span>{a.message}{a.blocks ? <span className="muted"> (blocks {label(a.blocks)})</span> : null}</span>{a.field === 'email' ? <Link prefetch={false} className="link small" href="/admin/logs?tab=emails">Open Email</Link> : a.field !== 'job' && <Link prefetch={false} className="link small" href={a.href ?? '/admin/settings/site'}>Fix in settings</Link>}</li>)}</ul>
        </Card>
      )}
      <Tiles items={[
        { k: 'Requests waiting', v: d.requests.length, sub: over ? `${over} past the ${target} first reply target` : `first reply target ${d.target_minutes} min`, href: '/admin/requests', warn: over > 0 },
        { k: 'Offers out', v: d.offers.length, href: '/admin/requests?state=offer_out' },
        { k: 'Late returns', v: d.late.length, warn: d.late.length > 0, href: '/admin/bookings?status=on_rent' },
        { k: 'Payments failed', v: d.payments_failed.length, warn: d.payments_failed.length > 0, href: '/admin/money?status=failed' }
      ]} />
      <More summary="Fleet figures" open={d.fleet.fleet_policy < d.fleet.min_fleet}>
        <Tiles items={[
          { k: 'On rent now', v: d.rented.on_rent, sub: d.rented.not_recorded ? `${d.rented.not_recorded} more past pickup, no check-in recorded` : undefined, href: '/admin/bookings?status=on_rent' },
          { k: 'Utilization this month', v: pct(d.fleet.utilization_bps), sub: `${Number(d.fleet.days_rented).toFixed(0)} of ${Number(d.fleet.days_in_program).toFixed(0)} car days`, href: '/admin/reports' },
          { k: 'Fleet policy', v: `${d.fleet.fleet_policy} / ${d.fleet.min_fleet}`, warn: d.fleet.fleet_policy < d.fleet.min_fleet, href: '/admin/vehicles' }
        ]} />
      </More>
      </PhoneTop>
      <PhoneWork fold title="Alerts" icon="alert" urgent count={d.alerts.length} hint="To fix in settings" testId="dash-alerts" empty={null} grouped rows={d.alerts.map((a, i): WorkRow => ({ id: `a${i}`, icon: 'alert', urgent: true, title: a.message, sub: a.blocks ? `Blocks ${label(a.blocks)}` : null, href: a.field === 'email' ? '/admin/logs?tab=emails' : a.field === 'job' ? null : a.href ?? '/admin/settings/site' }))} />
      <PhoneWork grouped testId="dash-partner-invoices" rows={[...(pi && pi.totals.invoiced_cents > 0 ? [{ id: 'partners', icon: 'file', title: 'Partner invoices', sub: pi.totals.overdue ? `${pi.totals.overdue} overdue` : `${$(pi.totals.received_cents)} received`, right: $(pi.totals.outstanding_cents), rightSub: 'to collect', urgent: !!pi.totals.overdue, href: '/admin/referral-partners?tab=invoices' }] : [])]} />
      <Tabs label="Overview" current={`${P}?tab=${tab}`} items={[[`${P}?tab=today`, 'Today'], [`${P}?tab=money`, 'Money and queues'], ...(team ? [[`${P}?tab=sales`, 'Team sales'] as [string, string]] : [])]} />
      {tab === 'today' && <div className="adm-cols adm-cols--2">
        <div className="stack">
          <PhoneWork title="Requests waiting" testId="dash-requests" count={d.requests.length} action={{ label: 'All requests', href: '/admin/requests' }} empty={none('tick', 'Nothing waiting')}
            rows={d.requests.slice(0, 8).map((r) => row(r, { note: `Pickup ${t(r.pickup_at)}`, right: r.awaiting_renter ? null : ago(r.waiting_minutes), urgent: !r.awaiting_renter && r.waiting_minutes > d.target_minutes, pills: r.awaiting_renter ? [{ label: 'Waiting on renter' }] : [] }))}>
          <Card title="Requests waiting" testId="dash-requests" aside={<span className="small muted">first reply target {d.target_minutes} min</span>}>
            {d.requests.length ? <><CarBar rows={d.requests} /><ul className="adm-list">{/* order: the longest waiting first (REQ-109) */ <CarItems rows={d.requests} max={8}>{(r) => (
              <li key={r.booking_number}><span><BookingLink n={r.booking_number} /> {r.renter}</span>
                <span className={!r.awaiting_renter && r.waiting_minutes > d.target_minutes ? 'adm-late' : 'small'}>{r.awaiting_renter ? 'waiting on renter' : ago(r.waiting_minutes)}</span>
                <span className="adm-sub">{r.vehicle} · pickup {t(r.pickup_at)}</span></li>)}</CarItems>}</ul></> : <p className="small muted">Nothing waiting.</p>}
          </Card></PhoneWork>
          <PhoneWork title="Offers out" count={d.offers.length} empty={null}
            rows={d.offers.map((r) => row(r, { pills: [r.status === 'pending_payment' ? { label: 'Signing and payment', tone: 'warn' } : { label: r.expires_at ? `Until ${t(r.expires_at)}` : 'Offer out' }] }))}>
          <Card title="Offers awaiting renters">
            {d.offers.length ? <ul className="adm-list">{/* order: the offer that runs out first */ d.offers.map((r) => <li key={r.booking_number}><span><BookingLink n={r.booking_number} /> {r.renter}</span><span className="small">{r.status === 'pending_payment' ? 'signing and payment' : r.expires_at ? `until ${t(r.expires_at)}` : ''}</span></li>)}</ul> : <p className="small muted">No offers out.</p>}
          </Card></PhoneWork>
        </div>
        <div className="stack">
          <PhoneWork title="Pickups today" testId="dash-pickups" count={d.pickups.length} action={{ label: 'Calendar', href: '/admin/calendar' }} empty={none('key', 'No pickups today')}
            rows={d.pickups.map((r) => row(r, { right: hour(r.at), pills: [r.missing?.length ? { label: `Missing: ${r.missing.map(label).join(', ')}`, tone: 'red' } : { label: 'Ready', tone: 'ok' }, { label: r.staff ?? 'No driver' }] }))}>
          <Card title="Pickups today" testId="dash-pickups">
            {d.pickups.length ? <><CarBar rows={d.pickups} /><ul className="adm-list">{/* order: the day's pickups by time */ <CarItems rows={d.pickups}>{(r) => (
              <li key={r.booking_number}><span>{t(r.at).split(', ').pop()} <BookingLink n={r.booking_number} /> {r.renter}</span><span className="small">{r.staff ?? 'no driver'}</span>
                <span className="adm-sub">{r.vehicle} {r.plate} · {r.missing?.length ? `missing: ${r.missing.map(label).join(', ')}` : 'ready'}</span></li>)}</CarItems>}</ul></> : <p className="small muted">No pickups today.</p>}
          </Card></PhoneWork>
          <PhoneWork title="Returns today" count={d.returns.length} empty={none('swap', 'No returns today')} rows={d.returns.map((r) => row(r, { right: hour(r.at) }))}>
          <Card title="Returns today">
            {d.returns.length ? <><CarBar rows={d.returns} /><ul className="adm-list">{/* order: the day's returns by time */ <CarItems rows={d.returns}>{(r) => <li key={r.booking_number}><span>{t(r.at).split(', ').pop()} <BookingLink n={r.booking_number} /> {r.renter}</span><span className="small">{r.vehicle}</span></li>}</CarItems>}</ul></> : <p className="small muted">No returns today.</p>}
          </Card></PhoneWork>
          <PhoneWork title="Late now" count={d.late.length} empty={null} rows={d.late.map((r) => row(r, { right: ago(r.minutes_late), rightSub: 'late', urgent: true }))}>
          <Card title="Late now" tone={d.late.length ? 'warn' : undefined}>
            {d.late.length ? <ul className="adm-list">{/* order: the latest car first */ d.late.map((r) => <li key={r.booking_number}><span><BookingLink n={r.booking_number} /> {r.renter}</span><span className="adm-late">{ago(r.minutes_late)} late</span></li>)}</ul> : <p className="small muted">No car is late.</p>}
          </Card></PhoneWork>
          {d.keeping?.length ? <PhoneWork title="Extending, waiting for payment" count={d.keeping.length} empty={null} rows={d.keeping.map((r) => row(r, { right: t(r.pay_by), rightSub: 'pay by' }))}>
          <Card title="Extending, waiting for payment" testId="dash-keeping">
            <ul className="adm-list">{/* order: the earliest return first */ d.keeping.map((r) => <li key={r.booking_number}><span><BookingLink n={r.booking_number} /> {r.renter}</span><span className="small">pay by {t(r.pay_by)}</span></li>)}</ul>
          </Card></PhoneWork> : null}
        </div>
      </div>}
      {tab === 'money' && <div className="adm-cols adm-cols--2">
        <div className="stack">
          <PhoneWork grouped title="Money this month" rows={[{ id: 'in', icon: 'money', title: 'Cash in', right: $(d.cash.in_cents) }, { id: 'refunds', icon: 'swap', title: 'Refunds out', right: $(d.cash.refunds_cents) },
            { id: 'payouts', icon: 'send', title: 'Payouts out', right: $(d.cash.payouts_cents) }, { id: 'expenses', icon: 'file', title: 'Expenses entered', right: $(d.cash.expenses_cents) }, { id: 'deposits', icon: 'lock', title: 'Deposits held', right: $(d.cash.deposits_held_cents) }]}>
          <Card title="Money this month">
            <ul className="adm-list">
              <li><span>Cash in</span><b>{$(d.cash.in_cents)}</b></li>
              <li><span>Refunds out</span><span>{$(d.cash.refunds_cents)}</span></li>
              <li><span>Payouts out</span><span>{$(d.cash.payouts_cents)}</span></li>
              <li><span>Expenses entered</span><span>{$(d.cash.expenses_cents)}</span></li>
              <li><span>Deposits held</span><span>{$(d.cash.deposits_held_cents)}</span></li>
            </ul>
          </Card></PhoneWork>
          <PhoneWork title="Payments failed" count={d.payments_failed.length} empty={none('wallet', 'No failed payments')}
            rows={newestFirst(d.payments_failed, 'at').slice(0, 6).map((p) => ({ id: p.id, href: p.booking_number ? at(p.booking_number) : null, title: p.booking_number ?? p.owner ?? '', sub: `${label(p.purpose)} · ${t(p.at)}`, right: $(p.amount_cents), pic: p.booking_number ? pics[p.booking_number] ?? null : undefined, icon: 'wallet', pills: [{ label: p.decline ?? 'declined', tone: 'red' as const }] }))}>
          <Card title="Payments failed">
            {d.payments_failed.length ? <ul className="adm-list">{newestFirst(d.payments_failed, 'at').slice(0, 6).map((p) => <li key={p.id}><span>{p.booking_number ? <BookingLink n={p.booking_number} /> : p.owner} {label(p.purpose)}</span><span>{$(p.amount_cents)}</span><span className="adm-sub">{p.decline ?? 'declined'} · {t(p.at)}</span></li>)}</ul> : <p className="small muted">No failed payments.</p>}
          </Card></PhoneWork>
          <PhoneWork title="Deposits due" count={d.deposits_due.length} empty={none('lock', 'No deposit is due')}
            rows={d.deposits_due.map((x, i) => ({ id: `${x.booking_number}-${i}`, href: at(x.booking_number), title: x.booking_number, sub: x.kind === 'take' ? 'Take before pickup' : 'Release due', right: $(x.amount_cents), pic: pics[x.booking_number] ?? null }))}>
          <Card title="Deposits due">
            {d.deposits_due.length ? <ul className="adm-list">{d.deposits_due.map((x, i) => <li key={i}><span><BookingLink n={x.booking_number} /> {x.kind === 'take' ? 'take before pickup' : 'release due'}</span><span>{$(x.amount_cents)}</span></li>)}</ul> : <p className="small muted">Nothing due.</p>}
          </Card></PhoneWork>
        </div>
        <div className="stack">
          <PhoneWork grouped title="Waiting for approval" rows={([['Refunds', 'swap', 'refunds', '/admin/money?tab=refunds'], ['Payouts', 'send', 'payouts', '/admin/payouts'], ['Owner statements', 'file', 'statements', '/admin/statements'], ['Listings', 'image', 'listings', '/admin/listings'], ['Tolls to match', 'map', 'tolls', '/admin/tolls']] as const)
            .map(([title, icon, k, href]) => ({ id: k, icon, title, href, right: String(d.approvals[k] ?? 0) }))}>
          <Card title="Waiting for approval">
            <ul className="adm-list">
              <li><Link prefetch={false} className="link" href="/admin/money?tab=refunds">Refunds</Link><span>{d.approvals.refunds}</span></li>
              <li><Link prefetch={false} className="link" href="/admin/payouts">Payouts</Link><span>{d.approvals.payouts}</span></li>
              <li><Link prefetch={false} className="link" href="/admin/statements">Owner statements</Link><span>{d.approvals.statements}</span></li>
              <li><Link prefetch={false} className="link" href="/admin/listings">Listings</Link><span>{d.approvals.listings}</span></li>
              <li><Link prefetch={false} className="link" href="/admin/tolls">Tolls to match</Link><span>{d.approvals.tolls}</span></li>
            </ul>
          </Card></PhoneWork>
          <PhoneWork title="Escalations" count={d.escalations.length} empty={none('tick', 'Nothing escalated')} rows={d.escalations.map((e) => ({ id: e.id, icon: 'alert', urgent: true, title: e.title, sub: e.booking_number, note: e.reason, href: e.booking_number ? at(e.booking_number) : '/admin/tasks' }))}>
          <Card title="Escalations">
            {d.escalations.length ? <ul className="adm-list">{d.escalations.map((e) => <li key={e.id}><span>{e.title}</span>{e.booking_number ? <BookingLink n={e.booking_number} /> : <Link prefetch={false} className="link small" href="/admin/tasks">Tasks</Link>}<span className="adm-sub">{e.reason}</span></li>)}</ul> : <p className="small muted">Nothing escalated.</p>}
          </Card></PhoneWork>
          <PhoneWork grouped title="Tasks by queue" empty={none('tick', 'No open tasks')} action={{ label: 'All tasks', href: '/admin/tasks' }}
            rows={d.tasks.map((q) => ({ id: q.queue, icon: 'check', title: fnWord(q.queue), sub: [q.overdue ? `${q.overdue} overdue` : '', q.escalated ? `${q.escalated} escalated` : ''].filter(Boolean).join(', ') || null, right: String(q.open), urgent: q.overdue > 0, href: `/admin/tasks?queue=${q.queue}` }))}>
          <Card title="Tasks by queue">
            {d.tasks.length ? <ul className="adm-list">{d.tasks.map((q) => <li key={q.queue}><Link prefetch={false} className="link" href={`/admin/tasks?queue=${q.queue}`}>{label(q.queue)}</Link><span className="small">{q.open} open{q.overdue ? `, ${q.overdue} overdue` : ''}{q.escalated ? `, ${q.escalated} escalated` : ''}</span></li>)}</ul> : <p className="small muted">No open tasks.</p>}
          </Card></PhoneWork>
        </div>
      </div>}
      {tab === 'sales' && team && <TeamSales team={team} />}
    </>
  );
}
