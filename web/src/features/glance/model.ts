import { clockTo } from '../../lib/clock.ts';
// REQ-1123 (the owner Dec 12 20:51Z: "make sure all iphone features are being tapped into", "And widgets and what not r being
// used"): what the app's home and lock screen widgets and the trip's Live Activity show, worded once on the server and read
// by the app (apps/carmacars-native src/widgets). One card per kind of account the person has, most pressing first:
// Admin (what needs you), staff (today's check-ins and check-outs), renter (the trip and its clock), owner (earned this
// month). A widget sits on a lock screen, so a card never names a person, a phone number or an address: a booking number,
// a car and a time only. No imports: the app reads this file as it is.

export type GlanceWho = 'admin' | 'staff' | 'renter' | 'owner';
export interface GlanceCard {
  who: GlanceWho;
  /** "To do", "Today", "Your trip", "Your cars" */ title: string;
  /** the one figure or name: "7", "3", "Honda Civic", "$1,240" */ big: string;
  /** what the figure is: "need you", "check-ins and check-outs", "Pickup in", "earned this month" */ small: string;
  /** at most three short lines */ lines: string[];
  /** where a tap opens: a path of the site (the app opens its own screen for it) */ path: string;
  /** an instant the card counts down to (the trip's pickup or return), else null */ until: string | null;
}
export interface GlanceTrip { number: string; car: string; label: string; until: string; path: string }
/** REQ-1191: the second Live Activity: a staff member's next check-in or check-out (with its clock) or an owner's car that is out now */
export interface GlanceWork { kind: 'job' | 'owner' | 'help' | 'late' | 'lead' | 'shift' | 'offer' | 'pay'; title: string; detail: string; until: string | null; path: string }
export interface GlanceView { at: string; cards: GlanceCard[]; /** a trip whose pickup or return is within a day, or any rental in progress until its return: the Live Activity */ trip: GlanceTrip | null; work: GlanceWork | null;
  /** what the home and lock screen widgets draw since 1.0.35 (older builds read `cards`) */ board?: GlanceBoard | null;
  /** REQ-1369: what the widgets show since 1.0.37: one for each choice of this person, the first is Automatic's */ faces?: GlanceFace[] }

/** REQ-1369: one thing a widget can show. The person picks it (hold the widget, or the app's Settings); the server words it. */
export interface GlancePic { url: string; width: number; height: number }
/** A car and its moment. `pic`: this car's own cutout, null when it has none (the widget then draws an icon, never another car). */
export interface GlanceCar { note: string; name: string; time: string; late: boolean; path: string; pic: GlancePic | null }
export interface GlanceFace {
  /** the stored choice: a Swift identifier */ key: string;
  /** the choice in the list: "Cars out" */ name: string; /** over the figure */ label: string;
  /** the figure; '' when `until` counts down in its place */ value: string; until: string | null;
  /** the raised chip: what needs attention, else one more fact */ chip: { text: string; tone: GlanceTone } | null;
  path: string; icon: GlanceIcon;
  /** what stands on the stage: the next car due, or a car of the fleet with words that name no car */ car: GlanceCar;
  /** at most three, on the large widget */ stats: GlanceStat[];
  /** at most four, on the large widget */ next: GlanceCar[]; /** said when there is none */ nothing: string;
  /** the figure is money: never on the Lock Screen */ money: boolean;
}

/** REQ-1123 (the owner Dec 24: "widgets r ugly and not showing useful enough data"): the widget as a small board. The server words
 *  and orders it, the phone only draws it, so what a widget shows changes with a website release, not with an app build. */
export type GlanceTone = 'red' | 'amber' | 'green' | 'blue' | 'grey';
export type GlanceIcon = 'need' | 'request' | 'car' | 'late' | 'money' | 'in' | 'out' | 'lead' | 'won' | 'clock';
export interface GlanceStat { value: string; label: string; tone: GlanceTone; icon: GlanceIcon; path: string }
export interface GlanceNext { kind: 'in' | 'out'; at: string; /** "2:30 p.m.", or "Late" */ time: string; car: string; /** "Check-in CC-10842" */ note: string; late: boolean; path: string }
export interface GlanceBoard {
  who: GlanceWho; title: string; path: string;
  /** the one thing to read first; `until` counts down beside the label */
  lead: { value: string; label: string; tone: GlanceTone; until: string | null; path: string };
  /** at most four figures */ stats: GlanceStat[];
  /** money by day, oldest first, today last: `share` is 0 to 1 of the best day */
  chart: { label: string; value: string; path: string; days: Array<{ day: string; share: number }> } | null;
  /** the next check-ins and check-outs, at most five */ next: GlanceNext[];
  /** said in place of `next` when there is none */ nothing: string;
}

