// Live chat (migration 0060): the AI assistant. One visitor message in, one reply (or a hand-over to a person) out.
// The model never computes a price: it asks for a quote or a search through the tools below, which call the
// database's own pricing functions, and its reply may only repeat amounts those calls returned (guardrails.ts). It
// can start a booking request (a lead and a task for Sales) and hand over to a person. Dependencies are passed in,
// so the unit tests run it with a stub model and stub tools (agent.test.ts).
import { centsIn, checkReply, escalationFor, ESCALATION_WORDS, isOwnBooking, isOwnCase, money, needsPerson, tidy, type Escalation, type ReplyContext } from './guardrails.ts';
import { brief } from '../api-access/plain-words.mjs';
import { promiseIn } from '../api-access/promises.ts';
import { spanWords, type Times } from './when.ts';
import { carsAsked, lastAi, sameAnswer } from './words.ts';
import { uiFor, type ChatUi, type ShownCar } from './ui.ts';
import { licenceWords, POLICY_TOPICS, policyExtra, policyReply } from './policy.ts';
import { RENT_TO_OWN_ASK, RENT_TO_OWN_FAQ, RENT_TO_OWN_SENTENCE } from '../seo/offerings.ts';
import { debitFeeWords } from '../../lib/pay-words.ts';

export interface FleetCar { slug: string; name: string; class: string; seats: number; transmission: string; fuel: string; area?: string; daily_rate_cents: number; weekly_rate_cents?: number; deposit_cents: number; km_per_day?: number; young_18_20?: boolean; vehicle_id: string; taking_requests?: boolean; sample?: boolean; code?: string | null }
export interface ChatFacts {
  today: string; weekday: string;
  /** The time in Toronto now (HH:MM), so a rental that starts today is priced from a time still ahead. */
  now?: string;
  site: { brand?: string; city?: string; phone?: string; email?: string | null; hours?: string; reply?: string; service_area?: string; delivery_area?: string | null };
  rules: { min_age?: number; standard_min_age?: number; max_days?: number; licences?: string[]; notice_minutes?: number; offer_hours?: number; non_refundable_discount_bps?: number;
    cancellation?: Record<string, number>; deposit_release_days?: number; airports?: Array<{ code: string; name: string; surcharge_cents: number }>; max_additional_drivers?: number; hst_bps?: number;
    fees?: Record<string, { label: string; unit: string; amount_cents?: number; cap_cents?: number }> };
  fleet: FleetCar[];
  never_say: string[];
  /** REQ-1561: what our team tells customers (Agent desk, Knowledge) */
  known?: Array<{ topic: string; ask: string; answer: string }>;
  /** REQ-831: how deposits are taken now, read from the live settings (server_chat_pay_facts) */
  pay?: { card_on: boolean; offline_multiplier: number | null; release_days: number; /** false: Program settings charge no fee on a debit deposit */ debit_fee?: boolean };
}

/** The deposit in words, from the live settings: a card hold when cards are on, and the e-Transfer amount when it differs. */
export function depositWords(f: ChatFacts): string {
  const days = f.pay?.release_days ?? f.rules.deposit_release_days ?? 7;
  const x = f.pay?.offline_multiplier ?? null;
  const times = x && x > 1 ? `${Number(x)} times` : 'the same as';
  const back = `returned within ${days} business days after the return when nothing is owed`;
  if (f.pay && !f.pay.card_on) return `The deposit is paid by Interac e-Transfer: ${times} the amount shown on each car's page, ${back}.`;
  return debitFeeWords(`The deposit is a hold on a credit card, not a charge: the amount shown on each car's page, released within ${days} business days after the return when nothing is owed. With a debit card the deposit is higher and a fee is added, both shown before you pay. Paying the deposit by e-Transfer instead, it is ${times} that amount, ${back}.`, f.pay?.debit_fee !== false);
}
export interface QuoteResult { available: boolean; problems?: Array<{ code: string; message: string }>; lines?: Array<{ label: string; amount_cents: number }>; hst_cents?: number; total_cents?: number; deposit_cents?: number; billable_days?: number; km_allowance_total?: number; overage_cents_per_km?: number }
export interface SearchRow { slug: string; make: string; model: string; vehicle_year: number; seats: number; vehicle_class: string; billable_days: number; total_cents: number; deposit_cents: number; daily_rate_cents: number }
export interface Usage { inputTokens: number; outputTokens: number; neurons: number }
export type ModelCall = (system: string, prompt: string) => Promise<{ ok: true; data: Step; usage: Usage; model: string } | { ok: false; reason: string; message: string; usage?: Usage }>;
export interface AgentDeps {
  /** The model (tests only since REQ-835): when absent, `plan` chooses each step. */
  model?: ModelCall;
  /** REQ-835: the step chosen in plain code (rules.ts planStep), given what the tools returned this turn. */
  plan?: (f: ChatFacts, input: AgentInput, tools: { quote?: { car: FleetCar; q: QuoteResult; from: string; to: string; times?: Times }; quoteFailed?: { car: FleetCar; message: string; busy?: boolean }; rows?: { rows: SearchRow[]; from: string; to: string; times?: Times; wide?: boolean } }) => Step;
  facts: ChatFacts;
  /** REQ-1145, REQ-1316: what the planner read (rules.ts readAsk): a price on dates is asked, so the price comes first, and the cars the question is about. */
  read?: (f: ChatFacts, input: AgentInput) => { priced: boolean; cars: FleetCar[]; days?: number };
  quote(vehicleId: string, pickupIso: string, returnIso: string): Promise<QuoteResult>;
  search(pickupIso: string, returnIso: string, filters: Record<string, unknown>): Promise<SearchRow[]>;
  lead(args: Record<string, string | number | undefined>): Promise<{ ok: boolean; missing?: string; reference?: string }>;
  instant(date: string, time: string): string;
  /** REQ-1095: the last resort before a hand-over: one short model call (the server gives it 5 s). Returns the raw text, or null. */
  ai?: (system: string, user: string) => Promise<string | null>;
}
export interface Step {
  action: 'reply' | 'search_cars' | 'quote' | 'start_request' | 'handoff';
  reply?: string; car?: string; pickup_date?: string; return_date?: string; pickup_time?: string; return_time?: string;
  seats?: number; class?: string; name?: string; email?: string; phone?: string; note?: string; reason?: string; retry?: boolean;
  /** REQ-1316: the same answer would be said twice: the visitor reads an apology with the hand-over. */
  repeat?: boolean;
  /** Search every free car, with no seats or class filter (nothing matched, or a model we do not have). */
  wide?: boolean;
  /** REQ-1429: the cars this reply is about, drawn as cards under it (ui.ts). */
  cars?: ShownCar[];
}
export interface Turn { sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; meta?: Record<string, unknown> }
export interface AgentInput { history: Turn[]; text: string; page?: string | null; car?: string | null; name?: string | null; email?: string | null; phone?: string | null;
  /** REQ-1429: the cars the visitor liked and turned down with the card buttons (slugs). */ liked?: string[]; passed?: string[] }
