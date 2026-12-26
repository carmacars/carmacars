import { newestFirst } from '@/lib/sort';
import { GuideMeLink } from '@/features/guide-me/GuideMeLink';
import Link from '@/components/Link';
import { MissingHandovers } from '@/features/handover/MissingHandovers';
import { requestNow } from '@/features/va/lanes';
import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { TeamGroupCard } from '@/features/staff-clock/TeamGroupCard';
import { TownhallCard } from '@/features/townhall/TownhallCard';
import { MyCardCard } from '@/features/field-cards/MyCard';
import { MeetingsCard } from '@/features/meetings/MeetingsCard';
import { PayDetailsPrompt } from '@/features/staff/PayDetailsPrompt';
import { MyRewardsCard } from '@/features/staff-rewards/MyRewards';
import { FieldButton } from '@/features/field/FieldButton';
import { Plate } from '@/features/field/Plate';
import { FdIcon } from '@/features/field/icons';
import { LicenceReview } from '@/features/field/LicenceReview';
import { KIND, clock, dayLabel, tel } from '@/features/field/format';
import type { FieldList, LicenceCard } from '@/features/field/types';
import { when } from '@/features/agreement/model';
import { getTokens } from '@/lib/site';
import { signCount } from '@/features/manual/SignPages';
import { ShiftStrip } from '@/features/field-portal/ShiftStrip';
import { PhoneOnly } from '@/features/phone/Only';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork } from '@/features/phone/Work';
import { bookingPics, carPics } from '@/server/car-pics';
import { bigPic } from '@/lib/car-pic';
import { WorkCard } from '@/features/field-portal/WorkCard';
import { AddButton } from '@/features/field-portal/AddButton';
import { cardTitle, clockText, safeToday, type OpenMust, type Today } from '@/features/field-portal/model';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Today', path: '/staff/field', noindex: true, description: 'Your shift and your work list for the day.' });

