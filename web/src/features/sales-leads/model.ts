// The Sales lead list (migration 0950): what the database gives (sales_leads, sales_lead, sales_dashboard) and what a
// screen makes of it. Pure, so the unit tests cover it; the screens are LeadList.tsx, LeadPage.tsx and SalesDashboard.tsx.

import { stop } from '../../lib/clock.ts';
import type { SortKey } from '../../lib/sort.ts';

export type LeadType = 'renter' | 'owner' | 'partner';
export type Outcome = 'contacted' | 'call_booked' | 'applied' | 'won' | 'lost';
export interface LeadClaim { by: string; name: string; since: string; until: string; cap: string; mine: boolean }
/** 2320: a customer service or fleet person handling the lead on a call, for a while; `locked` is true for the person who may not work it meanwhile (Sales) */
export interface LeadHold { by: string; name: string; first_name: string; role: 'cs' | 'fleet'; role_label: string; since: string; until: string; mine: boolean; locked: boolean }
/** 7556: one reason a lead is hot; `since` is set when the words hold a time */
export interface HeatReason { code: string; label: string; since?: string }
export interface LeadRow {
  id: string; type: LeadType; source: string; source_key: string; kind: string; name: string | null; phone: string | null; email: string | null;
  excerpt: string; vehicle: string | null; /** 7666 (REQ-1356): its car for the car filter (server/lead-cars.ts) */ car_ref?: string; /** 7666: whose cars fit what the lead asks for */ fits?: string | null; created_at: string; status: string; outcome: Outcome | null; outcome_reason: string | null;
  assigned_to: string | null; assigned_name: string | null; claim: LeadClaim | null; /** 2320 */ hold?: LeadHold | null; /** 7556 (REQ-1337): app.lead_heat, the order of Hottest first */ priority: number; hot: boolean;
  /** 7556: on the site or in the chat right now */ live?: boolean; /** 7556: why it is hot, the strongest first */ reasons?: HeatReason[]; value_cents: number | null;
  first_contact_at: string | null; handled_at: string | null; new: boolean;
  /** 2411: the assignment is an Admin's (bulk Assign to): it does not run out and nobody else claims it */ admin_assigned?: boolean;
  /** 5770 (REQ-562): the viewer must claim the lead before Call, Text and Email */ claim_first?: boolean;
  /** 6400 (REQ-869): the viewer must try a call before Text and Email */ call_first?: boolean;
  /** 2870: for an Admin, who an Admin showed the full phone to (Sales see numbers masked) */ phone_unlocks?: PhoneUnlock[];
  /** 2870: the viewer sees this lead's phone in full because an Admin showed it */ phone_unlocked?: boolean;
  /** 2870: a salesperson asked an Admin to show the number and it is still waiting */ phone_ask_open?: boolean;
  /** 3230: where the person came from (the first visit), null when nothing was kept */ traffic?: LeadTraffic | null;
  /** 3230: other open or closed leads of the same person the viewer can open */ dups?: number;
  /** 3230: this lead was merged into another one */ merged_into?: string | null;
  /** 3230: how many duplicates were merged into this lead */ merged_count?: number;
}
/** 3230: the source of a lead: the channel in plain words, the referring page, the first landing page, the campaign, the
 *  search terms (from a campaign tag or the referring search page) and, for a search visit without them, the landing
 *  page's top Search Console queries. */
export interface LeadTraffic { channel: string; label: string; group: 'ai' | 'search' | 'ads' | 'direct' | 'other'; referrer: string | null; landing: string | null; last_landing: string | null;
  first_at: string | null; campaign: string | null; click: string | null; terms: string | null; terms_from: 'campaign' | 'referrer' | null; queries: Array<{ query: string; clicks: number; impressions: number }> }