export interface GlanceInput {
  now: string;
  roles: { admin: boolean; staff: boolean; owner: boolean; renter: boolean };
  need: number | null;
  handovers: Array<{ booking_number: string; kind: 'pickup' | 'return'; at: string; vehicle: string; late: boolean; keeping_until?: string | null }> | null;
  trip: { number: string; car: string; label: string; until: string } | null;
  earned: { cents: number | null; final: boolean } | null;
  /** REQ-1191: the owner's cars that are out now (names only) */
  carsOut?: string[] | null;
  /** REQ-1191: a renter's open accident or breakdown with the written report still owed (number and deadline only) */
  incident?: { number: string; kind: string; due_at: string } | null;
  /** REQ-1364: what the person's card can count down to (migration 7583 server_live_facts) */
  live?: LiveFacts | null;
  /** the Admin overview's own figures (app.admin_dashboard) */
  dash?: { requests: Array<{ awaiting_renter: boolean }>; late: unknown[]; /** REQ-1368: bookings on rent now (app.rented_now), never the cars' own status */ rented?: { on_rent: number; not_recorded?: number }; cash: { in_cents: number } } | null;
  /** money taken in the last seven days, one row a payment (the overview's "Cash in" rule) */
  paid?: Array<{ at: string; cents: number }> | null;
  /** a salesperson's own figures (sales_dashboard) */
  sales?: { active: number; open_pool: number; month: { won: number } } | null;
  /** the owner's rentals now and next (month to date), and how many cars they have here */
  ownerTrips?: Array<{ booking_number: string | null; vehicle_name: string; status: string; pickup_at: string; return_at: string; days?: number }> | null;
  ownerCars?: number | null;
  /** REQ-1369: cutouts by booking number, or by `v:` and the car's name (an owner's cars), and one for a stage that names no car */
  pics?: { cars: Record<string, GlancePic>; stage: GlancePic | null } | null;
  /** REQ-1369: the renter's Rewards card */ rewards?: { points: string; tier: string; line: string } | null;
}

/** REQ-1364: a booking number, a car and a time only (app.live_facts holds no name, phone number, address or amount). */
export interface LiveFacts {
  shift: { ends_at: string; jobs_left: number } | null;
  job: { id: string; kind: string; at: string; started: boolean; vehicle: string; booking_number: string | null } | null;
  claim: { id: string; until: string; owner: boolean } | null;
  offer: { number: string; vehicle: string; until: string } | null;
  pay: { number: string; vehicle: string; until: string } | null;
}
type Row = NonNullable<GlanceInput['handovers']>[number];
const LIVE_WINDOW_MS = 24 * 3600_000;
const clock = (iso: string) => clockTo(iso);
const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-CA')}`;

/** The cards and the Live Activity's trip, in the order a widget shows them (the first card is the small widget's). */
export function glanceView(g: GlanceInput): GlanceView {
  const cards: GlanceCard[] = [];
  const rows = (g.handovers ?? []).slice().sort((a, b) => a.at.localeCompare(b.at));
  const line = (r: Row) =>
    `${clock(r.at)} ${r.kind === 'pickup' ? 'Check-in' : r.late ? 'Check-out, late' : 'Check-out'} ${r.booking_number} ${r.vehicle}`.trim();
  if (g.roles.admin && g.need !== null) {
    cards.push({ who: 'admin', title: 'To do', big: String(g.need), small: g.need === 1 ? 'needs you' : 'need you',
      lines: rows.length ? [rows.length === 1 ? '1 check-in or check-out today' : `${rows.length} check-ins and check-outs today`] : ['No check-ins or check-outs today'], path: '/admin', until: null });
  }
  if ((g.roles.staff || g.roles.admin) && g.handovers) {
    const late = rows.filter((r) => r.late).length;
    cards.push({ who: 'staff', title: 'Today', big: String(rows.length), small: rows.length === 1 ? 'check-in or check-out' : 'check-ins and check-outs',
      lines: rows.length ? rows.slice(0, 3).map(line) : ['Nothing due today'], path: g.roles.admin ? '/admin' : '/staff/today',
      until: rows.find((r) => r.at >= g.now)?.at ?? null });
    if (late) cards[cards.length - 1]!.lines.unshift(`${late} late`);
    cards[cards.length - 1]!.lines = cards[cards.length - 1]!.lines.slice(0, 3);
  }
  if (g.roles.renter && g.trip) {
    cards.push({ who: 'renter', title: 'Your trip', big: g.trip.car, small: g.trip.label, lines: [g.trip.number], path: `/account/bookings/${encodeURIComponent(g.trip.number)}`, until: g.trip.until });
  }
  if (g.roles.owner && g.earned && g.earned.cents !== null) {
    cards.push({ who: 'owner', title: 'Your cars', big: dollars(g.earned.cents), small: g.earned.final ? 'paid out this month' : 'earned this month so far', lines: [], path: '/owner', until: null });
  }
  const t = g.trip;
  // REQ-1191: a trip in progress shows its return clock the whole rental (iOS ends an activity after 8 hours; the app starts it again when opened)
  // REQ-1364: a late return stays for a day, saying it is due now, so the renter sees it until the car is back
  const future = !!t && Date.parse(t.until) >= Date.parse(g.now) - (/^return/i.test(t.label) ? LIVE_WINDOW_MS : 0);
  const soon = future && (Math.abs(Date.parse(t!.until) - Date.parse(g.now)) <= LIVE_WINDOW_MS || /^return/i.test(t!.label));
  const work = workOf(g, rows);
  // REQ-1364: an offer or a payment is the one thing to do for that booking: its pickup clock waits
  const asked = !!t && (work?.kind === 'offer' || work?.kind === 'pay') && work.path.startsWith(`/account/bookings/${encodeURIComponent(t.number)}/`);
  return { at: g.now, cards, board: boardOf(g, rows), faces: facesOf(g, rows), trip: soon && t && !asked && !g.roles.admin ? { ...t, path: `/account/bookings/${encodeURIComponent(t.number)}` } : null, work };
}