const dateText = (d: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`));
const TODO_HREF: Record<string, string> = { field_receipt_missing: '/staff/field/shifts?tab=money#spending', field_pay_details: '/staff/field/pay#pay-details', first_day: '/staff/welcome' };
const tomorrowIso = () => { const d = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

// Today (r35 part X; 06-field.md section 2): the shift and Clock in at the top, then one ordered list of the day's work built from
// the data (0930): each pickup and return of the person with its add-ons and clean check as one card, onboarding prep, then the
// cars to clean, the cars needing service and listing photos when there is time. One Add button for money spent, a service
// record, photos and a problem. Tomorrow shows what is planned so far.
export default async function FieldToday({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([requireStaff('field', '/staff/field'), searchParams]);
  const tomorrow = sp.day === 'tomorrow';
  // r40: every read is caught. These actions revalidate this page, so one failed read crashed the phone (React error 441).
  const todayIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());
  const [raw, open, list, tk, toSign, licences, report] = await Promise.all([
    door<Today>(user.id, 'field_read', 'today', tomorrow ? { day: tomorrowIso() } : {}).catch(() => null),
    tomorrow ? Promise.resolve([] as OpenMust[]) : door<OpenMust[]>(user.id, 'field_read', 'open_musts').catch(() => [] as OpenMust[]),
    door<FieldList>(user.id, 'field_read', 'jobs').catch(() => null), getTokens().catch(() => ({}) as Partial<Awaited<ReturnType<typeof getTokens>>>), signCount(user.id).catch(() => 0),
    door<LicenceCard[]>(user.id, 'field_read', 'licences').catch(() => [] as LicenceCard[]),
    door<{ vehicles: Array<{ id: string; name: string; job: string }> }>(user.id, 'field_read', 'report_form').catch(() => ({ vehicles: [] }))]);
  const t = safeToday(raw, tomorrow ? tomorrowIso() : todayIso);
  const musts = t.cards.filter((c) => c.must);
  const spare = t.cards.filter((c) => !c.must);
  const now = requestNow();
  const cars = [...new Map(t.cards.map((c) => [c.vehicle.id, { id: c.vehicle.id, name: `${c.vehicle.name}${c.vehicle.plate ? `, ${c.vehicle.plate}` : ''}` }])).values()];
  const bookings = t.cards.filter((c) => c.booking).map((c) => ({ id: c.booking!.id, number: c.booking!.number, vehicle: c.vehicle.id }));
  const preps = Object.fromEntries(t.cards.filter((c) => c.type === 'prep' && !c.done && c.id).map((c) => [c.vehicle.id, c.id!]));
  const first = list?.name?.split(' ')[0];
  const [pics, others] = await Promise.all([carPics(t.cards.map((c) => ({ vehicle_id: c.vehicle.id }))), bookingPics([...(t.mates ?? []), ...(t.ahead ?? [])].map((x) => x.booking))]);
  const next = t.clock || tomorrow ? musts.find((c) => !c.done)?.key : null;
  const left = musts.filter((c) => !c.done).length;
  return (
    <PhoneOrder>
      <PhoneSlot at={1}><PhoneTop testId="field-top" lead={tomorrow ? 'Tomorrow' : left ? `${left} ${left === 1 ? 'thing' : 'things'} to do${first ? `, ${first}` : ''}` : `Today${first ? `, ${first}` : ''}`} day={dateText(t.day)}
        menu={[{ href: '/staff/field/help', label: 'Help a renter: find a booking', icon: 'search', testId: 'help-find' }, { href: '/staff/field/now', label: 'Cars now', icon: 'car' }, { href: '/staff/field/map', label: 'Map of your cars', icon: 'pin' }, { href: '/staff/field/check-ins', label: 'Check-in visits', icon: 'key', testId: 'field-checkins-link' },
          { href: '/staff/field/old-photos', label: 'Add old photos', icon: 'image', testId: 'field-old-photos-link' }, { href: '/staff/field/old-photos?mode=bulk', label: 'Upload many photos from the camera roll', icon: 'camera', testId: 'field-bulk-photos' }]}>
      <header className="fp-hello">
        <h1>{tomorrow ? 'Tomorrow' : `Today${first ? `, ${first}` : ''}`}</h1>
        <p>{dateText(t.day)}</p>
      </header></PhoneTop></PhoneSlot>
      <PhoneSlot at={1}>{t.failed && <p className="error" role="alert" data-testid="today-failed">Your work list did not load. Pull down or <Link prefetch={false} className="link" href="/staff/field">try again</Link> in a moment.</p>}</PhoneSlot>
      <PhoneSlot at={2}><nav className="fd-days" aria-label="Day">
        <Link prefetch={false} href="/staff/field" aria-current={!tomorrow ? 'page' : undefined}>Today</Link>
        <Link prefetch={false} href="/staff/field?day=tomorrow" aria-current={tomorrow ? 'page' : undefined}>Tomorrow</Link>
      </nav>
      {!tomorrow && <ShiftStrip t={t} open={open} />}</PhoneSlot>
      <PhoneSlot at={3}><PhoneWork grouped testId="field-todo" rows={[...(toSign > 0 ? [{ id: 'sign', icon: 'pencil', urgent: true, title: `${toSign === 1 ? 'A document' : `${toSign} documents`} to read and sign`, href: '/staff/field/sign', testId: 'field-to-sign' }] : []),
        ...t.todo.map((x) => ({ id: x.id, icon: 'alert', title: x.title, href: TODO_HREF[x.type] ?? '/staff/field' }))]}>{(t.todo.length > 0 || toSign > 0) && <ul className="fp-todo" aria-label="To do" data-testid="field-todo">
        {toSign > 0 && <li data-testid="field-to-sign"><Link prefetch={false} href="/staff/field/sign"><FdIcon name="alert" />{toSign === 1 ? 'A document' : `${toSign} documents`} to read and sign</Link></li>}
        {t.todo.map((x) => <li key={x.id}><Link prefetch={false} href={TODO_HREF[x.type] ?? '/staff/field'}><FdIcon name="alert" />{x.title}</Link></li>)}
      </ul>}</PhoneWork></PhoneSlot>
      <PhoneSlot at={4}><h2 className="fp-group-h">{tomorrow ? 'Planned so far' : 'Your work'}{' '}<span className="small">{musts.length ? `${musts.length} ${musts.length === 1 ? 'card' : 'cards'}` : ''}</span></h2>
      {musts.length ? <><CarBar rows={musts} /><ol className="fp-list" data-testid="work-list"><CarItems rows={musts}>{(c) => <WorkCard key={c.key} c={c} now={now} pic={(c.key === next ? bigPic(pics[c.vehicle.id]) : pics[c.vehicle.id]) ?? null} first={c.key === next} />}</CarItems></ol></>
        : <div className="fd-empty" data-testid="no-jobs"><FdIcon name="car" className="fd-empty__ico" /><p className="fd-empty__h">No pickups or returns {tomorrow ? 'tomorrow yet' : 'today'}.</p>
          <p className="small">{t.on_shift || tomorrow ? 'New work shows up here as bookings come in.' : 'Jobs go to people on a shift. Your next shifts are on My shifts.'}</p></div>}</PhoneSlot>
      {/* REQ-1300: the work comes first; what is not work today is under it */}
      <PhoneSlot at={5}>{licences.length > 0 && <details className="fd-more" data-testid="field-licences">
        <summary>Licences to check ({licences.length})</summary>
        <CarBar rows={licences} /><ul className="fd-lic-list">{/* order: the next handover first */ <CarItems rows={licences}>{(l) => <li key={l.field_job_id} className="fd-lic-card" data-testid="licence-card">
          <p className="fd-lic-card__when">{dayLabel(l.scheduled_at)}, {clock(l.scheduled_at).time} {clock(l.scheduled_at).half}<span className="small"> · {KIND[l.kind] ?? l.kind}</span></p>
          <p className="fd-lic-card__car">{l.vehicle_label}</p>
          <div className="fd-lic-card__id">{l.plate && <Plate plate={l.plate} small />}<span className="small">{[l.renter_first_name, l.booking_number].filter(Boolean).join(', ')}, {l.waiting} image{l.waiting === 1 ? '' : 's'} waiting</span></div>
          <LicenceReview job={l.field_job_id} waiting={l.waiting} />
        </li>}</CarItems>}</ul>
      </details>}</PhoneSlot>
      <PhoneSlot at={9}>{/* r44 (2815): past check-ins and check-outs still missing their photos and readings */}
      {!tomorrow && <MissingHandovers userId={user.id} mode="field" base="/staff" />}
      {/* 2590: the weekly townhall, from the day before until it ends */}
      <TownhallCard userId={user.id} />
      {/* the co-owner doc 2 edit 8: the meetings this person is invited to, Join from 15 minutes before */}
      <MeetingsCard userId={user.id} /></PhoneSlot>
      <PhoneSlot at={6}>{(t.mates?.length ?? 0) > 0 && <PhoneWork title="Also today" count={t.mates!.length} testId="shift-mates" rows={t.mates!.map((m) => ({ id: m.id, icon: 'key', pic: others[m.booking ?? ''] ?? null, title: `${cardTitle({ type: 'job', kind: m.kind })}: ${m.vehicle}`, sub: [m.booking, m.who ?? 'Nobody yet'].filter(Boolean).join(' · '), right: clockText(m.at),
        act: ['scheduled', 'acknowledged'].includes(m.status) ? <FieldButton action="job_take" payload={{ job: m.id }} label="Take it" testId={`take-job-${m.id}`} /> : null }))}><section aria-labelledby="mates-t" className="fp-stack" data-testid="shift-mates">
        <h2 className="fp-group-h" id="mates-t">Also today{' '}<span className="small">{t.mates!.length}</span></h2>
        <CarBar rows={t.mates!} /><ul className="fp-plan">{/* order: the day's jobs by time */ <CarItems rows={t.mates!}>{(m) => <li key={m.id} data-testid="mate-job">{clockText(m.at)} {cardTitle({ type: 'job', kind: m.kind })}: {m.vehicle}{m.booking ? `, ${m.booking}` : ''}{m.who ? ` (${m.who})` : ' (nobody yet)'}
          {['scheduled', 'acknowledged'].includes(m.status) && <FieldButton action="job_take" payload={{ job: m.id }} label="Take it" testId={`take-job-${m.id}`} />}</li>}</CarItems>}</ul>
      </section></PhoneWork>}
      {/* 5173: what comes before the next shift, so the cars are ready */}
      {!tomorrow && (t.ahead?.length ?? 0) > 0 && <PhoneWork title="Before the next shift" count={t.ahead!.length} testId="shift-ahead" grouped rows={t.ahead!.map((a) => ({ id: a.id, icon: 'clock', pic: others[a.booking ?? ''] ?? null, title: `${cardTitle({ type: 'job', kind: a.kind })}: ${a.vehicle}`, sub: [a.plate, a.booking, a.who ?? 'nobody yet'].filter(Boolean).join(' · '), right: clockText(a.at), rightSub: dayLabel(a.at) }))}><section aria-labelledby="ahead-t" className="fp-stack" data-testid="shift-ahead">
        <h2 className="fp-group-h" id="ahead-t">Before the next shift<span className="small">{t.ahead!.length}</span></h2>
        <p className="small">Prep these cars now: clean, fuel and photos, so each one is ready on time.</p>
        <CarBar rows={t.ahead!} /><ul className="fp-plan">{/* order: the next job first */ <CarItems rows={t.ahead!}>{(a) => <li key={a.id} data-testid="ahead-job">{dayLabel(a.at)}, {clockText(a.at)} {cardTitle({ type: 'job', kind: a.kind })}: {a.vehicle}{a.plate ? `, ${a.plate}` : ''}{a.booking ? `, ${a.booking}` : ''}{a.who ? ` (${a.who})` : ' (nobody yet)'}</li>}</CarItems>}</ul>
      </section></PhoneWork>}</PhoneSlot>
      <PhoneSlot at={7}>{spare.length > 0 && <>
        <h2 className="fp-group-h">When you have time{' '}<span className="small">{spare.length}</span></h2>
        <CarBar rows={spare} />
        <ol className="fp-list" data-testid="spare-list"><CarItems rows={spare}>{(c) => <WorkCard key={c.key} c={c} now={now} pic={pics[c.vehicle.id] ?? null} />}</CarItems></ol>
      </>}</PhoneSlot>
      {!tomorrow && <p><Link prefetch={false} className="btn btn--ghost fd-wide" href="/staff/field/help" data-testid="help-find"><FdIcon name="search" />Help a renter: find a booking</Link></p>}
      <PhoneSlot at={8}>{list && (list.vehicles.length > 0 || list.moves.length > 0) && <section className="fd-card fd-moves" aria-labelledby="moves-t">
        <h2 className="fd-section-h" id="moves-t">Moving a car</h2>
        <CarBar rows={list.moves} />
      {<CarItems rows={newestFirst(list.moves, 'started_at')}>{(m) => <div key={m.id} className="fd-move">
          <p className="fd-move__what"><FdIcon name="car" /><span><b>{m.vehicle_name}</b><span className="small"> on the move since {when(m.started_at)}{m.from_place ? `, from ${m.from_place}` : ''}</span></span></p>
          <FieldButton action="move_end" payload={{ move: m.id }} label="End the move" sheet={{ confirm: 'End the move now', title: `End the move: ${m.vehicle_name}` }} primary testId="move-end" fields={[{ name: 'to_place', label: 'Now at', address: true }, { name: 'odometer', label: 'Odometer (km)', numeric: true }]} /></div>}</CarItems>}
        {list.vehicles.length > 0 && <FieldButton action="move_start" payload={{}} label="Start a move" sheet={{ confirm: 'Start the move now', title: 'Start a move' }} testId="move-start" fields={[{ name: 'vehicle', label: 'Car', options: list.vehicles.map((v) => [v.id, v.name] as [string, string]) },
          { name: 'purpose', label: 'Why', options: [['repositioning', 'Reposition'], ['service', 'Service or repair'], ['detail', 'To the detailer'], ['other', 'Other']] }, { name: 'from_place', label: 'From', address: true }, { name: 'odometer', label: 'Odometer (km)', numeric: true }]} />}
      </section>}</PhoneSlot>
      <PhoneSlot at={10}><TeamGroupCard userId={user.id} refresh="/staff/field" />
      <PayDetailsPrompt userId={user.id} portal="field" />
      {!tomorrow && <MyCardCard userId={user.id} />}
      {/* r48 (3261): the staff member's discount and free rental days */}
      {!tomorrow && <MyRewardsCard userId={user.id} href="/staff/field/rewards" />}</PhoneSlot>
      <p className="small fp-links"><Link prefetch={false} className="link" href="/staff/field/now">Cars now</Link> · <Link prefetch={false} className="link" href="/staff/field/map">Map of your cars</Link> · <Link prefetch={false} className="link" href="/staff/field/check-ins" data-testid="field-checkins-link">Check-in visits</Link> · <Link prefetch={false} className="link" href="/staff/field/old-photos" data-testid="field-old-photos-link">Add old photos</Link>
        {tk.phone ? <> · <a className="link" href={tel(tk.phone)}>Call CarmaCars, {tk.phone}</a></> : null}</p>
      {!tomorrow && <p className="gm-links"><Link prefetch={false} className="link" href="/staff/field/old-photos?mode=bulk" data-testid="field-bulk-photos">Upload many photos from the camera roll</Link></p>}
      <PhoneSlot at={12}><p className="gm-links" data-testid="field-guide-me"><GuideMeLink flow="pickup-handover" label="Guide me: a pickup" /><GuideMeLink flow="return-deposit" label="Guide me: a return" /><GuideMeLink flow="field-expense" label="Guide me: an expense" /></p></PhoneSlot>
      {tk.phone && <PhoneSlot at={11}><PhoneOnly><a className="btn btn--ghost fd-wide" href={tel(tk.phone)}><FdIcon name="phone" />{`Call CarmaCars, ${tk.phone}`}</a></PhoneOnly></PhoneSlot>}
      <PhoneSlot at={13}>{!tomorrow && <AddButton cars={cars} bookings={bookings} reportCars={report.vehicles} preps={preps} startOpen={sp.add === 'problem' ? 'problem' : sp.add === 'money' ? 'money' : null} />}</PhoneSlot>
    </PhoneOrder>
  );
}
