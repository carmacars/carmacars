// REQ-1123 (Abbas Dec 12 20:51Z: "make sure all iphone features are being tapped into", "And widgets and what not r being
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
export interface GlanceWork { kind: 'job' | 'owner' | 'help'; title: string; detail: string; until: string | null; path: string }
export interface GlanceView { at: string; cards: GlanceCard[]; /** a trip whose pickup or return is within a day, or any rental in progress until its return: the Live Activity */ trip: GlanceTrip | null; work: GlanceWork | null }

export interface GlanceInput {
  now: string;
  roles: { admin: boolean; staff: boolean; owner: boolean; renter: boolean };
  need: number | null;
  handovers: Array<{ booking_number: string; kind: 'pickup' | 'return'; at: string; vehicle: string; late: boolean }> | null;
  trip: { number: string; car: string; label: string; until: string } | null;
  earned: { cents: number | null; final: boolean } | null;
  /** REQ-1191: the owner's cars that are out now (names only) */
  carsOut?: string[] | null;
  /** REQ-1191: a renter's open accident or breakdown with the written report still owed (number and deadline only) */
  incident?: { number: string; kind: string; due_at: string } | null;
}

type Row = NonNullable<GlanceInput['handovers']>[number];
const LIVE_WINDOW_MS = 24 * 3600_000;
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' });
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
  const future = !!t && Date.parse(t.until) >= Date.parse(g.now);
  const soon = future && (Math.abs(Date.parse(t!.until) - Date.parse(g.now)) <= LIVE_WINDOW_MS || /^return/i.test(t!.label));
  return { at: g.now, cards, trip: soon && t ? { ...t, path: `/account/bookings/${encodeURIComponent(t.number)}` } : null, work: workOf(g, rows) };
}

/** The Live Activity for work: the next check-in or check-out within 6 hours (staff), else an owner's car that is out now. A lock screen shows a booking number and a car only. */
function workOf(g: GlanceInput, rows: Row[]): GlanceWork | null {
  const now = Date.parse(g.now);
  const next = rows.find((r) => Date.parse(r.at) >= now - 30 * 60_000 && Date.parse(r.at) <= now + 6 * 3600_000);
  if (next && (g.roles.staff || g.roles.admin)) {
    return { kind: 'job', title: `${next.kind === 'pickup' ? 'Check-in' : 'Check-out'} ${next.booking_number}`, detail: `${next.vehicle}${next.late ? ' · late' : ''}`.trim(), until: next.at, path: g.roles.admin ? '/admin' : '/staff/today' };
  }
  // REQ-1191: roadside help: a renter with an accident or breakdown open sees the report clock until the report is in
  if (g.roles.renter && g.incident) {
    const due = Date.parse(g.incident.due_at);
    const open = Number.isFinite(due) && due > now;
    return { kind: 'help', title: `${g.incident.kind === 'breakdown' ? 'Breakdown' : 'Accident'} ${g.incident.number}`, detail: open ? 'Report and photos due' : 'Report overdue', until: open ? g.incident.due_at : null, path: '/account/incident' };
  }
  const out = g.carsOut ?? [];
  if (g.roles.owner && out.length) return { kind: 'owner', title: out.length === 1 ? 'Your car is out' : `${out.length} of your cars are out`, detail: out.slice(0, 2).join(', '), until: null, path: '/owner' };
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