const TZ = 'America/Toronto';
const dayOf = (iso: string | number) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TZ });
/** "$950", "$8,240", "$24.3k": a figure that fits a tile */
export const shortDollars = (cents: number) => { const d = Math.round(cents / 100); return Math.abs(d) < 10_000 ? `$${d.toLocaleString('en-CA')}` : `$${(d / 1000).toFixed(Math.abs(d) < 100_000 ? 1 : 0)}k`; };

/** The last seven Toronto days of money in, today last. */
export function moneyWeek(now: string, paid: Array<{ at: string; cents: number }>): { total: number; days: Array<{ day: string; share: number }> } {
  const noon = Date.parse(`${dayOf(now)}T17:00:00Z`);
  const days = Array.from({ length: 7 }, (_, i) => noon - (6 - i) * 86_400_000).map((t) => ({ key: dayOf(t), day: new Date(t).toLocaleDateString('en-CA', { weekday: 'narrow', timeZone: TZ }), cents: 0 }));
  for (const p of paid) { const d = days.find((x) => x.key === dayOf(p.at)); if (d) d.cents += p.cents; }
  const best = Math.max(1, ...days.map((d) => d.cents));
  return { total: days.reduce((n, d) => n + d.cents, 0), days: days.map((d) => ({ day: d.day, share: Math.round((d.cents / best) * 100) / 100 })) };
}

/** A car's name for a small space: no model year, and the trim goes word by word while the name is too long to show whole (REQ-1369). */
export function shortCar(car: string): string {
  const words = car.replace(/^(19|20)\d\d /, '').replace(/^Land Rover (?=Range Rover)/, '').split(' ');
  while (words.length > 2 && words.join(' ').length > 20) words.pop();
  return words.join(' ');
}