export interface AgentResult {
  reply?: string; handoff?: { reason: string; escalation?: Escalation; retry?: boolean }; neurons: number; model?: string; ok: boolean; error?: string;
  meta: { tools: Array<{ name: string; args: Record<string, unknown>; ok: boolean }>; quote_total_cents?: number; refused?: string[]; car?: string; cents?: number[]; faq?: string; ui?: ChatUi };
}

export const STEP_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['reply', 'search_cars', 'quote', 'start_request', 'handoff'] },
    reply: { type: 'string' }, car: { type: 'string' }, pickup_date: { type: 'string' }, return_date: { type: 'string' },
    pickup_time: { type: 'string' }, return_time: { type: 'string' }, seats: { type: 'integer' }, class: { type: 'string' },
    name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, note: { type: 'string' }, reason: { type: 'string' }
  },
  required: ['action']
} as const;

const pct = (bps?: number) => (typeof bps === 'number' ? `${bps / 100}%` : '');

const lc = (s: string) => s.toLowerCase();
/** The cars a message names: by slug, car code, or make and model, with common spelling slips (words.ts). */
export function carsNamed(f: Pick<ChatFacts, 'fleet'>, text: string): FleetCar[] {
  const codes = new Set(codesIn(text).map((c) => carByCode(f, c)?.slug).filter(Boolean));
  const named = new Set(carsAsked(f.fleet, text).cars);
  return f.fleet.filter((c) => codes.has(c.slug) || named.has(c));
}

/** The cars the prompt lists (0370): the car on the visitor's page and the cars the conversation names first, then a
 *  few others across classes, at most `max`. The whole fleet in every prompt cost about 250 neurons a step. */
export function focusFleet(f: ChatFacts, focus: { car?: string | null; text?: string } = {}, max = 12): FleetCar[] {
  const open = f.fleet.filter((x) => x.taking_requests !== false);
  if (open.length <= max) return open;
  const out: FleetCar[] = [];
  const add = (c?: FleetCar) => { if (c && !out.includes(c) && out.length < max) out.push(c); };
  add(open.find((c) => c.slug === focus.car));
  for (const c of carsNamed({ fleet: open }, focus.text ?? '')) add(c);
  // then the cheapest of each class, then the cheapest overall
  const byPrice = [...open].sort((a, b) => a.daily_rate_cents - b.daily_rate_cents);
  for (const cls of [...new Set(byPrice.map((c) => c.class))]) add(byPrice.find((c) => c.class === cls && !c.sample));
  for (const c of byPrice) add(c);
  return out;
}