/** 3230: another lead of the same person */
export interface LeadDuplicate { id: string; name: string | null; email: string | null; phone: string | null; source: string; created_at: string; status: string; outcome: Outcome | null; handled: boolean; excerpt: string; why: string; older: boolean }
/** 3230: a duplicate that was merged into this lead: what it said */
export interface MergedLead { id: string; received_at: string; source: string; kind: string; name?: string; email?: string; phone?: string; message?: string; form?: Record<string, string>; source_url?: string; merged_at: string; auto?: boolean }
const CLICK_LABEL: Record<string, string> = { gclid: 'Google Ads click', gbraid: 'Google Ads click (app)', wbraid: 'Google Ads click (web)', msclkid: 'Microsoft Ads click', fbclid: 'Facebook click', ttclid: 'TikTok click' };
/** The source card's rows, in plain words; a row is left out when its fact is not known. */
export function trafficRows(t: LeadTraffic): Array<[string, string]> {
  const rows: Array<[string, string]> = [['Came from', t.label + (t.click && CLICK_LABEL[t.click] ? ` (${CLICK_LABEL[t.click]})` : '')]];
  if (t.terms) rows.push(['Search terms', `${t.terms} (${t.terms_from === 'campaign' ? 'from the ad or campaign link' : 'from the search page they came from'})`]);
  if (t.landing) rows.push(['First page they opened', t.landing]);
  if (t.last_landing) rows.push(['Page of the latest visit', t.last_landing]);
  if (t.referrer) rows.push(['Referring page', t.referrer]);
  if (t.campaign) rows.push(['Campaign', t.campaign]);
  return rows;
}
/** The short badge of the lead cards: "ChatGPT", "Google search · kill switch for car". */
export const trafficBadge = (t: LeadTraffic) => t.label + (t.terms ? ` · ${t.terms}` : '');
/** 2870: one salesperson an Admin showed a lead's phone to */
export interface PhoneUnlock { to: string; name: string; at: string; by: string; reason: string | null }
export interface Person { id: string; name: string }
export interface LeadList { rows: LeadRow[]; count: number; sources: Array<{ source: string; n: number }>; mine_active: number; max_active: number; admin: boolean; people: Person[];
  /** 7666 (REQ-1356): the car of every lead of the list, also of the other pages */ car_refs?: string[]; /** 7666: the leads the chosen car leaves */ car_ids?: string[];
  /** 2411: who an Admin can assign leads to (active, onboarded Sales) */ assignees?: Person[];
  /** 1152: the pacing and the person's cap */ next_claim_at?: string | null; claim_cooldown_minutes?: number; paced?: boolean; cap?: LeadCap }
export interface OwnerStep { asked_at?: string; at?: string; place?: string; method?: string; entered_at?: string;
  /** REQ-787 (6040): the meeting booked in Meetings, its call type, its cancel, the booking page emailed */ meeting_id?: string; mode?: 'video' | 'phone'; cancelled_at?: string; link_sent_at?: string }
export type OwnerSteps = Partial<Record<'meeting' | 'dropoff' | 'transfer', OwnerStep>>;
export const TRANSFER_METHODS: Array<[string, string]> = [['transfer', 'Transfer to us'], ['co_registrant', 'Co-registrant'], ['lease_existing_corporation', 'Lease through their corporation'], ['lease_new_owner_corporation', 'Lease through a new corporation']];
export interface LeadDetail extends LeadRow {
  message: string | null; source_url: string | null; owner_id: string | null; pipeline_stage: string | null; form: Record<string, string>; chat_id: string | null;
  transcript: Array<{ at: string; from: string; text: string }>; calls: Array<{ at: string; kind: string; direction: string; missed: boolean; text: string | null }>;
  contacts: Array<{ at: string; channel: string; note: string | null; by: string }>;
  history: Array<{ at: string; action: string; who: string; by: string | null; note: string | null }>;
  outcome_by: string | null; outcome_at: string | null; won_booking: string | null; admin: boolean; people: Person[];
  /** 2330: who helped (customer service, Fleet, Finance...), no money */ helped_by?: Array<{ id: string; name: string; what: string[] }>;
  /** 2870: for an Admin, the Sales people the phone can be shown to */ phone_people?: Person[];
  /** 5772 (REQ-692) */ owner_steps?: OwnerSteps;
  /** 7450 (REQ-1299): when somebody calls this lead back */ follow_up?: { due_at: string; note: string | null; by: string; mine: boolean } | null;
  /** 3230 */ duplicates?: LeadDuplicate[]; merged?: MergedLead[];
}
export interface Figures { claimed: number; won: number; close_rate: number; contacted_pct: number; first_contact_minutes: number | null; expired: number }
/** 1152: a person's cap of open leads: the base, plus one for every per_wins won in 30 days, up to max */
export interface LeadCap { cap: number; wins: number; base: number; per_wins: number; max: number; wins_to_next: number | null }
export interface TeamRow extends Figures { id: string; name: string; active: number; rank: number; /** 1152 */ cap?: LeadCap }
/** my_call_minutes for an Admin: each person who called with the site's Call button in the last 40 days, with this month's connected minutes */
export type CallTeam = Array<{ user_id: string; name: string | null; month: number }>;
/** 7450 (REQ-1299): a lead this person said they call back, soonest first */
export interface FollowUp { lead: string; name: string; due_at: string; due: boolean; note: string | null }
export interface Dashboard { today: Figures; week: Figures; month: Figures; period: 'today' | 'week' | 'month'; team: TeamRow[] | null; active: number; max_active: number; open_pool: number;
  /** 7450 */ follow_ups?: FollowUp[]; /** 7450: false until onboarding and the academy are done: no lead shows */ leads_open?: boolean }