/** The widget's board for the account's main kind: Admin, staff, renter with a trip, owner, then a renter with none. */
function boardOf(g: GlanceInput, today: Row[]): GlanceBoard | null {
  const now = Date.parse(g.now);
  // a check-in half an hour past its time is late here too (the list marks only returns), and a model year takes room a phone does not have
  const rows = today.map((r) => ({ ...r, vehicle: shortCar(r.vehicle), late: r.late || (!r.keeping_until && Date.parse(r.at) < now - 30 * 60_000) }));
  const list = (path: string): GlanceNext[] => rows.slice().sort((a, b) => Number(b.late) - Number(a.late) || a.at.localeCompare(b.at)).slice(0, 5)
    .map((r) => ({ kind: r.kind === 'pickup' ? 'in' : 'out', at: r.at, time: r.late ? 'Late' : clock(r.at), car: r.vehicle, note: `${r.kind === 'pickup' ? 'Check-in' : 'Check-out'} ${r.booking_number}`, late: r.late, path }));
  const late = rows.filter((r) => r.late).length;
  if (g.roles.admin) {
    const d = g.dash ?? null;
    const waiting = d ? d.requests.filter((r) => !r.awaiting_renter).length : 0;
    const out = d?.rented?.on_rent;
    const lateN = d ? d.late.length : late;
    const week = g.paid ? moneyWeek(g.now, g.paid) : null;
    const need = g.need ?? 0;
    const stats: GlanceStat[] = [];
    if (d) stats.push({ value: String(waiting), label: 'Requests', tone: waiting ? 'amber' : 'grey', icon: 'request', path: '/admin/requests' });
    if (out !== undefined) stats.push({ value: String(out), label: 'On rent', tone: 'blue', icon: 'car', path: '/admin/bookings?status=on_rent' });
    stats.push({ value: String(lateN), label: 'Late', tone: lateN ? 'red' : 'grey', icon: 'late', path: '/admin/bookings?status=on_rent' });
    if (d) stats.push({ value: shortDollars(d.cash.in_cents), label: 'This month', tone: 'green', icon: 'money', path: '/admin/overview?tab=money' });
    return { who: 'admin', title: 'Today', path: '/admin', lead: { value: String(need), label: need === 1 ? 'needs you' : 'need you', tone: need ? 'red' : 'green', until: null, path: '/admin' },
      stats, chart: week ? { label: 'Money in, 7 days', value: dollars(week.total), path: '/admin/overview?tab=money', days: week.days } : null, next: list('/admin'), nothing: 'No check-ins or check-outs today' };
  }
  if (g.roles.staff) {
    const ins = rows.filter((r) => r.kind === 'pickup').length;
    const s = g.sales ?? null;
    const stats: GlanceStat[] = s
      ? [{ value: String(s.open_pool), label: 'Open leads', tone: s.open_pool ? 'amber' : 'grey', icon: 'lead', path: '/staff/sales-leads' }, { value: String(s.active), label: 'Yours', tone: 'blue', icon: 'request', path: '/staff/sales-leads' },
        { value: String(s.month.won), label: 'Won, month', tone: 'green', icon: 'won', path: '/staff/sales-leads' }]
      : [{ value: String(ins), label: 'Check-ins', tone: 'blue', icon: 'in', path: '/staff/today' }, { value: String(rows.length - ins), label: 'Check-outs', tone: 'amber', icon: 'out', path: '/staff/today' },
        { value: String(late), label: 'Late', tone: late ? 'red' : 'grey', icon: 'late', path: '/staff/today' }];
    const lead = s && !rows.length ? { value: String(s.open_pool), label: s.open_pool === 1 ? 'open lead' : 'open leads', path: '/staff/sales-leads' }
      : { value: String(rows.length), label: rows.length === 1 ? 'handover today' : 'handovers today', path: '/staff/today' };
    return { who: 'staff', title: 'Today', path: lead.path, lead: { ...lead, tone: late ? 'red' : 'blue', until: null }, stats, chart: null, next: list('/staff/today'), nothing: 'Nothing due today' };
  }
  if (g.roles.renter && g.trip) {
    const path = `/account/bookings/${encodeURIComponent(g.trip.number)}`;
    return { who: 'renter', title: 'Your trip', path, lead: { value: shortCar(g.trip.car), label: g.trip.label, tone: 'red', until: g.trip.until, path }, stats: [], chart: null, nothing: '',
      next: [{ kind: /^pickup/i.test(g.trip.label) ? 'in' : 'out', at: g.trip.until, time: `${new Date(g.trip.until).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ })}, ${clock(g.trip.until)}`, car: shortCar(g.trip.car), note: `Booking ${g.trip.number}`, late: Date.parse(g.trip.until) < now, path }] };
  }
  if (g.roles.owner) {
    const out = g.carsOut?.length ?? 0;
    const booked = (g.ownerTrips ?? []).filter((t) => t.status !== 'on_rent' && Date.parse(t.pickup_at) >= now).length;
    const trips = (g.ownerTrips ?? []).map((t) => { const inn = t.status !== 'on_rent'; return { inn, at: inn ? t.pickup_at : t.return_at, t }; })
      .filter((x) => Date.parse(x.at) >= now).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 5);
    const stats: GlanceStat[] = [{ value: g.ownerCars ? `${out}/${g.ownerCars}` : String(out), label: 'Cars out', tone: out ? 'blue' : 'grey', icon: 'car', path: '/owner' },
      { value: String(booked), label: 'Booked next', tone: booked ? 'amber' : 'grey', icon: 'clock', path: '/owner' }];
    const paid = g.earned?.cents ?? null;
    return { who: 'owner', title: 'Your cars', path: '/owner', stats, chart: null, nothing: 'No rentals coming up this month',
      lead: { value: paid === null ? String(out) : dollars(paid), label: paid === null ? 'cars out now' : g.earned!.final ? 'paid out this month' : 'earned this month', tone: 'green', until: null, path: '/owner' },
      next: trips.map(({ inn, at, t }) => ({ kind: inn ? 'in' as const : 'out' as const, at, time: new Date(at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: TZ }), car: shortCar(t.vehicle_name), note: inn ? 'Goes out' : 'Comes back', late: false, path: '/owner' })) };
  }
  if (g.roles.renter) return { who: 'renter', title: 'CarmaCars', path: '/cars', lead: { value: 'Book a car', label: 'See what is available this week', tone: 'red', until: null, path: '/cars' }, stats: [], chart: null, next: [], nothing: '' };
  return null;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** REQ-1369: every choice of this person, the most useful first. A figure whose read failed is left out, never shown as zero. */