/** The facts, written compactly (fewer tokens, fewer neurons). Every amount here may be repeated by the assistant. */
export function factsText(f: ChatFacts, focus?: { car?: string | null; text?: string }, max = 12): string {
  const r = f.rules, c = r.cancellation ?? {};
  const listed = focus ? focusFleet(f, focus, max) : f.fleet.filter((x) => x.taking_requests !== false);
  const open = f.fleet.filter((x) => x.taking_requests !== false);
  const cheapest = open.length ? Math.min(...open.map((x) => x.daily_rate_cents)) : 0;
  const cars = listed.map((x) =>
    `${x.slug}${x.code ? ` (car code ${x.code})` : ''} | ${x.name} | ${x.class}, ${x.seats} seats, ${x.transmission}, ${x.fuel} | from ${money(x.daily_rate_cents)} a day | Deposit ${money(x.deposit_cents)}${x.km_per_day ? ` | ${x.km_per_day} km a day included` : ''}${x.young_18_20 ? ' | drivers 18 to 20 allowed' : ''}${x.area ? ` | ${x.area}` : ''}${x.sample ? ' | EXAMPLE CAR (a sample, not a real car: never quote or promise it; take a request and say we will suggest a similar real car)' : ''}`).join('\n');
  const fees = Object.values(r.fees ?? {}).filter((x) => typeof x.amount_cents === 'number')
    .map((x) => `${x.label}: ${money(x.amount_cents!)}${x.unit === 'per_day' ? ' a day' : ''}${x.cap_cents ? `, up to ${money(x.cap_cents)}` : ''}`).join('; ');
  return [
    `Today is ${f.weekday}, ${f.today} (Toronto).`,
    `Company: ${f.site.brand ?? 'CarmaCars'}, car rental in ${f.site.service_area ?? f.site.city ?? 'Toronto'}. Phone ${f.site.phone ?? ''}. Hours: ${f.site.hours ?? ''}. Replies to requests ${f.site.reply ?? 'quickly'}.`,
    `How booking works (request to book): the visitor sends a booking request on the car's page (Book this car). We check it and send an offer by email within ${f.site.reply ?? 'a short time'}. The offer is valid ${r.offer_hours ?? 24} hours. A salesperson contacts the renter and sends the offer. The renter accepts the offer, signs the rental agreement online and pays; only then is the car booked. A request is not a booking: nothing is booked or held before that. Any price you quote before the offer is an estimate, not final: the price in the offer may be higher or lower.`,
    `Requirements: age ${r.min_age ?? 18}+ (${r.standard_min_age ?? 21}+ for every car; drivers 18 to 20 only on cars marked so, with a young driver fee), a full Ontario licence (classes ${(r.licences ?? ['G']).join(', ')}; others reviewed by staff), a way to pay in the renter's name, a licence photo and a selfie checked by our staff before pickup. Up to ${r.max_additional_drivers ?? 4} additional drivers. Rentals up to ${r.max_days ?? 30} days; book at least ${Math.round((r.notice_minutes ?? 120) / 60)} hours ahead.`,
    `Rent to own: ${RENT_TO_OWN_SENTENCE}`,
    `Deposit: ${depositWords(f)} The amount per car is below.`,
    `Cancellation: full refund less 5% within ${c.grace_hours ?? 24} hours of booking (if pickup is more than ${c.early_hours ?? 48} hours away); ${pct(c.early_bps)} refund ${c.early_hours ?? 48}+ hours before pickup; ${pct(c.mid_bps)} refund ${c.late_hours ?? 24} to ${c.early_hours ?? 48} hours before; ${pct(c.late_bps)} under ${c.late_hours ?? 24} hours. A non-refundable booking is ${pct(r.non_refundable_discount_bps)} cheaper and is never refunded.`,
    `Delivery: pickup at our location or delivery for a fee shown in the quote; airports: ${(r.airports ?? []).map((a) => a.name).join(', ')}.`,
    `Protection Plan: optional, offered with the booking; its price is in the offer. Call it only "the Protection Plan". Do not explain what it pays for: a person answers those questions.`,
    `Fees: ${fees}. Prices on the site and in quotes are before HST (${pct(r.hst_bps)}) unless the quote says the total.`,
    `Each car has a short car code (like CC-7F3A) shown on its page: a visitor may name a car by it.`,
    `Cars (slug | name | details | price from | deposit):\n${cars}`,
    ...(listed.length < open.length ? [`These are ${listed.length} of our ${open.length} cars (from ${money(cheapest)} a day). For other cars or what is available on dates, call search_cars.`] : [])
  ].join('\n');
}

/** Common questions answered from the facts with no model call (0370: no neurons, the same answer every time). Only
 *  for a short message about one topic with no dates and no car: anything more goes to the model. */
export function faqReply(f: ChatFacts, text: string): { topic: string; reply: string } | null {
  const t = lc(text.trim());
  if (t.length > 160 || /\d{4}-\d{2}-\d{2}|\b(today|tomorrow|tonight|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week)\b/.test(t)) return null;
  if (carsNamed(f, text).length || codesIn(text).length) return null;
  const r = f.rules, c = r.cancellation ?? {};
  const topics: Array<[string, RegExp, () => string]> = [
    ['rent_to_own', RENT_TO_OWN_ASK, () => RENT_TO_OWN_FAQ.answer],
    ['deposit', /\bdeposit\b/, () => depositWords(f)],
    ['requirements', /\b(how old|age|young driver|under 2[15]|requirements?|licen[cs]e|what do i need|eligib\w*|qualif\w*)\b/, () => `You need to be ${r.standard_min_age ?? 21} or older (drivers 18 to 20 only on cars marked so), with ${licenceWords(r.licences)} and a way to pay in your name. We check a licence photo and a selfie before pickup.`],
    ['booking', /\b(how (do|can) i (book|rent|reserve)|how does (it|booking|renting) work|how to (book|rent))\b/, () => `Send a booking request on the car's page (Request to book). A request is not a booking and takes no payment. A salesperson checks it and sends you an offer, valid ${r.offer_hours ?? 24} hours; the final price may be higher or lower than the estimate. You accept the offer, sign online and pay; only then is the car booked.`],
    ['cancellation', /\b(cancel|cancellation|refund policy)\b/, () => `Cancelling ${c.early_hours ?? 48} hours or more before pickup refunds ${pct(c.early_bps)}; ${c.late_hours ?? 24} to ${c.early_hours ?? 48} hours before, ${pct(c.mid_bps)}; under ${c.late_hours ?? 24} hours, ${pct(c.late_bps)}. A non-refundable booking is cheaper and is never refunded.`],
    ['hours', /\b(opening hours|your hours|hours of operation|when are you open|what time do you (open|close)|(you|u)( guys)? (are )?open)\b/, () => `Our hours: ${f.site.hours ?? 'see the Contact page'}. You can send a booking request on the site any time.`],
    ['delivery', /\b(deliver|delivery|airport|drop (it )?off|drop it at|bring (it|the car) to (me|my)|come to me|to my (house|home|work|hotel|office)|pick ?up location|where do i pick)\b/, () => `Pick up at our location, or we deliver for a fee shown in your quote${(r.airports ?? []).length ? `, including ${(r.airports ?? []).map((a) => a.name).join(' and ')}` : ''}.`]
  ];
  const hits = topics.filter(([, re]) => re.test(t));
  // one topic, or two asked together ("how much is a deposit and can I rent at 17"): each answered from the facts
  if (hits.length < 1 || hits.length > 2) return null;
  return { topic: hits.map((h) => h[0]).join('+'), reply: hits.map((h) => h[2]()).join(' ') };
}

