import { requestNow } from '@/features/va/lanes';
import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { ShiftFeedCard } from '@/features/shift-feed/ShiftFeedCard';
import { FieldButton } from '@/features/field/FieldButton';
import { money } from '@/lib/format';
import { hoursText } from '@/features/field-pay/model';
import { cardTitle, clockText, isLate, jobsText, shiftText, type ShiftJobs } from '@/features/field-portal/model';
import { SpendReceipt } from '@/features/field-portal/SpendReceipt';
import Link from '@/components/Link';
import { PhoneFold } from '@/features/phone/Phone';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { Tabs } from '@/features/admin/ui';
import { ShiftWeek, type CalItem } from '@/features/field-portal/ShiftWeek';
import { StandingShifts } from '@/features/field-portal/StandingShifts';
import { AvailabilityGrid } from '@/features/field-portal/AvailabilityGrid';
import { availabilityWords, minimumWords, type Availability, type Rules, type Standing } from '@/features/field-portal/shift-picker';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'My shifts', path: '/staff/field/shifts', noindex: true, description: 'Claim shifts, give one up, swap, and what you did on each.' });

type Slot = { id: string; starts_at: string; ends_at: string; note: string | null; jobs?: ShiftJobs; people?: number; /** 1770 */ standing?: boolean; fits?: boolean };
type Planned = { cards: Array<{ type: string; leg: string | null; kind: string | null; at: string | null; vehicle: string; booking: string | null }> };
interface Shifts {
  locked: boolean; mine: Slot[]; open: Array<Slot & { capacity: number; taken: number; mine: boolean }>;
  planned: Record<string, Planned>; offers: Array<{ id: string; slot_id: string; starts_at: string; ends_at: string; from: string; jobs?: ShiftJobs; fits?: boolean }>;
  /** r35 SP (1770) */ standing?: Standing[]; availability?: Availability; rules?: Rules;
  swaps: Array<{ id: string; incoming: boolean; theirs: { starts_at: string; ends_at: string }; mine: { starts_at: string; ends_at: string }; who: string }>;
  others: Array<{ id: string; starts_at: string; ends_at: string; who: string }>; late_cancels: number;
  /** 5136: a salesperson's shift claims waiting for an Admin, and the ones decided this week */
  claims?: Array<{ id: string; slot_id: string; starts_at: string; ends_at: string; status: 'pending' | 'approved' | 'denied' | 'lapsed'; note: string | null }>;
  past: Array<{ day: string; minutes: number; jobs: Array<{ kind: string; vehicle: string; booking: string | null }>; photos: number; spent_cents: number;
    spends: Array<{ id: string; description: string; amount_cents: number; status: string; receipt: boolean }> }>;
}
type Spend = { id: string; kind: string; spent_on: string; description: string; amount_cents: number; status: string; receipt: boolean; vehicle: string | null; note: string | null };
const SPEND_STATUS: Record<string, string> = { submitted: 'Waiting for Finance', approved: 'Approved', refused: 'Declined', reimbursed: 'Paid back' };
/** r50 (3720): what CarmaCars owes you back for money you spent with your own money */
type Owed = { owed_cents: number; pending_cents: number; rows: Array<{ id: string; description: string; amount_cents: number; status: string; decline_reason: string | null; paid_at: string | null }> };
const OWED_STATUS: Record<string, string> = { pending: 'Waiting for Finance', owed: 'Approved: paid back with your pay', declined: 'Declined', paid: 'Paid back' };
const pastDay = (d: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`));

// My shifts (r35 part X; 0880, 0931): the shifts you hold with the work planned so far, the shifts free to claim (given up by
// someone, first to claim takes it, and the open ones), swaps asked of you, and the past shifts with what you did on each.
export default async function MyShifts({ searchParams }: { searchParams: Promise<{ view?: string; week?: string; tab?: string }> }) {
  const q = await searchParams;
  const list = q.view === 'list';
  const tab = q.tab === 'money' || q.tab === 'past' ? q.tab : 'shifts';
  const week = Math.min(2, Math.max(0, Number(q.week) || 0));
  const { user } = await requireStaff('field', '/staff/field/shifts');
  const [s, spends, owed] = await Promise.all([door<Shifts>(user.id, 'field_read', 'my_shifts'), door<Spend[]>(user.id, 'field_read', 'my_spends').catch(() => [] as Spend[]),
    door<Owed>(user.id, 'field_read', 'my_reimbursements').catch(() => null)]);
  const now = requestNow();
  // a slot with a given-up shift on it shows once, as the offer
  const openSlots = s.open.filter((o) => !o.mine && o.taken < o.capacity && !s.offers.some((x) => x.slot_id === o.id));
  const noReceipt = spends.filter((x) => !x.receipt && x.status !== 'refused');
  // r35 SP (1770): the week view's items, the minimum
  const cal: CalItem[] = [
    ...s.mine.map((x) => ({ kind: 'mine' as const, id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, standing: x.standing, jobs: x.jobs, note: x.note })),
    ...s.offers.map((o) => ({ kind: 'offer' as const, id: o.id, starts_at: o.starts_at, ends_at: o.ends_at, from: o.from, jobs: o.jobs, fits: o.fits })),
    ...(s.locked ? [] : openSlots.map((o) => ({ kind: 'open' as const, id: o.id, starts_at: o.starts_at, ends_at: o.ends_at, free: o.capacity - o.taken, capacity: o.capacity, jobs: o.jobs, fits: o.fits }))),
    ...s.swaps.filter((x) => x.incoming).map((x) => ({ kind: 'swap' as const, id: x.id, swapId: x.id, starts_at: x.theirs.starts_at, ends_at: x.theirs.ends_at, from: x.who, theirs: shiftText(x.mine.starts_at, x.mine.ends_at) }))];
  const min = minimumWords(s.rules);
  // REQ-483: while the office plans the shifts by hand nothing is open to claim, so nothing here asks for a claim
  const claims = openSlots.length + s.offers.length > 0;
  return (
    <>
      <PhoneTop lead={`${s.mine.length || 'No'} ${s.mine.length === 1 ? 'shift' : 'shifts'} coming up`} day={min.off ? undefined : min.text}><header className="fp-hello"><h1>My shifts</h1><p>{s.mine.length} coming up</p></header></PhoneTop>
      {s.locked && <p className="alert alert--warn" role="status"><span>Pass the academy (Training) to claim shifts.</span></p>}
      <Tabs label="My shifts" current={`/staff/field/shifts?tab=${tab}`} items={[['/staff/field/shifts?tab=shifts', 'Shifts'], ['/staff/field/shifts?tab=money', 'Money'], ['/staff/field/shifts?tab=past', 'Past']]} />
      {tab === 'shifts' && <>
      {s.claims && s.claims.length > 0 && <section className="fd-card" aria-label="Your shift claims" data-testid="shift-claims">
        <h2>Shift claims</h2>
        <ul className="fd-claims">{/* order: shifts by start time */ s.claims.map((c) => <li key={c.id} data-testid={`shift-claim-${c.status}`}>
          <b>{shiftText(c.starts_at, c.ends_at)}</b>{' '}
          <span className="small">{c.status === 'pending' ? 'Waiting for an Admin to approve' : c.status === 'approved' ? 'Approved: the shift is yours' : c.status === 'denied' ? `Denied${c.note ? `: ${c.note}` : ''}` : 'Not decided before it started'}</span>
        </li>)}</ul>
      </section>}
      {!min.off && claims && <PhoneWork grouped rows={min.met ? [] : [{ id: 'min', icon: 'alert', urgent: true, title: 'Claim your minimum', sub: 'Claim shifts below or set a standing weekly shift. Until then you get a reminder each day.' }]}><div className={`sp-min${min.met ? ' is-met' : ''}`} data-testid="shift-minimum"><p className="sp-min__n">{min.text}</p>
        <p className="small">{min.met ? 'You hold the minimum. Claim more any time.' : 'Claim shifts below or set a standing weekly shift. Until then you get a reminder each day.'}</p></div></PhoneWork>}
      <nav className="sp-tabs" aria-label="View"><Link prefetch={false} href="/staff/field/shifts" aria-current={list ? undefined : 'page'} data-testid="view-week">Week</Link>
        <Link prefetch={false} href="/staff/field/shifts?view=list" aria-current={list ? 'page' : undefined} data-testid="view-list">List</Link></nav>
      {!list && <ShiftWeek items={cal} now={now} week={week} />}
      {list && <>
      {/* order: shifts by start time */ s.swaps.filter((x) => x.incoming).map((x) => <section key={x.id} className="fp-shiftcard is-offer fp-stack" data-testid="swap-incoming">
        <p className="fp-shift__label">{x.who} asks to swap</p>
        <p className="fp-shiftcard__when">You take {shiftText(x.theirs.starts_at, x.theirs.ends_at)}</p>
        <p className="small">They take yours: {shiftText(x.mine.starts_at, x.mine.ends_at)}</p>
        <FieldButton action="swap_answer" payload={{ id: x.id, accept: true }} label="Accept the swap" primary testId={`swap-accept-${x.id}`} />
        <FieldButton action="swap_answer" payload={{ id: x.id, accept: false }} label="Decline" testId={`swap-decline-${x.id}`} />
      </section>)}
      {(s.offers.length > 0 || openSlots.length > 0) && <>
        <h2 className="fp-group-h">Open to claim{' '}<span className="small">{s.offers.length + openSlots.length}</span></h2>
        <div className="fp-stack">
          {/* order: shifts by start time */ s.offers.map((o) => <section key={o.id} className="fp-shiftcard is-offer" data-testid="offer">
            <p className="fp-shiftcard__when">{shiftText(o.starts_at, o.ends_at)}</p>
            <p className="small">Given up by {o.from}. First to claim takes it.</p>
            {jobsText(o.jobs) && <p className="small" data-testid="shift-jobs"><b>On it:</b> {jobsText(o.jobs)}</p>}
            <FieldButton action="offer_claim" payload={{ id: o.id }} label="Claim this shift" primary testId={`claim-${o.id}`} /></section>)}
          {/* order: shifts by start time */ openSlots.map((o) => <section key={o.id} className="fp-shiftcard" data-testid="open-shift" data-guide="open-shift">
            <p className="fp-shiftcard__when">{shiftText(o.starts_at, o.ends_at)}</p>
            <p className="small">{o.capacity - o.taken} of {o.capacity} place{o.capacity === 1 ? '' : 's'} open{o.note ? `. ${o.note}` : ''}</p>
            {jobsText(o.jobs) && <p className="small" data-testid="shift-jobs"><b>On it:</b> {jobsText(o.jobs)}</p>}
            <FieldButton action="shift_take" payload={{ slot: o.id }} label="Claim this shift" primary testId={`take-${o.id}`} /></section>)}
        </div>
      </>}
      <h2 className="fp-group-h">Coming up</h2>
      {s.mine.length ? <div className="fp-stack" data-testid="field-shifts">{/* order: shifts by start time */ s.mine.map((x) => {
        const plan = s.planned[x.id]?.cards ?? [];
        const late = isLate(x.starts_at, now);
        const asked = s.swaps.find((w) => !w.incoming && w.theirs.starts_at === x.starts_at);
        return <section key={x.id} id={`s-${x.id}`} className="fp-shiftcard" data-testid="my-shift" data-guide="my-shift">
          <p className="fp-shiftcard__when">{shiftText(x.starts_at, x.ends_at)}</p>{x.standing && <p className="small"><b>Standing shift</b></p>}{x.note && <p className="small">{x.note}</p>}
          {jobsText(x.jobs) && <p className="small" data-testid="shift-jobs"><b>The shift&apos;s jobs:</b> {jobsText(x.jobs)}{(x.people ?? 1) > 1 ? ', shared with the others on it' : ''}</p>}
          {plan.length ? <><p className="small"><b>Planned so far</b></p><CarBar rows={plan} /><ul className="fp-plan">{/* order: the shift's jobs by time */ <CarItems rows={plan}>{(c, i) => <li key={i}>{c.at ? `${clockText(c.at)} ` : ''}{c.type === 'prep' ? 'Onboarding prep' : cardTitle({ type: 'job', kind: c.kind ?? undefined })}: {c.vehicle}{c.booking ? `, ${c.booking}` : ''}</li>}</CarItems>}</ul></>
            : <p className="small">Nothing planned for you yet. Jobs are put on shifts as bookings come in.</p>}
          {asked && <p className="small">You asked {asked.who} to swap.</p>}
          {new Date(x.starts_at).getTime() > now && <>
            {s.others.length > 0 && !asked && <FieldButton action="swap_ask" payload={{ mine: x.id }} label="Swap with someone" sheet={{ confirm: 'Ask for the swap', title: 'Swap this shift' }} testId={`swap-${x.id}`}
              fields={[{ name: 'theirs', label: 'Their shift', options: s.others.filter((o) => o.starts_at !== x.starts_at).map((o) => [o.id, `${o.who}: ${shiftText(o.starts_at, o.ends_at)}`] as [string, string]) }]} />}
            <FieldButton action="shift_cancel" payload={{ id: x.id }} label="Give this shift up" sheet={{ confirm: late ? 'Give it up (marked late)' : 'Give it up', title: late ? 'Under 24 hours: this is marked late on your record' : claims ? 'It is offered to everyone available then' : 'The office is told, so they can find someone else' }}
              testId={`drop-${x.id}`} fields={[{ name: 'reason', label: 'Why you cannot work it', required: true }]} />
          </>}
        </section>;
      })}</div> : <p className="small fp-stack">{claims ? 'You have no shifts yet. Jobs are put on shifts: claim one above and its jobs are yours.' : 'You have no shifts yet. The office plans them from the times you can work, below.'}</p>}
      {s.late_cancels > 0 && <p className="small">Late give-ups in the last 90 days: {s.late_cancels}.</p>}
      </>}
      {(claims || (s.standing ?? []).length > 0) && <PhoneFold title="Standing weekly shifts" icon="calendar" hint={s.standing?.length ? null : 'The same shift every week'} count={s.standing?.length || null}><StandingShifts list={s.standing ?? []} locked={s.locked} /></PhoneFold>}
      <details className="fp-shiftcard fp-more" style={{ marginTop: 'var(--s-3)' }} data-testid="shifts-availability" data-guide="shifts-availability"><summary>When you can work: {availabilityWords(s.availability?.slots)}</summary>
        <AvailabilityGrid value={s.availability ?? null} testId="shifts-availability-grid" /></details>
      </>}
      {tab === 'money' && <>
      <h2 className="fp-group-h" id="spending">Money you spent</h2>
      {spends.length ? <><CarBar rows={spends} /><div className="fp-stack">{/* order: the ones without a receipt first, then newest first */ <CarItems rows={[...noReceipt, ...spends.filter((x) => !noReceipt.includes(x))]} max={Math.max(15, noReceipt.length)}>{(x) => <section key={x.id} className="fp-shiftcard is-past" data-testid="spend">
        <p className="fp-card__time fp-card__time--sm">{money(x.amount_cents, { cents: true })}</p>
        <p><b>{x.description}</b></p><p className="small">{pastDay(x.spent_on)}{x.vehicle ? ` · ${x.vehicle}` : ''}. {SPEND_STATUS[x.status] ?? x.status}{x.note ? `: ${x.note}` : ''}.</p>
        {!x.receipt && x.status !== 'refused' && <SpendReceipt id={x.id} />}</section>}</CarItems>}</div></> : <p className="small fp-stack">Nothing yet. Use Add on Today when you spend money for the company.</p>}
      {noReceipt.length > 0 && <p className="small">{noReceipt.length} without a receipt: add the photo above.</p>}
      <h2 className="fp-group-h" id="owed">Owed to you</h2>
      {owed && owed.rows.length ? <div className="fp-stack" data-testid="owed-to-you" data-guide="owed-to-you">
        <section className="fp-shiftcard"><div className="fp-facts"><div><b>{money(owed.owed_cents, { cents: true })}</b><span>approved, to be paid back</span></div><div><b>{money(owed.pending_cents, { cents: true })}</b><span>waiting for Finance</span></div></div></section>
        {owed.rows.slice(0, 15).map((x) => <section key={x.id} className="fp-shiftcard is-past" data-testid="owed-row">
          <p><b>{x.description}</b> {money(x.amount_cents, { cents: true })}</p>
          <p className="small" style={{ overflowWrap: 'anywhere' }}>{OWED_STATUS[x.status] ?? x.status}{x.decline_reason ? `: ${x.decline_reason}` : ''}.</p></section>)}
      </div> : <p className="small fp-stack">Nothing. When you pay with your own money, choose &quot;My own money (pay me back)&quot; and it shows here until it is paid back.</p>}
      </>}
      {tab === 'past' && <>
      <h2 className="fp-group-h">Past shifts</h2>
      {s.past.length ? <div className="fp-stack">{s.past.map((d) => <section key={d.day} className="fp-shiftcard is-past" data-testid="past-shift">
        <p className="fp-shiftcard__when">{pastDay(d.day)}</p>
        <div className="fp-facts"><div><b>{hoursText(d.minutes)}</b><span>hours</span></div><div><b>{d.jobs.length}</b><span>jobs</span></div><div><b>{d.photos}</b><span>photos</span></div><div><b>{money(d.spent_cents)}</b><span>spent</span></div></div>
        {d.jobs.length > 0 && <><CarBar rows={d.jobs} /><ul className="fp-plan">{<CarItems rows={d.jobs}>{(j, i) => <li key={i}>{cardTitle({ type: 'job', kind: j.kind })}: {j.vehicle}{j.booking ? `, ${j.booking}` : ''}</li>}</CarItems>}</ul></>}
      </section>)}</div> : <p className="small">Your past shifts of the last 30 days show here with what you did.</p>}
      <ShiftFeedCard userId={user.id} call="field_read" />
      </>}
    </>
  );
}