function facesOf(g: GlanceInput, today: Row[]): GlanceFace[] {
  const now = Date.parse(g.now);
  const dayTime = (iso: string) => (dayOf(iso) === dayOf(now) ? clock(iso) : `${new Date(iso).toLocaleDateString('en-CA', { weekday: 'short', timeZone: TZ })}, ${clock(iso)}`);
  const monthDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: TZ });
  const pic = (key: string) => g.pics?.cars[key] ?? null;
  const stage = (note: string, name: string, path: string): GlanceCar => ({ note, name, time: '', late: false, path, pic: g.pics?.stage ?? null });
  const stat = (value: number | string, label: string, tone: GlanceTone, icon: GlanceIcon, path: string): GlanceStat => ({ value: String(value), label, tone: value && value !== '0' ? tone : 'grey', icon, path });
  // a figure already shown large is not repeated in the small ones
  const face = (f: Partial<GlanceFace> & Pick<GlanceFace, 'key' | 'name' | 'label' | 'path' | 'icon' | 'car'>): GlanceFace => ({ value: '', until: null, chip: null, next: [], nothing: '', money: false, ...f, stats: (f.stats ?? []).filter((s) => !f.label.toLowerCase().includes(s.label.toLowerCase())) });
  const work = g.roles.admin ? '/admin' : '/staff/today';
  const rows: GlanceCar[] = today.map((r) => ({ r, late: r.late || (!r.keeping_until && Date.parse(r.at) < now - 30 * 60_000) })).sort((a, b) => Number(b.late) - Number(a.late) || a.r.at.localeCompare(b.r.at))
    .map(({ r, late }) => ({ note: `${r.kind === 'pickup' ? 'Check-in' : 'Check-out'} ${r.booking_number}`, name: shortCar(r.vehicle), time: late ? 'Late' : clock(r.at), late, path: work, pic: pic(r.booking_number) }));
  const lateRows = rows.filter((r) => r.late);
  const due = rows.find((r) => !r.late) ?? rows[0] ?? stage('Today', 'Nothing due', work);
  const day = { next: rows.slice(0, 4), nothing: 'No check-ins or check-outs today' };
  const lateChip = (n: number) => (n ? { text: `${n} late`, tone: 'red' as const } : null);
  const out: GlanceFace[] = [];

  if (g.roles.admin) {
    const d = g.dash ?? null;
    const onRent = '/admin/bookings?status=on_rent';
    const waiting = d ? d.requests.filter((r) => !r.awaiting_renter).length : 0;
    const cars = d?.rented?.on_rent;
    const missed = d?.rented?.not_recorded ?? 0;
    const late = d ? d.late.length : lateRows.length;
    const all: Array<[string, GlanceStat | null]> = [['check', missed ? stat(missed, 'No check-in', 'red', 'late', '/admin/bookings') : null], ['requests', d ? stat(waiting, 'Requests', 'amber', 'request', '/admin/requests') : null],
      ['todo', g.need === null ? null : stat(g.need, 'To do', 'red', 'need', '/admin')], ['today', stat(rows.length, 'Today', 'blue', 'clock', '/admin')], ['out', cars === undefined ? null : stat(cars, 'Cars out', 'blue', 'car', onRent)]];
    const others = (key: string) => all.flatMap(([k, s]) => (s && k !== key ? [s] : [])).slice(0, 3);
    if (cars !== undefined) out.push(face({ key: 'out', name: 'Cars out', label: 'Cars out', value: String(cars), chip: lateChip(late), path: onRent, icon: 'car', car: due, stats: others('out'), ...day }));
    if (g.handovers) out.push(face({ key: 'today', name: 'Today', label: 'Today', value: String(rows.length), chip: lateChip(lateRows.length), path: '/admin', icon: 'clock', car: due, stats: others('today'), ...day }));
    if (d || g.handovers) out.push(face({ key: 'late', name: 'Late cars', label: 'Late', value: String(late), path: onRent, icon: 'late', car: lateRows[0] ?? stage('Late', late ? 'Open the list' : 'All on time', onRent), stats: others('late'), ...day }));
    if (d) out.push(face({ key: 'requests', name: 'New requests', label: 'Requests', value: String(waiting), chip: waiting ? { text: 'New', tone: 'red' } : null, path: '/admin/requests', icon: 'request', car: stage('Requests', waiting ? 'Waiting for you' : 'All answered', '/admin/requests'), stats: others('requests'), ...day }));
    if (g.need !== null) out.push(face({ key: 'todo', name: 'To do', label: 'To do', value: String(g.need), chip: lateChip(late), path: '/admin', icon: 'need', car: stage('To do', g.need ? 'Needs you' : 'All clear', '/admin'), stats: others('todo'), ...day }));
    return out;
  }
  if (g.roles.staff) {
    if (g.handovers) {
      const ins = today.filter((r) => r.kind === 'pickup').length;
      const stats = [stat(ins, 'Check-ins', 'blue', 'in', work), stat(rows.length - ins, 'Check-outs', 'amber', 'out', work), stat(lateRows.length, 'Late', 'red', 'late', work)];
      const first = rows[0] ?? stage('Today', 'Nothing due', work);
      // the time it is due, also when that has passed (the chip says late)
      const firstAt = today.find((r) => rows[0]?.note.endsWith(` ${r.booking_number}`))?.at;
      const more = { chip: lateChip(lateRows.length) ?? (rows.length > 1 ? { text: `${rows.length} today`, tone: 'grey' as const } : null), path: work, car: first, stats, ...day };
      out.push(face({ key: 'job', name: 'Next job', label: 'Next job', value: firstAt ? clock(firstAt).replace(/ [ap]\.m\.$/, '') : 'None', icon: 'in', ...more }),
        face({ key: 'day', name: 'My day', label: 'Today', value: String(rows.length), icon: 'clock', ...more, chip: lateChip(lateRows.length) }));
    }
    const s = g.sales ?? null;
    if (s) {
      const path = '/staff/sales-leads';
      const more = { path, stats: [stat(s.open_pool, 'Open leads', 'amber', 'lead', path), stat(s.active, 'Yours', 'blue', 'request', path), stat(s.month.won, 'Won', 'green', 'won', path)], ...day };
      const leads = [face({ key: 'leads', name: 'Waiting leads', label: 'Open leads', value: String(s.open_pool), chip: { text: `${s.active} yours`, tone: 'grey' }, icon: 'lead', car: stage('Leads', s.open_pool ? 'Ready to call' : 'None waiting', path), ...more }),
        face({ key: 'won', name: 'Won this month', label: 'Won', value: String(s.month.won), chip: { text: 'This month', tone: 'grey' }, icon: 'won', car: stage('This month', plural(s.month.won, 'booking'), path), ...more })];
      // a salesperson with nothing to hand over today starts on their leads
      if (rows.length) out.push(...leads); else out.unshift(...leads);
    }
    return out;
  }
  const trip = g.roles.renter ? g.trip : null;
  if (trip) {
    const path = `/account/bookings/${encodeURIComponent(trip.number)}`;
    const inn = /^pickup/i.test(trip.label);
    const late = Date.parse(trip.until) < now;
    const car: GlanceCar = { note: inn ? 'Check-in' : 'Check-out', name: shortCar(trip.car), time: dayTime(trip.until), late, path, pic: pic(trip.number) };
    out.push(face({ key: 'trip', name: 'My booking', label: late ? 'Was due' : inn ? 'Check-in in' : 'Return in', value: late ? 'Late' : '', until: late ? null : trip.until, path, icon: inn ? 'in' : 'out', car, next: [{ ...car, note: `Booking ${trip.number}` }] }));
  }
  if (g.roles.owner) {
    const cars = g.carsOut ?? [];
    const trips = g.ownerTrips ?? [];
    const next: GlanceCar[] = trips.map((t) => { const goes = t.status !== 'on_rent'; return { goes, at: goes ? t.pickup_at : t.return_at, t }; }).filter((x) => Date.parse(x.at) >= now).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 4)
      .map(({ goes, at, t }) => ({ note: goes ? 'Goes out' : 'Comes back', name: shortCar(t.vehicle_name), time: monthDay(at), late: false, path: '/owner', pic: pic(`v:${t.vehicle_name}`) }));
    const booked = trips.reduce((n, t) => n + (t.days ?? 0), 0);
    const paid = g.earned?.cents ?? null;
    const outValue = g.ownerCars ? `${cars.length}/${g.ownerCars}` : String(cars.length);
    const car = next[0] ?? (cars[0] ? { note: 'Out now', name: shortCar(cars[0]), time: '', late: false, path: '/owner', pic: pic(`v:${cars[0]}`) } : stage('Your cars', 'None booked', '/owner'));
    const more = { path: '/owner', car, next, nothing: 'No rentals coming up this month',
      stats: [...(g.carsOut ? [stat(outValue, 'Cars out', 'blue', 'car', '/owner')] : []), ...(g.ownerTrips ? [stat(booked, 'Days', 'amber', 'clock', '/owner')] : []), ...(paid === null ? [] : [stat(shortDollars(paid), 'Month', 'green', 'money', '/owner')])] };
    if (g.carsOut) out.push(face({ key: 'cars', name: 'My cars', label: 'Cars out', value: outValue, chip: booked ? { text: plural(booked, 'day'), tone: 'grey' } : null, icon: 'car', ...more }));
    if (g.ownerTrips) out.push(face({ key: 'days', name: 'Days booked', label: 'Days booked', value: String(booked), chip: cars.length ? { text: `${cars.length} out`, tone: 'grey' } : null, icon: 'clock', ...more }));
    if (paid !== null) out.push(face({ key: 'earned', name: 'This month', label: g.earned!.final ? 'Paid out' : 'This month', value: shortDollars(paid), icon: 'money', ...more, money: true }));
  }
  if (g.roles.renter && g.rewards) out.push(face({ key: 'rewards', name: 'Rewards', label: 'Points', value: g.rewards.points, path: '/account/rewards', icon: 'won', car: stage('Rewards', g.rewards.tier, '/account/rewards'), nothing: g.rewards.line }));
  if (g.roles.renter && !trip && !g.roles.owner) out.unshift(face({ key: 'book', name: 'Book a car', label: 'CarmaCars', value: 'Book', path: '/cars', icon: 'car', car: stage('Any day', 'Find your car', '/cars'), nothing: 'See what is available this week' }));
  return out;
}