/** The question the assistant adds to its first answer when we have no phone or email yet (0370). */
export const CONTACT_ASK = 'In case we get cut off, what is the best phone number or email to reach you?';
const asksContact = (s: string) => /\b(phone|number|email|e-mail)\b/i.test(s);
/** A reply with the contact question added, when it is the first answer and nothing asks it already. */
export function withContactAsk(reply: string, input: Pick<AgentInput, 'email' | 'phone' | 'history'>): string {
  if (input.email || input.phone || asksContact(reply)) return reply;
  if (input.history.some((t) => t.sender === 'ai' && !(t.meta as { greeting?: boolean } | undefined)?.greeting)) return reply;
  return `${reply} ${CONTACT_ASK}`;
}

export const SYSTEM = `You are the CarmaCars assistant in the live chat of carmacars.ca, a car rental company in Toronto.
Follow these steps in order for every visitor message.
STEP 1. Read the visitor's last message. If it is about a complaint, damage, an accident, a breakdown, a payment, a refund, insurance, a legal question, or the visitor asks for a person, or you are not sure: answer {"action": "handoff", "reason": "<why>", "reply": "<one short sentence: a team member will help>"} and stop.
STEP 2. If the visitor asks a price or if a car is available on dates and the TOOL RESULTS do not have it yet: for one car answer {"action": "quote", "car": "<slug from FACTS>", "pickup_date": "YYYY-MM-DD", "return_date": "YYYY-MM-DD"}; to find which cars are available answer {"action": "search_cars", "pickup_date": "YYYY-MM-DD", "return_date": "YYYY-MM-DD"}. Stop and wait for the TOOL RESULTS.
STEP 3. If the visitor wants to book and gave their full name, email, phone, the car and the dates: answer {"action": "start_request", "car": "<slug>", "pickup_date": "...", "return_date": "...", "name": "...", "email": "...", "phone": "..."}. If something is missing, ask for it with a "reply". The reply after a request must say it is a request, not a booking, that the price is an estimate that may go up or down, and that a salesperson will contact them and send an offer.
STEP 4. Otherwise answer {"action": "reply", "reply": "<your answer>"} using only the FACTS and the TOOL RESULTS.
RULES for every reply: at most 4 short, friendly sentences. Never use long dashes. Write the brand as CarmaCars. Never invent a price, a fee, a date, a car or a policy. Never compute a price: copy the amounts exactly from the TOOL RESULTS. Never offer a discount, a promo code or a price change. Never promise a car is held, booked or confirmed: only a paid booking is booked. Any price you give is an estimate, not final: say the final price comes in the offer and may be higher or lower. Never say the words insurance or coverage and never name any provider; the optional protection is called the Protection Plan. Never write an email address or a phone number.
Dates are YYYY-MM-DD and times HH:MM (24 hours, default 10:00). Use today's date from the FACTS for words like tomorrow or this weekend.
Answer with ONE JSON object only, nothing before or after it: {"action": "reply" | "search_cars" | "quote" | "start_request" | "handoff", "reply": "...", and the fields of that action: car, pickup_date, return_date, pickup_time, return_time, seats, class, name, email, phone, note, reason}.`;