export interface LeadSettings { claim_minutes: Record<LeadType, number>; extend_max_minutes: number; max_active: number; hot_hours: number; /** 7556 */ hot_recent_minutes?: number; hot_alert_minutes?: number; updated_at: string; updated_by: string | null; /** 1152 */ claim_cooldown_minutes?: number; /** 2320: empty is the Sales claim window */ lead_cs_hold_minutes?: number | null; lead_cap_base?: number; lead_cap_per_wins?: number; lead_cap_max?: number }

export const TYPE_LABEL: Record<LeadType, string> = { renter: 'Renter', owner: 'Owner', partner: 'Partner' };
export const OUTCOME_LABEL: Record<Outcome, string> = { contacted: 'Contacted', call_booked: 'Call booked', applied: 'Applied', won: 'Won', lost: 'Lost' };
export const OUTCOMES = Object.keys(OUTCOME_LABEL) as Outcome[];
export const STATUS_CHIPS: Array<[string, string]> = [['', 'Open'], ['new', 'New'], ['unclaimed', 'Not claimed'], ['claimed', 'Claimed'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost'], ['handled', 'Handled'], ['all', 'All']];
export const HISTORY_LABEL: Record<string, string> = { claim: 'Claimed', extend: 'Claim extended', unclaim: 'Unclaimed', expire: 'Claim ran out', reassign: 'Reassigned to', release: 'Claim released', return: 'Returned to', hold: 'Handling a call:', hold_extend: 'Another call handled by', hold_end: 'Hold ended for', assign: 'Assigned by an Admin to' };
export const CHANNEL_LABEL: Record<string, string> = { call: 'Call', text: 'Text', email: 'Email', note: 'Note' };

const time = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(/\s?([ap])\.?m\.?/i, ' $1m').toLowerCase();

/** "12 min ago", "3 h ago", "2 days ago": how old a lead is, in words. */
export function age(iso: string, now: number = Date.now()): string {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** 7556 (REQ-1337): why a lead is hot, at most three reasons. The database wrote the words (app.lead_heat); with `now` their time moves on
 *  between two reads, by the same steps (app.heat_span). A cold lead's own age is on the card already. */
export function heatWords(r: { hot: boolean; reasons?: HeatReason[] }, now?: number): string {
  const span = (since: string) => {
    const m = Math.max(1, Math.floor((now! - new Date(since).getTime()) / 60000));
    return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
  };
  return (r.reasons ?? []).filter((x) => r.hot || x.code !== 'came_in').slice(0, 3)
    .map((x) => (now && x.since ? x.label.replace(/\d+ (min|h|days)\b/, span(x.since)) : x.label)).join(' · ');
}

/** What the claim line says to this person, and whether they may act on the lead now. */
export function claimWords(c: LeadClaim | null, now: number = Date.now()): { text: string | null; mine: boolean; locked: boolean } {
  if (!c || new Date(c.until).getTime() <= now) return { text: null, mine: false, locked: false };
  const left = Math.max(1, Math.ceil((new Date(c.until).getTime() - now) / 60000));
  if (c.mine) return { text: `Yours until ${time(c.until)} (${left} min). Each call, text, email, note or visit to this page adds time.`, mine: true, locked: false };
  return { text: `${c.name} is on it until ${time(c.until)}`, mine: false, locked: true };
}

/** 2320: what the hold line says to this person, and whether they may work the lead meanwhile. Sales read
 *  "Being handled by Sam (Customer service) until 10:10 am"; the holder reads that the lead is theirs. */
export function holdWords(h: LeadHold | null | undefined, now: number = Date.now()): { text: string | null; mine: boolean; locked: boolean } {
  if (!h || new Date(h.until).getTime() <= now) return { text: null, mine: false, locked: false };
  if (h.mine) return { text: `You are handling this lead until ${stop(time(h.until))} Each call you handle adds time.`, mine: true, locked: false };
  return { text: `Being handled by ${h.first_name} (${h.role_label}) until ${time(h.until)}`, mine: false, locked: h.locked };
}

/** 7450 (REQ-1299): how a call went, and the follow-up each result starts with (the person can choose another). */
export type CallResult = 'answered' | 'no_answer' | 'left_message' | 'wrong_number' | 'not_interested';
export const CALL_RESULTS: Array<[CallResult, string]> = [['answered', 'Answered'], ['no_answer', 'No answer'], ['left_message', 'Left a message'], ['wrong_number', 'Wrong number'], ['not_interested', 'Not interested']];
export type FollowUpKey = 'none' | '3h' | 'tomorrow' | '3d' | 'pick';
export const FOLLOW_UPS: Array<[FollowUpKey, string]> = [['none', 'No follow-up'], ['3h', 'In 3 hours'], ['tomorrow', 'Tomorrow 10 a.m.'], ['3d', 'In 3 days'], ['pick', 'Pick a time']];
export const followUpFor = (r: CallResult): FollowUpKey => (r === 'no_answer' ? '3h' : r === 'left_message' ? 'tomorrow' : 'none');
/** The follow-up's time as an instant; days are Toronto days at 10 a.m. null: none (or no time picked yet). */
export function followUpAt(k: FollowUpKey, picked: string | null, now: number = Date.now()): string | null {
  if (k === 'none') return null;
  if (k === 'pick') return picked;
  if (k === '3h') return new Date(now + 3 * 3_600_000).toISOString();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(now)).map((x) => [x.type, Number(x.value)]));
  const at = new Date(Date.UTC(p.year!, p.month! - 1, p.day! + (k === '3d' ? 3 : 1), 14));   // 10 a.m. in summer, 9 a.m. in winter
  const hour = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(at));
  return new Date(at.getTime() + (10 - hour) * 3_600_000).toISOString();
}