/** REQ-1123 (the owner, Dec 24: "There's still that black weird notification thing"): app builds before 1.0.32 cannot draw a Live
 *  Activity and leave an empty black box on the Lock Screen, and builds before 1.0.36 cannot take away one that iOS ended (it
 *  stays up to 4 hours more). They get none, and the one they left is ended the next time the
 *  app reads its glance. `app` is the app's header ("1.0.31 ios"). */
const DRAWS_ACTIVITIES = [1, 0, 36];
const before = (app: string | null, build: number[]) => {
  const n = (app ?? '').split(' ')[0]!.split('.').map(Number);
  return n.length === 3 && (build.map((x, i) => (n[i] ?? 0) - x).find((x) => x !== 0) ?? 0) < 0;
};
/** An Admin's card starts at the build that draws it and opens its own page (Dec 25: "Dynamic Island is still not set up there
 *  either"); older builds get none, so the empty box cannot come back. */
const OWN_PAGE = [1, 0, 38];
export const glanceForApp = (v: GlanceView, app: string | null): GlanceView =>
  before(app, v.board?.who === 'admin' ? OWN_PAGE : DRAWS_ACTIVITIES) ? { ...v, trip: null, work: null } : v;
/** REQ-1364: from this build the work card carries its own page, so a tap opens what the card says now; older builds open the
 *  page the card was started with. */