function transcript(history: Turn[]): string {
  return history.slice(-12).map((t) => `${t.sender === 'visitor' ? 'Visitor' : t.sender === 'staff' ? 'Staff' : 'Assistant'}: ${t.body.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n');
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
/** The times of day a step gives, for the words of the reply. */
const given = (s: Step): { times?: Times } => (s.pickup_time || s.return_time ? { times: { ...(s.pickup_time ? { pickup: s.pickup_time } : {}), ...(s.return_time ? { return: s.return_time } : {}) } } : {});
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The car a visitor names by its car code (migration 0079), with or without the CC- and the dash, in any case. */
export function carByCode(f: Pick<ChatFacts, 'fleet'>, s?: string | null): FleetCar | undefined {
  if (!s) return undefined;
  const k = norm(s);
  if (k.length < 4) return undefined;
  return f.fleet.find((c) => c.code && (norm(c.code) === k || norm(c.code) === `CC${k}`));
}
/** Car codes written in a message (CC-7F3A, cc 7f3a); a car code always has a letter. */
export const codesIn = (text: string) => [...text.matchAll(/\bCC[\s-]?([A-Z0-9]{4,8})\b/gi)].map((m) => m[1]!.toUpperCase())
  .filter((c) => /[A-Z]/.test(c)).map((c) => `CC-${c}`); // a booking number (CC-10057) is digits only
const carBy = (f: ChatFacts, s?: string) => {
  if (!s) return undefined;
  const k = s.toLowerCase().trim();
  return f.fleet.find((c) => c.slug === k) ?? carByCode(f, s) ?? f.fleet.find((c) => c.name.toLowerCase().includes(k) || k.includes(c.name.toLowerCase().replace(/^\d{4} /, '')));
};

/** The amounts and percentages the assistant may repeat: the fleet's rates and deposits, the fees, and every amount
 *  a tool returned in this turn or earlier in the conversation (kept in each reply's meta). */
export function replyContext(f: ChatFacts, toolValues: unknown[], history: Turn[]): ReplyContext {
  const allowed = new Set<number>();
  for (const c of f.fleet) { allowed.add(c.daily_rate_cents); allowed.add(c.deposit_cents); if (c.weekly_rate_cents) allowed.add(c.weekly_rate_cents); }
  centsIn(f.rules.fees ?? {}, allowed);
  centsIn(f.rules.airports ?? [], allowed);
  for (const v of toolValues) { centsIn(v, allowed); const km = (v as QuoteResult | null)?.overage_cents_per_km; if (typeof km === 'number') allowed.add(km); }
  for (const t of history) if (t.meta && Array.isArray((t.meta as { cents?: unknown }).cents)) for (const n of (t.meta as { cents: number[] }).cents) allowed.add(n);
  const r = f.rules, c = r.cancellation ?? {};
  const percents = new Set<number>([5, 100]);
  for (const b of [r.non_refundable_discount_bps, r.hst_bps, c.early_bps, c.mid_bps, c.late_bps, c.grace_bps]) if (typeof b === 'number') percents.add(b / 100);
  return { allowedCents: allowed, allowedPercents: percents, neverSay: f.never_say ?? [] };
}

/** A quote in words: the dates as `when`, the total, the deposit and the kilometres. */
export function quoteWords(car: FleetCar, q: QuoteResult, when: string): string {
  const n = q.billable_days, km = q.km_allowance_total ? `, ${q.km_allowance_total} km included${q.overage_cents_per_km ? ` (${money(q.overage_cents_per_km)} for each extra km, before HST)` : ''}` : '';
  return `The ${car.name}, ${when}: ${n} ${n === 1 ? 'day' : 'days'}, ${money(q.total_cents ?? 0)} in total with HST, Deposit ${money(q.deposit_cents ?? 0)}${km}. It is an estimate until your offer. Want it? Send me your full name, email and phone and I will start your booking request.`;
}

export const AI_FALLBACK_SYSTEM = `You answer a visitor's question for a car rental company's live chat. Follow these steps.
1. Use ONLY the FACTS and POLICIES below. If they do not clearly answer the question, set confident to false.
2. Never write a dollar amount, discount or percentage that is not written in the FACTS. Never promise a booking, a price or a refund.
3. Never mention insurance, coverage or an insurer. Never give legal advice.
4. Write one to three short plain sentences. Do not use em dashes. Never write the word "free": say "available", "included" or "at no charge".
5. Return one JSON object: {"confident": true or false, "answer": "your reply"}.`;

const knownText = (f: ChatFacts) => (f.known?.length ? `\n\nWHAT OUR TEAM TELLS CUSTOMERS:\n${f.known.map((k) => `${k.ask} -> ${k.answer}`).join('\n')}` : '');

/** REQ-1095: a model answer grounded in the site's own facts and policies, or null (not confident, refused by the reply rules, or too slow). */
export async function aiAnswer(deps: AgentDeps, input: AgentInput): Promise<string | null> {
  if (!deps.ai) return null;
  const f = deps.facts;
  const user = `FACTS:\n${factsText(f, { car: input.car, text: input.text })}\n\nPOLICIES:\n${POLICY_TOPICS.map((t) => t[2](f)).join('\n')}${knownText(f)}\n\nVISITOR QUESTION:\n${input.text.slice(0, 500)}`;
  let raw: string | null = null;
  try { raw = await deps.ai(AI_FALLBACK_SYSTEM, user); } catch { return null; }
  if (!raw) return null;
  let o: { confident?: unknown; answer?: unknown } | null = null;
  try { o = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()); } catch { return null; }
  if (!o || o.confident !== true || typeof o.answer !== 'string' || !o.answer.trim()) return null;
  const c = checkReply(o.answer, replyContext(f, [], input.history));
  // REQ-1409: the model's own words never promise free days, a credit, a refund or a paused charge: a person answers instead
  // REQ-1459: and stay short
  return c.ok && !promiseIn(c.text) ? brief(c.text) : null;
}

/** REQ-1557: a message about their own booking that only asks for a fact. Money, a change, a fault, an arrival or a complaint is for an agent. */
const OWN_ASK = /\?|^\W*(?:(?:hi|hey|hello|ok|okay|so|and|also)\W+)*(?:what|when|where|how|which|who|is|are|do|does|can|could|will|should)\b/i;
const OWN_NOT = /\b(?:refund\w*|cancel\w*|discount\w*|cheaper|lower|waiv\w*|extend\w*|extension|longer|keep|early|earlier|late|later|change|switch|swap|instead|another|different|ticket\w*|toll\w*|insur\w*|claim\w*|coverage|accident|damag\w*|broke\w*|problem|issue|light|tires?|brakes?|engine|smell\w*|noise|lockbox|key|keys|here|outside|arriv\w*|waiting|paid|sent|charged|already|deliver\w*|driver|licen[cs]e|lawyer|police|upset|ridiculous|scam\w*|not|never)\b|n['\u2019]t\b/i;
// "Can I come at 7?" asks for a yes: an agent's
const OWN_MAY = /\b(?:can|could|may|should|will|would) (?:i|we|my|you)\b|\b(?:ok|okay|fine|possible|allowed) (?:if|to)\b/i;
export const ownAiFits = (text: string): boolean => text.length <= 300 && OWN_ASK.test(text) && !OWN_NOT.test(text) && !OWN_MAY.test(text);
/** A time or day in a form that clock() does not read is never sent: it cannot be checked. */
const LOOSE_TIME = /\b[ap]\.\s?m\b|\b\d{1,2}:\d\d\b(?!\s?[ap]m)|\b(?:noon|midnight|tonight|tomorrow|today|yesterday|o'clock)\b|\b\d{1,2}(?:st|nd|rd|th)\b|\b\d{1,2}\/\d{1,2}\b/i;
const OWN_AI_SYSTEM = `You answer a renter's question about their own booking at a car rental company. Follow these steps.
1. Use ONLY the BOOKING and the POLICIES below. If they do not clearly answer every part of the message, set confident to false.
2. Copy each date, time, place and dollar amount exactly as it is written in the BOOKING. Never work one out. Never promise anything.
3. Never mention insurance, coverage or an insurer. Never say that a car is ready or that somebody is there.
4. Write one to three short plain sentences. Do not use em dashes.
5. Return one JSON object: {"confident": true or false, "answer": "your reply"}.`;
const clock = (s: string) => new Set((s.toLowerCase().match(/\b\d{1,2}(?::\d\d)?\s?(?:am|pm)\b|\b(?:mon|tue|wed|thu|fri|sat|sun)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b/g) ?? []).map((x) => x.replace(/\s|:00/g, '').replace(/^([a-z]{3})[a-z]*(\d)/, '$1$2')));
export async function ownAiAnswer(deps: Pick<AgentDeps, 'facts' | 'ai'>, text: string, booking: object): Promise<string | null> {
  if (!deps.ai || !ownAiFits(text)) return null;
  const f = deps.facts, said = JSON.stringify(booking);
  const words = Object.entries(booking).filter(([k, v]) => v != null && k !== 'live').map(([k, v]) => `${k.replace(/_cents$/, '').replace(/_/g, ' ')}: ${/_cents$/.test(k) ? money(Number(v)) : String(v)}`).join('\n');
  let o: { confident?: unknown; answer?: unknown } | null = null;
  try {
    const raw = await deps.ai(OWN_AI_SYSTEM, `BOOKING:\n${words}\n\nPOLICIES:\n${POLICY_TOPICS.map((t) => t[2](f)).join('\n')}${knownText(f)}\n\nMESSAGE:\n${text.slice(0, 300)}`);
    o = JSON.parse(String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim());
  } catch { return null; }
  if (!o || o.confident !== true || typeof o.answer !== 'string' || !o.answer.trim()) return null;
  const c = checkReply(o.answer, replyContext(f, [booking], []));
  const known = clock(said), ours = Object.entries(booking).filter(([k, v]) => /_cents$/.test(k) && typeof v === 'number').map(([, v]) => money(v as number));
  // a day, a time or an amount that is not on the booking: an agent answers
  if (!c.ok || promiseIn(c.text) || LOOSE_TIME.test(c.text) || [...clock(c.text)].some((t) => !known.has(t)) || (c.text.match(/\$[\d,.]*\d/g) ?? []).some((m) => !ours.includes(m))) return null;
  return brief(c.text);
}

/** The answer the site already has in words (the policies and the common questions), or null. REQ-1145: also used while a chat waits for a
 *  person, so "can I pay the deposit with a debit card?" is answered at once and not left for hours. */
export function knownAnswer(f: ChatFacts, input: Pick<AgentInput, 'text' | 'history'>): { reply: string; topic: string } | null {
  if (escalationFor(input.text) || isOwnCase(input.text)) return null;
  const a = policyReply(f, input.text, faqReply(f, input.text)) ?? faqReply(f, input.text);
  const c = a && checkReply(a.reply, replyContext(f, [], input.history));
  const prev = lastAi(input.history)?.body;   // REQ-1158: never the same answer twice in a row
  return a && c && c.ok && !(prev && sameAnswer(prev, c.text)) ? { reply: c.text, topic: a.topic } : null;
}

export async function runAgent(deps: AgentDeps, input: AgentInput): Promise<AgentResult> {
  const meta: AgentResult['meta'] = { tools: [] };
  const why = escalationFor(input.text);
  if (why) return { ok: true, neurons: 0, handoff: { reason: ESCALATION_WORDS[why], escalation: why }, meta };

  // REQ-1095: a question the site already answers in words (rideshare, a licence from elsewhere, after hours...) is answered, not handed over
  // REQ-1145: "the Elantra from Dec 24 to 26, pickup at 10 AM" asks for a price, not for our hours: it goes to the planner. REQ-1316: when it
  // also asks something the site answers ("...and can I take my dog?"), that answer follows the price
  const f = deps.facts;
  const read = deps.read?.(f, input);
  const faq = faqReply(f, input.text);
  const pol = policyReply(f, input.text, faq, read);
  // REQ-1158: the answer they just read is no answer to the same question again (LC-1932): the model tries once, then a person
  const prev = lastAi(input.history)?.body;
  const fresh = (s: string) => !prev || !sameAnswer(prev, s);
  const again = async (): Promise<AgentResult> => {
    const a = await aiAnswer(deps, input);
    if (a && fresh(a)) return { ok: true, neurons: 0, model: 'ai-fallback', reply: a, meta: { ...meta, faq: 'ai_fallback' } };
    return { ok: true, neurons: 0, handoff: { reason: ESCALATION_WORDS.repeat, escalation: 'repeat', retry: true }, meta };
  };
  if (pol && !read?.priced) {
    const c = checkReply(pol.reply, replyContext(f, [], input.history));
    if (c.ok && !fresh(c.text)) return again();
    if (c.ok) return { ok: true, neurons: 0, model: 'policy', reply: withContactAsk(c.text, input), meta: { ...meta, faq: pol.topic } };
  }
  // a common question: answered from the facts, no model call
  if (faq && !read?.priced) {
    const c = checkReply(faq.reply, replyContext(f, [], input.history));
    if (c.ok && !fresh(c.text)) return again();
    if (c.ok) return { ok: true, neurons: 0, model: 'faq', reply: withContactAsk(c.text, input), meta: { ...meta, faq: faq.topic } };
  }
  // REQ-1316: something about their own request, booking or account: a person looks it up, never a price list
  if (isOwnBooking(input.text)) return { ok: true, neurons: 0, handoff: { reason: ESCALATION_WORDS.own, escalation: 'own' }, meta };
  const also = read?.priced ? policyExtra(f, input.text) : null;
  if (deps.plan && !also && needsPerson(input.text)) return { ok: true, neurons: 0, handoff: { reason: 'a question the rules do not cover', retry: true }, meta };
  const notes: string[] = [];
  const toolValues: unknown[] = [];
  let neurons = 0;
  let model: string | undefined;
  let lastQuote: { car: FleetCar; q: QuoteResult; from: string; to: string; times?: Times } | null = null;
  const known = [input.name && `name ${input.name}`, input.email && `email ${input.email}`, input.phone && `phone ${input.phone}`].filter(Boolean).join(', ');
  const last = input.history[input.history.length - 1];
  const history = last && last.sender === 'visitor' && last.body.trim() === input.text.trim() ? input.history : [...input.history, { sender: 'visitor' as const, body: input.text }];
  for (const code of codesIn(input.text)) {
    const c = carByCode(f, code);
    notes.push(c ? `The visitor wrote car code ${code}: that is ${c.slug} (${c.name}).` : `The visitor wrote car code ${code}: no car on the site has it. Ask them to check it.`);
  }
  const recent = [input.text, ...input.history.slice(-6).map((t) => t.body)].join(' ');
  const base = `FACTS:\n${factsText(f, { car: input.car, text: recent })}\n\nThe visitor is on: ${input.page ?? 'the site'}${input.car ? ` (car ${input.car})` : ''}.${known ? ` Known: ${known}.` : ''}\n\nCONVERSATION:\n${transcript(history)}`;

  const tools: Parameters<NonNullable<AgentDeps['plan']>>[2] = {};
  // the site's own answer to the other question of the message, after the price
  const withAlso = (reply: string) => { if (!also) return reply; const c = checkReply(`${reply} ${also}`, replyContext(f, toolValues, input.history)); return c.ok ? c.text : reply; };
  // a quote, a search, the search again with no filter, then the reply
  for (let i = 0; i < 5; i++) {
    const prompt = `${base}${notes.length ? `\n\nTOOL RESULTS:\n${notes.join('\n')}` : ''}\n\nNext step (one JSON object):`;
    const r = deps.plan ? { ok: true as const, data: deps.plan(f, input, tools), usage: { inputTokens: 0, outputTokens: 0, neurons: 0 }, model: 'rules' }
      : deps.model ? await deps.model(SYSTEM, prompt) : { ok: false as const, reason: 'no_model', message: 'no planner' };
    neurons += r.usage?.neurons ?? 0;
    if (!r.ok) return { ok: false, neurons, model, error: `${r.reason}: ${r.message}`, handoff: { reason: 'the assistant is not available' }, meta };
    model = r.model;
    const s = r.data;
    if (s.action === 'handoff' && s.retry && deps.ai) {
      const a = await aiAnswer(deps, input);
      if (a && fresh(a)) return { ok: true, neurons, model: 'ai-fallback', reply: withContactAsk(a, input), meta: { ...meta, faq: 'ai_fallback' } };
    }
    if (s.action === 'handoff') return { ok: true, neurons, model, handoff: { reason: (s.reason || 'the assistant handed over').slice(0, 200), ...(s.repeat ? { escalation: 'repeat' as const } : {}), ...(s.retry ? { retry: true } : {}) }, meta };
    if (s.action === 'quote') {
      const car = carBy(f, s.car ?? input.car ?? undefined);
      const from = s.pickup_date ?? '', to = s.return_date ?? '';
      if (!car || !DATE.test(from) || !DATE.test(to)) { notes.push('quote: need a car from the list and both dates (YYYY-MM-DD). Ask the visitor.'); meta.tools.push({ name: 'quote', args: { car: s.car, from, to }, ok: false }); continue; }
      const tf = TIME.test(s.pickup_time ?? '') ? s.pickup_time! : '10:00', tt = TIME.test(s.return_time ?? '') ? s.return_time! : '10:00';
      const q = await deps.quote(car.vehicle_id, deps.instant(from, tf), deps.instant(to, tt));
      meta.tools.push({ name: 'quote', args: { car: car.slug, from, to, tf, tt }, ok: q.available });
      meta.car = car.slug;
      toolValues.push(q);
      if (!q.available) { const why = (q.problems ?? []).map((p) => p.message).join(' ');
        const busy = !(q.problems ?? []).length || (q.problems ?? []).some((p) => /avail|leaving|bookable|taken|busy/i.test(p.code)); notes.push(`quote ${car.slug} ${from} ${tf} to ${to} ${tt}: NOT available. ${why}`); tools.quoteFailed = { car, message: why, busy }; continue; }
      lastQuote = { car, q, from, to, ...given(s) };
      tools.quote = lastQuote;
      meta.quote_total_cents = q.total_cents;
      notes.push(`quote ${car.slug} ${from} ${tf} to ${to} ${tt}: available, ${q.billable_days} days. ${(q.lines ?? []).map((l) => `${l.label} ${money(l.amount_cents)}`).join('; ')}. HST ${money(q.hst_cents ?? 0)}. Total ${money(q.total_cents ?? 0)}. Deposit ${money(q.deposit_cents ?? 0)}.${q.km_allowance_total ? ` ${q.km_allowance_total} km included.` : ''}`);
      continue;
    }
    if (s.action === 'search_cars') {
      const from = s.pickup_date ?? '', to = s.return_date ?? '';
      if (!DATE.test(from) || !DATE.test(to)) { notes.push('search_cars: need both dates (YYYY-MM-DD). Ask the visitor.'); continue; }
      const tf = TIME.test(s.pickup_time ?? '') ? s.pickup_time! : '10:00', tt = TIME.test(s.return_time ?? '') ? s.return_time! : '10:00';
      const filters: Record<string, unknown> = {};
      if (s.seats) filters.seats_min = s.seats; // REQ-1316: the search's own name for it; `seats` was ignored, so 5-seat cars answered "7 seater"
      if (s.class) filters.class = s.class;
      const rows = await deps.search(deps.instant(from, tf), deps.instant(to, tt), filters);
      meta.tools.push({ name: 'search_cars', args: { from, to, ...filters }, ok: true });
      toolValues.push(rows);
      tools.rows = { rows, from, to, ...given(s), ...(s.wide ? { wide: true } : {}) };
      notes.push(rows.length ? `search_cars ${from} to ${to}: ${rows.slice(0, 6).map((x) => `${x.slug} (${x.vehicle_year} ${x.make} ${x.model}, ${x.seats} seats): ${money(x.total_cents)} total with HST for ${x.billable_days} days, Deposit ${money(x.deposit_cents)}`).join('; ')}${rows.length > 6 ? `; and ${rows.length - 6} more` : ''}.`
                              : `search_cars ${from} to ${to}: no car is available on those dates.`);
      continue;
    }
    if (s.action === 'start_request') {
      const car = carBy(f, s.car ?? input.car ?? undefined);
      const res = await deps.lead({ name: s.name ?? input.name ?? undefined, email: s.email ?? input.email ?? undefined, phone: s.phone ?? input.phone ?? undefined,
        car: car?.slug, pickup: s.pickup_date, return: s.return_date, note: s.note, quote_total_cents: lastQuote?.q.total_cents });
      meta.tools.push({ name: 'start_request', args: { car: car?.slug, pickup: s.pickup_date, return: s.return_date }, ok: res.ok });
      if (!res.ok) { notes.push(`start_request: missing ${res.missing ?? 'details'}. Ask the visitor for it.`); continue; }
      return { ok: true, neurons, model, meta, reply: tidy(`Thanks${s.name ? `, ${s.name.split(' ')[0]}` : ''}. We have your request (reference ${res.reference}). It is a request, not a booking yet: your offer is next, and the car is yours once you accept it, sign and pay.`) };
    }
    // a reply: it must pass the rules, or it is replaced
    const ctx = replyContext(f, toolValues, input.history);
    const c = checkReply(s.reply ?? '', ctx);
    if (c.ok) {
      const cents = [...centsIn(toolValues)];
      const ui = uiFor(c.text, s.cars);
      return { ok: true, neurons, model, reply: withContactAsk(withAlso(c.text), input), meta: { ...meta, ...(cents.length ? { cents } : {}), ...(ui ? { ui } : {}) } };
    }
    meta.refused = [...(meta.refused ?? []), c.reason];
    if (lastQuote) {
      const cents = [...centsIn(toolValues)];
      return { ok: true, neurons, model, reply: quoteWords(lastQuote.car, lastQuote.q, spanWords(lastQuote.from, lastQuote.to, lastQuote.times, f.today)), meta: { ...meta, ...(cents.length ? { cents } : {}) } };
    }
    return { ok: true, neurons, model, meta, handoff: { reason: `the assistant could not answer safely (${c.reason})`, retry: true } };
  }
  if (lastQuote) return { ok: true, neurons, model, meta, reply: quoteWords(lastQuote.car, lastQuote.q, spanWords(lastQuote.from, lastQuote.to, lastQuote.times, f.today)) };
  return { ok: true, neurons, model, meta, handoff: { reason: 'the assistant needed too many steps', retry: true } };
}