/** The lead's state in a word for its badge. */
export function stateOf(r: Pick<LeadRow, 'outcome' | 'handled_at' | 'status' | 'new'>): string {
  if (r.outcome === 'won') return 'Won';
  if (r.outcome === 'lost' || r.status === 'closed') return 'Lost';
  if (r.handled_at) return 'Handled';
  if (r.outcome) return OUTCOME_LABEL[r.outcome];
  return r.new ? 'New' : 'Open';
}

/** tel:, sms: and mailto: links, or null when the lead has no such contact. */
/** 0970: a number masked for Sales ("(647) •••-••00") */
export const phoneMasked = (p: string | null | undefined): boolean => Boolean(p && p.includes('\u2022'));
/** 2870: who the Admin's Show the phone goes to by default: the lead's salesperson, else the person holding its claim */
export function phoneOwner(r: Pick<LeadRow, 'assigned_to' | 'assigned_name' | 'claim'>): { id: string; name: string } | null {
  if (r.assigned_to) return { id: r.assigned_to, name: r.assigned_name ?? 'the salesperson' };
  return r.claim ? { id: r.claim.by, name: r.claim.name } : null;
}

export function contactLinks(r: Pick<LeadRow, 'phone' | 'email'>): { call: string | null; text: string | null; email: string | null } {
  const digits = (r.phone ?? '').replace(/[^\d+]/g, '');
  return { call: digits ? `tel:${digits}` : null, text: digits ? `sms:${digits}` : null, email: r.email ? `mailto:${r.email}` : null };
}

/** The sorts of the lead list (ordered in SQL), newest first by default (REQ-1336). */
export const LEAD_SORTS: SortKey[] = ['newest', 'priority', 'oldest'];

/** The list's query for the database from the page's search parameters (only known values pass). */
export function listQuery(sp: Record<string, string | undefined>, fixedType?: LeadType): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  const type = fixedType ?? sp.type;
  if (type && ['renter', 'owner', 'partner'].includes(type)) q.type = type;
  if (sp.source) q.source = sp.source.slice(0, 80);
  if (sp.status && STATUS_CHIPS.some(([v]) => v === sp.status)) q.status = sp.status;
  if (sp.age && /^\d{1,3}$/.test(sp.age)) q.age = Number(sp.age);
  if (sp.assigned && /^(none|[0-9a-f-]{36})$/.test(sp.assigned)) q.assigned = sp.assigned;
  if (sp.mine === '1') q.mine = true;
  if (sp.q) q.q = sp.q.slice(0, 100);
  if (sp.sort && ['priority', 'newest', 'oldest'].includes(sp.sort)) q.sort = sp.sort;
  if (sp.page && /^\d{1,3}$/.test(sp.page)) q.offset = (Number(sp.page) - 1) * 50;
  q.limit = 50;
  return q;
}