export const cardHasOwnPage = (app: string | null): boolean => !!app && !before(app, OWN_PAGE);

const JOB: Record<string, string> = { handover: 'Check-in', delivery: 'Delivery', return_check_in: 'Check-out', pickup_from_renter: 'Collect a car', detail: 'Cleaning', photo_shoot: 'Photos',
  tracker_install: 'Tracker install', tracker_removal: 'Tracker removal', registry_run: 'Registry run', recovery: 'Recovery', other: 'Job' };

/** The Live Activity for work (REQ-1191, REQ-1364): the one thing with a clock that needs this person now, most pressing first.
 *  Admin: a car late back or a handover within the hour, never all day (the owner, Dec 24, about the black box). Staff: a lead they
 *  claimed and have not contacted, their own next job, the next check-in or check-out, then their shift. Renter: an incident
 *  report, an offer about to expire, a payment to finish. Owner: a car that is out and when it is back. */
// Titles stay under 19 letters: a long clock beside them cut "Contact your renter lead" (Simulator, Dec 24).
function workOf(g: GlanceInput, rows: Row[]): GlanceWork | null {
  const now = Date.parse(g.now);
  const within = (iso: string, before: number, after: number) => Date.parse(iso) >= now - before && Date.parse(iso) <= now + after;
  const MIN = 60_000, HOUR = 60 * MIN;
  const f = g.live ?? null;
  const handover = (r: Row, path: string): GlanceWork => ({ kind: 'job', title: `${r.kind === 'pickup' ? 'Check-in' : 'Check-out'} ${r.booking_number}`, detail: `${shortCar(r.vehicle)}${r.late ? ' · late' : ''}`.trim(), until: r.at, path });
  if (g.roles.admin) {
    const late = rows.filter((r) => r.kind === 'return' && r.late && within(r.at, 12 * HOUR, 0));
    if (late.length) return { kind: 'late', title: late.length === 1 ? `Late back ${late[0]!.booking_number}` : `${late.length} cars late back`, detail: late.slice(0, 2).map((r) => shortCar(r.vehicle)).join(', '), until: late[0]!.at,
      path: late.length === 1 ? `/admin/bookings/${encodeURIComponent(late[0]!.booking_number)}` : '/admin/bookings?status=on_rent' };
    const next = rows.find((r) => within(r.at, 30 * MIN, HOUR));
    return next ? handover(next, `/admin/bookings/${encodeURIComponent(next.booking_number)}`) : null;
  }
  if (g.roles.staff) {
    if (f?.claim && within(f.claim.until, 0, 24 * HOUR)) return { kind: 'lead', title: `Your ${f.claim.owner ? 'owner' : 'renter'} lead`, detail: 'Contact them in time', until: f.claim.until, path: `/staff/sales-leads/${f.claim.id}` };
    if (f?.job) return { kind: 'job', title: JOB[f.job.kind] ?? 'Job', detail: `${f.job.booking_number ? `${f.job.booking_number} · ` : ''}${shortCar(f.job.vehicle)}${f.job.started ? ' · started' : ''}`, until: f.job.at, path: `/staff/field/jobs/${f.job.id}` };
    const next = rows.find((r) => within(r.at, 30 * MIN, 6 * HOUR));
    if (next) return handover(next, '/staff/today');
    if (f?.shift) {
      const over = Date.parse(f.shift.ends_at) <= now;
      return { kind: 'shift', title: over ? 'Clock out' : 'On shift', detail: over ? 'Your shift is over' : f.shift.jobs_left ? `${f.shift.jobs_left} ${f.shift.jobs_left === 1 ? 'job' : 'jobs'} left today` : 'No jobs left today', until: f.shift.ends_at, path: '/staff/field' };
    }
  }
  if (g.roles.renter) {
    // roadside help: the report clock until the report is in
    if (g.incident) {
      const due = Date.parse(g.incident.due_at);
      const open = Number.isFinite(due) && due > now;
      return { kind: 'help', title: `${g.incident.kind === 'breakdown' ? 'Breakdown' : 'Accident'} ${g.incident.number}`, detail: open ? 'Report and photos due' : 'Report overdue', until: open ? g.incident.due_at : null, path: '/account/incident' };
    }
    const book = (n: string, page: string) => `/account/bookings/${encodeURIComponent(n)}/${page}`;
    if (f?.offer && within(f.offer.until, 0, 24 * HOUR)) return { kind: 'offer', title: `Offer ${f.offer.number}`, detail: shortCar(f.offer.vehicle), until: f.offer.until, path: book(f.offer.number, 'offer') };
    if (f?.pay && within(f.pay.until, 0, 24 * HOUR)) return { kind: 'pay', title: `Payment ${f.pay.number}`, detail: shortCar(f.pay.vehicle), until: f.pay.until, path: book(f.pay.number, 'pay') };
  }
  const out = g.carsOut ?? [];
  if (g.roles.owner && out.length) {
    // the clock is the return, on its last day only: a rental can be weeks long
    const back = (g.ownerTrips ?? []).filter((t) => t.status === 'on_rent').map((t) => t.return_at).filter((x) => within(x, 0, LIVE_WINDOW_MS)).sort()[0] ?? null;
    return { kind: 'owner', title: back ? 'Car back soon' : out.length === 1 ? 'Your car is out' : `${out.length} of your cars are out`, detail: out.slice(0, 2).join(', '), until: back, path: '/owner' };
  }
  return null;
}

/** REQ-1191: what each Live Activity shows for a glance (null: none). The app (src/widgets/sync.ts) and the server's APNs update
 *  (server/live-activity-push.ts) both read it, so a push never says anything the app would not. `props` is what the activity's
 *  widget code reads; an empty `until` means no clock. */
export type LiveKind = 'trip' | 'work';
export function liveProps(v: GlanceView | null, kind: LiveKind): Record<string, string | boolean> | null {
  if (kind === 'trip') {
    const t = v?.trip;
    return t ? { car: t.car, label: t.label, until: t.until, number: t.number, pickup: /^pickup/i.test(t.label) } : null;
  }
  const w = v?.work;
  return w ? { kind: w.kind, title: w.title, detail: w.detail, until: w.until ?? '', path: w.path } : null;
}
