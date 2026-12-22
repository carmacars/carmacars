// The caller pop-up and renter notes (migration 0800): the shapes of the caller_live and renter_notes reads, and the words
// the pop-up shows. No imports, so the unit tests run it as is (model.test.ts).

export type Portal = 'admin' | 'va';
export interface CallerNote { id: string; body: string; at: string; author: string; role: 'admin' | 'cs' | 'sales' | 'fleet' | 'finance'; booking_number: string | null; from_call: boolean }
export interface CallerDeposit { required_cents: number; held_cents: number; how: string | null; state: 'held' | 'waived' | 'released' | 'failed' | 'none' | 'not_taken' | 'pending' }
export interface CallerBalance { owed_cents: number; rental_cents: number; charges_cents: number; overdue: boolean }
export interface CallerRequest { kind: 'booking' | 'change' | 'question' | 'task'; label: string; booking_number: string | null; at: string }
export interface CallerRenter {
  id: string; name: string; identity_status: string; is_blocked: boolean;
  booking: { number: string; status: string; car: string | null; pickup_at: string; return_at: string; active: boolean } | null;
  /** 7351 (REQ-1233): every open booking of the renter, then the latest (at most 6), each a link */
  bookings?: Array<{ number: string; status: string; car: string | null; pickup_at: string; return_at: string }>;
  balance: CallerBalance; deposit: CallerDeposit | null; requests: CallerRequest[]; notes: CallerNote[]; notes_count: number;
}
export interface LiveCall {
  id: string; thread_id: string; number: string; display: string; at: string; answered_at: string | null; ended_at: string | null; missed: boolean; live: boolean;
  kind: 'staff' | 'renter' | 'owner' | 'lead' | 'insurer' | 'unknown'; who: string; lead_id: string | null; owner_id: string | null; renter: CallerRenter | null;
  /** 7362 (REQ-1265): the insurance company (and adjuster) on the phone, with its active claims, the rates it authorized before and its profile entries */
  insurer?: InsurerCard | null;
  /** r35 (0970): fleet when the call is about a pickup, a return, a delivery or a car on rent (it rings for Fleet first) */
  lane?: 'fleet' | 'cs';
  /** r48 (2995): out is a call this person placed from the site (the browser phone); in, a call to the CarmaCars number */
  direction?: 'in' | 'out';
}
export interface InsurerClaim {
  booking_number: string; claim_number: string | null; renter: string; car: string | null; plate: string | null; pickup_at: string; return_at: string; stage: string; adjuster: string | null; mine: boolean;
  claim_status: string | null; claim_status_at: string | null; claim_status_note: string | null; authorized_daily_rate_cents: number | null; authorized_days: number | null;
  invoice_number: string | null; balance_cents: number | null; last_note: { body: string; at: string } | null;
}
export interface InsurerRateRow { class_code: string | null; class_label: string | null; lines: number; bookings: number; min_rate_cents: number; max_rate_cents: number; last_rate_cents: number; last_on: string | null }
export interface InsurerLogRow { id: string; kind: string; auto: boolean; body: string; at: string; booking_number: string | null; by: string | null; mine: boolean }
export interface InsurerCard {
  insurer: { id: string; name: string; claims_phone: string | null; billing_phone: string | null; claims_email: string | null; notes: string | null };
  adjuster: { id: string; name: string | null; email: string | null; phone: string | null; notes: string | null } | null;
  claims: InsurerClaim[]; rates: { adjuster: InsurerRateRow[]; insurer: InsurerRateRow[] }; log: InsurerLogRow[]; last_contact_at: string | null;
}
export interface CallerLive { at: string; calls: LiveCall[] }
export interface NotesRead { renter_id: string; notes: CallerNote[]; can_remove: boolean }

/** How often the portals ask while in use (lib/poll slows it to once a minute when idle, never in a hidden tab). r48 (2995):
 *  with the live topic of calls (staff:calls) the pop-up reads again within a second of a change; this is the safety net. */
export const CALLER_POLL_MS = 10_000;
export const CALLER_LIVE_POLL_MS = 60_000;
/** The calls a person closed are remembered (in this browser) for this long. */
export const DISMISS_KEEP_MS = 2 * 60 * 60_000;