/** "33%" or a dash when nothing was claimed. */
export const pct = (n: number, claimed: number) => (claimed ? `${n}%` : '-');
/** "4 min" for the time to first contact, or a dash. */
export const minutes = (m: number | null) => (m === null || m === undefined ? '-' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** The lead's own page on this portal. */
export const leadHref = (base: string, id: string) => `${base}/${id}`;

/** The two limits on claiming in words (1152): "you hold 1 of 3 (2 more wins for a 4th) · next claim in 4:05" (an Admin is not
 *  paced or capped). */
export function claimPaceWords(p: { held: number; max: number; nextAt: string | null; cooldown: number; paced: boolean; winsToNext?: number | null }, nowMs: number): string {
  if (!p.paced) return `you hold ${p.held}`;
  const left = p.nextAt ? Math.max(0, Math.ceil((Date.parse(p.nextAt) - nowMs) / 1000)) : 0;
  const pace = left > 0 ? `next claim in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : p.cooldown > 0 ? `one claim every ${p.cooldown} min` : '';
  const cap = p.held >= p.max ? ' (the most: close or unclaim one to take another)' : '';
  const grow = p.winsToNext ? ` · ${p.winsToNext} more win${p.winsToNext === 1 ? '' : 's'} for one more` : '';
  return [`you hold ${p.held} of ${p.max}${cap}${grow}`, pace].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- 2411: the person behind the lead, bulk assignment

/** One thing the person did with us (app.person_signals), newest first. */
export interface Signal { at: string; type: string; title: string; detail: string | null; dir: 'in' | 'out' | null }
export interface ContextBooking { number: string; car: string | null; status: string; pickup_at: string; return_at: string; total_cents: number | null; open_cents: number | null; upcoming: boolean }
/** read lead_context {lead}: the whole person behind the lead. `full` false: staff outside the renter's window who do not
 *  have the lead (contact, account and counts only). Never a licence number, a card or a date of birth. */
export interface LeadContext {
  lead_id: string; full: boolean; admin: boolean; why_limited: string | null; renter_id: string | null;
  contact: { name: string | null; preferred_name: string | null; email: string | null; phone: string | null; city: string | null };
  account: { renter: boolean; has_sign_in: boolean; email_confirmed: boolean; identity_status: string | null; licence_verified: boolean; blocked: boolean; since: string | null };
  roles: string[]; counts: { bookings: number; leads: number };
  intent: { score: number; label: string; reasons?: Array<{ label: string; points: number }> } | null;
  bookings?: ContextBooking[];
  balance?: { owed_cents: number; rental_cents: number; charges_cents: number; overdue: boolean } | null;
  deposit?: { required_cents: number; held_cents: number; how: string | null; state: string } | null;
  requests?: Array<{ kind: string; label: string; booking_number: string | null; at: string }>;
  offers?: Array<{ booking: string; version: number; status: string; sent_at: string | null; expires_at: string | null; total_cents: number | null; car: string | null; by: string | null }>;
  leads?: Array<{ id: string; at: string; source: string; status: string; outcome: string | null; handled: boolean; excerpt: string | null; this: boolean }>;
  activity?: Array<{ at: string; type: string; title: string; body: string | null; by: string | null }>;
  notes?: Array<{ id: string; body: string; at: string; author: string; role: string; booking_number: string | null }>;
  staff_note?: string | null;
  reviews?: Array<{ at: string; rating: number; title: string | null; body: string | null; status: string; booking: string | null }>;
  incidents?: Array<{ number: string; kind: string; status: string; at: string; booking: string; claims: Array<{ number: string; status: string }> }>;
  handled_by?: Array<{ id: string; name: string; what: string[] }>;
  behaviour?: Record<string, number | boolean | string | null>;
  signals?: Signal[];
}

export const DEPOSIT_WORDS: Record<string, string> = { held: 'Held', waived: 'Waived', released: 'Released', failed: 'Failed', none: 'None needed', not_taken: 'Not taken yet', pending: 'Pending (the car is out, still owed)' };
const SIGNAL_GROUP: Record<string, 'talk' | 'site' | 'money' | 'lead'> = {
  call: 'talk', text: 'talk', whatsapp: 'talk', messenger: 'talk', instagram: 'talk', chat: 'talk', email: 'talk',
  visit: 'site', car_view: 'site', quote_seen: 'site', offer_viewed: 'site', pay_viewed: 'site', change_viewed: 'site', email_link_opened: 'site', request_submitted: 'site',
  booking: 'money', rented: 'money', cancelled: 'money', review: 'money', lead: 'lead' };
/** Which group a signal belongs to (the timeline's filter chips): talk (calls, texts, WhatsApp, chat, email), site (visits and
 *  what they looked at), money (bookings, rentals, cancellations, reviews), lead. Unknown types are 'site'. */
export const signalGroup = (type: string) => SIGNAL_GROUP[type] ?? 'site';

/** The person in one line: "Known renter · 2 bookings · licence verified · 3 leads". */
export function contextLine(c: Pick<LeadContext, 'account' | 'counts'>): string {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  return [c.account.renter ? (c.account.has_sign_in ? 'Has an account' : 'Known renter') : 'Not a renter yet',
    n(c.counts.bookings, 'booking'), c.account.renter ? (c.account.licence_verified ? 'licence verified' : 'licence not verified') : null,
    c.account.blocked ? 'blocked' : null, n(c.counts.leads, 'lead')].filter(Boolean).join(' · ');
}

/** The money owed in words, or null when nothing is owed. */
export function owedWords(b: LeadContext['balance'], fmt: (cents: number) => string): string | null {
  if (!b || !b.owed_cents) return null;
  const parts = [b.rental_cents ? `${fmt(b.rental_cents)} rental` : null, b.charges_cents ? `${fmt(b.charges_cents)} charges after a rental` : null].filter(Boolean);
  return `${fmt(b.owed_cents)} owed${parts.length ? ` (${parts.join(', ')})` : ''}${b.overdue ? ', overdue' : ''}`;
}

/** The result of a bulk assignment, bulk return or preview, as the Admin reads it. */
export interface BulkResult { matched: number; changed?: number; unchanged?: number; left?: number; cap: number; preview?: boolean; to_name?: string | null; pool?: boolean }
export function bulkWords(r: BulkResult): string {
  const n = (k: number) => `${k} lead${k === 1 ? '' : 's'}`;
  if (r.preview) return r.matched ? `${n(r.matched)} match.${r.matched > r.cap ? ` ${r.cap} go each time you press; press again for the rest.` : ''}` : 'No open lead matches.';
  const done = r.pool ? `${n(r.changed ?? 0)} back in the pool` : `${n(r.changed ?? 0)} assigned to ${r.to_name ?? 'them'}`;
  return [`${done}.`, r.unchanged ? `${n(r.unchanged)} already ${r.unchanged === 1 ? 'was' : 'were'}.` : null, r.left ? `${n(r.left)} left: press again.` : null].filter(Boolean).join(' ');
}

/** The filter of a bulk assignment: the list's own filters (status, type, source, age, assigned, words), never the page or sort. */
export function bulkFilter(sp: Record<string, string | undefined>, fixedType?: LeadType): Record<string, unknown> {
  const f = listQuery(sp, fixedType);
  for (const k of ['offset', 'limit', 'sort', 'mine']) delete f[k];
  return f;
}
/** The one press: every open lead nobody has (no assignee, no claim, no hold) that came in before today. */
export const BEFORE_TODAY_FILTER = { before_today: true, assigned: 'none', status: 'unclaimed' } as const;

/** REQ-152 (Nov 28): where a merged lead page now opens: All leads at `base`, with the lead type chip when given and the old
 *  filters kept (the old page's own `view` and `tab` dropped). */
export function movedLeads(base: string, sp: Record<string, string | string[] | undefined>, type?: LeadType): string {
  const q = new URLSearchParams();
  if (type) q.set('type', type);
  for (const [k, v] of Object.entries(sp)) {
    if (k === 'view' || k === 'tab' || (type && k === 'type') || v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
  }
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

/** The form that assigns ticked leads in bulk: the server list ties its tick boxes to it by this id. */
export const BULK_FORM = 'sl-bulk';