export const money = (cents: number | null | undefined) =>
  `$${((cents ?? 0) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ROLE_WORDS: Record<CallerNote['role'], string> = { admin: 'Admin', cs: 'Customer service', sales: 'Sales', fleet: 'Fleet', finance: 'Finance' };

/** The calls to show: those not closed by this person, newest first. */
export function visibleCalls(calls: LiveCall[], dismissed: Record<string, number>): LiveCall[] {
  return calls.filter((c) => !(c.id in dismissed)).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** Closed calls older than the keep time are forgotten, so the stored list stays small. */
export function pruneDismissed(d: Record<string, number>, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(d)) if (typeof v === 'number' && now - v < DISMISS_KEEP_MS) out[k] = v;
  return out;
}

/** The headline: who is on the phone. */
export function callerTitle(c: LiveCall): string {
  if (c.kind === 'unknown') return 'Unknown caller';
  if (c.kind === 'renter' && c.renter) return c.renter.name;
  return c.who;
}
export const KIND_WORDS: Record<LiveCall['kind'], string> = { staff: 'Staff', renter: 'Renter', owner: 'Owner', lead: 'Lead', insurer: 'Insurance company', unknown: 'Not matched' };

/** The state of the call in a few words. */
export function callState(c: LiveCall): string {
  if (c.direction === 'out') return c.live ? 'Your call: on now' : 'Call ended';
  if (c.live) return c.answered_at ? 'On the phone now' : 'Ringing now';
  if (c.missed) return 'Missed call';
  return 'Call ended';
}

export function depositWords(d: CallerDeposit | null): string {
  if (!d) return 'No booking';
  switch (d.state) {
    case 'held': return `${money(d.held_cents)} held${d.how === 'card_hold' ? ' on the card' : ''}`;
    case 'waived': return 'Waived';
    case 'released': return 'Released';
    case 'failed': return `Not taken: the card was declined (${money(d.required_cents)} due)`;
    case 'none': return 'None needed';
    case 'pending': return `Pending: the car is out and ${money(d.required_cents)} is still owed`;
    default: return `Not taken yet (${money(d.required_cents)})`;
  }
}

export function balanceWords(b: CallerBalance): string {
  if (!b.owed_cents) return 'Nothing owed';
  return `${money(b.owed_cents)} owed${b.overdue ? ', overdue' : ''}`;
}

export function bookingWords(r: CallerRenter): string {
  const b = r.booking;
  if (!b) return 'No active or upcoming booking';
  return `${b.active ? 'On rent' : 'Next'}: ${b.number}${b.car ? `, ${b.car}` : ''}`;
}

/** The renter's full page in the person's portal. */
export function renterHref(portal: Portal, id: string): string {
  return portal === 'admin' ? `/admin/renters/${id}` : `/staff/renters?id=${encodeURIComponent(id)}`;
}
export function bookingHref(portal: Portal, n: string): string {
  return portal === 'admin' ? `/admin/bookings/${encodeURIComponent(n)}` : `/staff/bookings/${encodeURIComponent(n)}`;
}

/** REQ-1233: where the caller's name opens: a renter's page, a lead's page, an owner's page (null: no page to open). */
export function callerHref(portal: Portal, c: Pick<LiveCall, 'kind' | 'renter' | 'lead_id' | 'owner_id' | 'insurer'>): string | null {
  if (c.renter) return renterHref(portal, c.renter.id);
  if (c.lead_id) return portal === 'admin' ? `/admin/sales-leads/${encodeURIComponent(c.lead_id)}` : `/staff/sales-leads/${encodeURIComponent(c.lead_id)}`;
  if (c.insurer && portal === 'admin') return insurerHref(c.insurer.insurer.id);
  if (c.owner_id && portal === 'admin') return `/admin/owners/${encodeURIComponent(c.owner_id)}`;
  return null;
}
/** The status of a booking in the caller's words. */
export const bookingStatusWords = (s: string): string => ({ on_rent: 'On rent', confirmed: 'Confirmed', pending_payment: 'Waiting for payment', offered: 'Offer sent', requested: 'Request', returned: 'Returned', closed: 'Closed', no_show: 'No show', tentative: 'Tentative' } as Record<string, string>)[s] ?? s.replace(/_/g, ' ');

/** Why a note cannot be saved (null: it can). The database checks the same. */
export function noteProblem(body: string): string | null {
  const s = body.trim();
  if (!s) return 'Write the note';
  if (s.length > 4000) return 'Keep a note under 4,000 characters';
  return null;
}

// ---------------------------------------------------------------- the pop-up minimized (r43, migration 2720)
/** The call's timer: from the answer (the first ring before it) to the end, as 2:05 or 1:02:05. */
export function callTimer(c: Pick<LiveCall, 'at' | 'answered_at' | 'ended_at'>, now: number): string {
  const from = Date.parse(c.answered_at ?? c.at);
  const to = c.ended_at ? Date.parse(c.ended_at) : now;
  const s = Number.isFinite(from) && Number.isFinite(to) ? Math.max(0, Math.floor((to - from) / 1000)) : 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** The same for a screen reader: "2 minutes 5 seconds". */
export function callTimerWords(timer: string): string {
  const p = timer.split(':').map(Number);
  const [h, m, s] = p.length === 3 ? [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0] : [0, p[0] ?? 0, p[1] ?? 0];
  const w = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return [h ? w(h, 'hour') : '', h || m ? w(m, 'minute') : '', w(s, 'second')].filter(Boolean).join(' ');
}
/** The calls open as panels and the calls minimized to a chip (each in the order of visibleCalls). */
export function splitCalls(shown: LiveCall[], minimized: Record<string, number>): { open: LiveCall[]; chips: LiveCall[] } {
  return { open: shown.filter((c) => !(c.id in minimized)), chips: shown.filter((c) => c.id in minimized) };
}

// ---------------------------------------------------------------- the Call helper (r43, migration 2720)
export interface HelpSituation { code: string; title: string; steps: string[] }
export interface HelpFaq { code: string; q: string; a: string; keywords: string }
/** The call_helper read: the staff member's first name, the greeting for each kind of caller, the situations and the FAQ. */
export interface CallHelp { staff: string; can_edit: boolean; greetings: Record<string, string>; situations: HelpSituation[]; faq: HelpFaq[] }

/** The caller's first name when we know one (never a phone number). */
export function callerFirstName(c: LiveCall): string | null {
  if (c.kind === 'unknown') return null;
  // an insurance company is not a first name: the adjuster's, when the number is theirs
  if (c.kind === 'insurer') return c.insurer?.adjuster?.name?.trim().split(/\s+/)[0] || null;
  const name = (c.kind === 'renter' && c.renter ? c.renter.name : c.who).trim();
  if (!name || !/\p{L}/u.test(name) || name === c.display) return null;
  return name.split(/\s+/)[0] ?? null;
}
/** Which greeting fits the caller: a renter with a booking, a renter, a lead, an owner, a staff member, or unknown. */
export function greetingKey(c: LiveCall): string {
  if (!callerFirstName(c)) return 'unknown';
  if (c.kind === 'renter') return c.renter?.booking ? 'renter_booking' : 'renter';
  return c.kind;
}
const FALLBACK_GREETING = 'Thank you for calling CarmaCars, this is {staff}, how can I help?';
/** The greeting to read out, with the names filled in. A greeting that is off, or one whose words we cannot fill, falls
 *  back to the one for a caller we do not know. */
export function greetingFor(c: LiveCall, h: Pick<CallHelp, 'staff' | 'greetings'>): string {
  const words: Record<string, string | null | undefined> = { staff: h.staff, caller: callerFirstName(c), booking: c.renter?.booking?.number, car: c.renter?.booking?.car };
  const fill = (t: string) => t.replace(/\{(staff|caller|booking|car)\}/g, (all, k: string) => words[k] || all);
  const first = fill(h.greetings[greetingKey(c)] ?? '');
  if (first && !/\{[a-z_]+\}/.test(first)) return first;
  return fill(h.greetings.unknown ?? FALLBACK_GREETING).replace(/\{[a-z_]+\}/g, '').replace(/\s{2,}/g, ' ').trim();
}

// The pages a step may link to: the first part of the path under /admin and under /staff (model.test.ts checks each is a
// real folder of the app). A link written for one portal's page is sent to the other portal's page of the same job.
export const HELP_PAGES: Record<Portal, ReadonlySet<string>> = {
  admin: new Set(['offers', 'requests', 'bookings', 'renters', 'owners', 'leads', 'tasks', 'unanswered', 'messages', 'calendar', 'money', 'tolls', 'maintenance', 'visitors',
    'applications', 'hiring', 'damages', 'incidents', 'settings', 'vehicles', 'guide', 'sales-leads', 'deposit-reviews', 'referral-partners', 'owner-forms', 'owner-money', 'reviews']),
  va: new Set(['offers', 'requests', 'bookings', 'renters', 'owners', 'leads', 'tasks', 'unanswered', 'messages', 'calendar', 'money', 'tolls', 'maintenance', 'visitors',
    'quotes', 'card-coverage', 'today', 'cars', 'fleet', 'guide', 'sales-leads', 'deposit-reviews', 'referral-partners', 'owner-forms', 'owner-money', 'reviews', 'owner-leads', 'addons'])
};
const SAME_JOB: Record<Portal, Record<string, string>> = {
  admin: { '/quotes/new': '/offers/new', '/card-coverage': '/settings/card-coverage', '/owner-leads': '/sales-leads?type=owner', '/cars': '/vehicles', '/today': '/tasks' },
  va: { '/vehicles': '/cars', '/settings/card-coverage': '/card-coverage' }
};
/** Where a helper link goes in this portal: its page, an https address as written, or null when this portal has no such
 *  page (the words are then shown without a link). */
export function helperHref(portal: Portal, target: string): string | null {
  if (/^https:\/\/[^\s]+$/.test(target)) return target;
  if (!/^\/[a-z0-9][a-z0-9/_?=&-]*$/.test(target)) return null;
  const path = SAME_JOB[portal][target] ?? target;
  const first = path.slice(1).split(/[/?]/)[0] ?? '';
  if (!HELP_PAGES[portal].has(first)) return null;
  return `${portal === 'admin' ? '/admin' : '/staff'}${path}`;
}
export type HelpPart = { text: string; href?: string; outside?: boolean };
/** A step or an answer as words and links: [Bookings](/bookings) becomes a link to the reader's own portal. */
export function helpParts(portal: Portal, text: string): HelpPart[] {
  const out: HelpPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const href = helperHref(portal, m[2]!);
    out.push(href ? { text: m[1]!, href, ...(href.startsWith('https://') ? { outside: true } : {}) } : { text: m[1]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
/** The quick answers that match what was typed: every word, in the question, the answer or the search words (any case);
 *  a match in the question first. Nothing typed: nothing. */
export function faqSearch(faq: HelpFaq[], q: string, max = 5): HelpFaq[] {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  if (!words.length) return [];
  const plain = (s: string) => s.toLowerCase().replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return faq.map((f, i) => {
    const title = plain(f.q), all = `${title} ${plain(f.a)} ${f.keywords.toLowerCase()}`;
    return { f, i, hit: words.every((w) => all.includes(w)), inTitle: words.filter((w) => title.includes(w)).length };
  }).filter((x) => x.hit).sort((a, b) => b.inTitle - a.inTitle || a.i - b.i).slice(0, max).map((x) => x.f);
}

// ---------------------------------------------------------------- an insurance company on the phone (7362, REQ-1265)
/** The claim's page in the person's portal. */
export function claimHref(portal: Portal, n: string): string {
  return `${portal === 'admin' ? '/admin' : '/staff'}/insurance-replacements/${encodeURIComponent(n)}`;
}
/** The insurer's page (rates, adjusters, profile entries): Admins only. */
export function insurerHref(id: string): string { return `/admin/insurers/${encodeURIComponent(id)}`; }
export const claimMoney = (cents: number | null | undefined) => (cents == null ? '' : money(cents));
const STATUS_WORDS: Record<string, string> = { call_back: 'Call back needed', email_sent: 'Email sent', negotiating: 'Still negotiating', cheque_mailed: 'Cheque mailed', paid: 'Paid' };
/** Where a claim stands, as one line: the status staff set, else the stage of the rental. */
export function claimStanding(c: Pick<InsurerClaim, 'claim_status' | 'claim_status_note' | 'stage'>): string {
  const st = c.claim_status ? STATUS_WORDS[c.claim_status] : null;
  return st ? `${st}${c.claim_status_note ? `: ${c.claim_status_note}` : ''}` : c.stage.replace(/_/g, ' ');
}
/** The claims to show first: the adjuster on the phone's own, then the rest, each group newest pickup first (the database sends them so). */
export function claimGroups(claims: InsurerClaim[]): { mine: InsurerClaim[]; others: InsurerClaim[] } {
  return { mine: claims.filter((c) => c.mine), others: claims.filter((c) => !c.mine) };
}
/** A rate row as words: "SUV: last $75.00 a day (lowest $70.00, highest $80.00), 3 rentals". */
export function rateRowWords(r: InsurerRateRow): string {
  const range = r.min_rate_cents === r.max_rate_cents ? '' : ` (lowest ${money(r.min_rate_cents)}, highest ${money(r.max_rate_cents)})`;
  return `${r.class_label ?? r.class_code ?? 'Class not recorded'}: last ${money(r.last_rate_cents)} a day${range}, ${r.bookings} rental${r.bookings === 1 ? '' : 's'}`;
}
