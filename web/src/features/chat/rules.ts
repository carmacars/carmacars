// REQ-835: the live chat's planner in plain code. It does what the model did in runAgent: read the visitor's message and the
// conversation, then choose the next step (reply, quote, search_cars, start_request or handoff). No model call, so a slow or
// busy server model can never leave a visitor waiting. Every price still comes from the database's pricing functions through the
// same tools, and every reply still passes checkReply (guardrails.ts). A message no rule understands is handed to a person.
import { carByCode, carsNamed, codesIn, CONTACT_ASK, type AgentInput, type ChatFacts, type FleetCar, type QuoteResult, type SearchRow, type Step, type Turn } from './agent.ts';
import { money, needsPerson } from './guardrails.ts';

export interface ToolState {
  quote?: { car: FleetCar; q: QuoteResult; from: string; to: string };
  quoteFailed?: { car: FleetCar; message: string };
  rows?: { rows: SearchRow[]; from: string; to: string };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const monthNo = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3).toLowerCase())) + 1;
const pad = (n: number) => String(n).padStart(2, '0');
const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s: string, n: number) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
function validDate(y: number, m: number, d: number): string | null {
  const s = `${y}-${pad(m)}-${pad(d)}`;
  const t = utc(s);
  return t.getUTCFullYear() === y && t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? s : null;
}
/** A month and day with no year: this year, or next year when that day has passed. */
function yearless(today: string, m: number, d: number): string | null {
  const y = Number(today.slice(0, 4));
  const a = validDate(y, m, d);
  if (a && a >= today) return a;
  return validDate(y + 1, m, d);
}

/** "12/23": the month first, as most people here write it; the day first when that is the only date it can be, or the only one still ahead. */
function slashed(today: string, a: number, b: number, y?: number): string | null {
  const of = (m: number, d: number) => (y ? validDate(y, m, d) : yearless(today, m, d));
  const first = of(a, b), second = of(b, a);
  return first && (first >= today || !second || second < today) ? first : second ?? first;
}

/** The dates a text names, in the order written: 2026-12-10, "dec 10", "10th of december", "dec 10-14", "tomorrow", "next friday". */
export function datesIn(text: string, today: string): string[] {
  const t = text.toLowerCase();
  const found: Array<{ at: number; iso: string }> = [];
  const taken: Array<[number, number]> = [];
  const free = (a: number, b: number) => !taken.some(([x, y]) => a < y && b > x);
  const take = (a: number, b: number, ...isos: Array<string | null>) => { taken.push([a, b]); isos.forEach((v, i) => { if (v) found.push({ at: a + i * 0.001, iso: v }); }); };
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) take(m.index!, m.index! + m[0].length, validDate(+m[1]!, +m[2]!, +m[3]!));
  // REQ-1145: "12/23/2026", "12-23-26", "2026/12/23" and, with a word like pickup or a second one beside it, "12/23"
  for (const m of t.matchAll(/(?<![\d/-])(\d{4})\/(\d{1,2})\/(\d{1,2})(?![\d/])/g)) take(m.index!, m.index! + m[0].length, validDate(+m[1]!, +m[2]!, +m[3]!));
  for (const m of t.matchAll(/(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-])/g)) if (free(m.index!, m.index! + m[0].length)) take(m.index!, m.index! + m[0].length, slashed(today, +m[1]!, +m[3]!, +m[4]! < 100 ? 2000 + +m[4]! : +m[4]!));
  const short = [...t.matchAll(/(?<![\d/$.-])(\d{1,2})\/(\d{1,2})(?![\d/%])/g)].filter((m) => m[0] !== '24/7' && free(m.index!, m.index! + m[0].length));
  // "is the tank 1/2 or 3/4 full" names no day
  const fuel = /\b(tank|fuel|gas|full|empty)\b/.test(t);
  for (const m of short) if (!(fuel && /^(1\/[2348]|2\/3|[357]\/8|3\/4)$/.test(m[0])) && (short.length > 1 || /\b(from|on|pick ?up|drop ?off|return|until|till|to|by|date)\b[\s:]*(date|is|on|for|the|\s|:)*$/.test(t.slice(0, m.index!)))) take(m.index!, m.index! + m[0].length, slashed(today, +m[1]!, +m[2]!));
  // "dec 10 to 14", "dec 10-14", "december 10 until dec 14"
  for (const m of t.matchAll(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|until|till|through|thru)\\s*(?:${MON}\\.?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'g'))) {
    if (!free(m.index!, m.index! + m[0].length)) continue;
    const m1 = monthNo(m[1]!), m2 = m[3] ? monthNo(m[3]) : m1;
    const a = yearless(today, m1, +m[2]!);
    const b = a ? validDate(+a.slice(0, 4) + (m2 < m1 ? 1 : 0), m2, +m[4]!) : null;
    take(m.index!, m.index! + m[0].length, a, b);
  }
  for (const m of t.matchAll(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:))`, 'g'))) if (free(m.index!, m.index! + m[0].length)) take(m.index!, m.index! + m[0].length, yearless(today, monthNo(m[1]!), +m[2]!));
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b`, 'g'))) if (free(m.index!, m.index! + m[0].length)) take(m.index!, m.index! + m[0].length, yearless(today, monthNo(m[2]!), +m[1]!));
  for (const m of t.matchAll(/\b(today|tonight|tomorrow|day after tomorrow)\b/g)) if (free(m.index!, m.index! + m[0].length)) take(m.index!, m.index! + m[0].length, m[1] === 'tomorrow' ? addDays(today, 1) : m[1] === 'day after tomorrow' ? addDays(today, 2) : today);
  for (const m of t.matchAll(/\b(?:(next|this|on)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g)) {
    if (!free(m.index!, m.index! + m[0].length)) continue;
    const want = DAYS.indexOf(m[2]!), have = utc(today).getUTCDay();
    let diff = (want - have + 7) % 7;
    if (diff === 0 && m[1] !== 'this') diff = 7;
    if (m[1] === 'next' && diff < 7 && diff > 0 && want <= have) diff += 0;
    take(m.index!, m.index! + m[0].length, addDays(today, diff));
  }
  return found.sort((a, b) => a.at - b.at).map((x) => x.iso).filter((v, i, arr) => arr.indexOf(v) === i);
}

/** "for 3 days", "5 nights", "a week", "2 weeks": the length of a rental in days, or null. */
export function lengthIn(text: string): number | null {
  const t = text.toLowerCase();
  const m = t.match(/\b(?:for\s+)?(\d{1,2}|a|one|two|three|four|five|six|seven)\s*(day|night|week)s?\b/);
  if (!m) return null;
  const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  const n = words[m[1]!] ?? Number(m[1]);
  return n * (m[2] === 'week' ? 7 : 1) || null;
}

/** The pickup and return a text gives: two dates, or one date and a length. */
export function rangeIn(text: string, today: string): { from: string; to: string } | null {
  const d = datesIn(text, today);
  if (d.length >= 2) { const [a, b] = [d[0]!, d[1]!]; return a <= b ? { from: a, to: b } : { from: b, to: a }; }
  const n = lengthIn(text);
  if (d.length === 1 && n) return { from: d[0]!, to: addDays(d[0]!, n) };
  return null;
}

/** A message that names a car (or a make) of the fleet and both dates. */
export const namesCarAndDates = (f: ChatFacts, text: string): boolean => !!rangeIn(text, f.today) && (carsNamed(f, text).length > 0 || codesIn(text).length > 0 || !!makeIn(f, text));

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
export function contactIn(text: string): { email?: string; phone?: string } {
  const e = text.match(EMAIL)?.[0];
  const p = text.replace(EMAIL, ' ').match(PHONE)?.[0];
  return { ...(e ? { email: e.toLowerCase() } : {}), ...(p ? { phone: p.replace(/[^\d+]/g, '') } : {}) };
}
const NAMEWORD = /^[A-Za-zÀ-ÿ'’-]{2,24}$/;
const NOT_NAME = new Set(['yes', 'no', 'ok', 'okay', 'sure', 'thanks', 'thank', 'hello', 'hi', 'hey', 'please', 'tomorrow', 'today', 'looking', 'for', 'in', 'interested', 'good', 'fine', 'great', 'wondering', 'just', 'trying', 'not', 'a', 'the', 'new', 'here', 'back', 'from', 'to', 'at', 'on', 'next', 'this', 'that', 'also', 'still', 'only', 'ready', 'about', 'with', 'planning', 'needing', 'need', 'want', 'wanting', 'going', 'coming', 'booking', 'friday', 'monday', 'tuesday', 'wednesday', 'thursday', 'saturday', 'sunday']);
/** A full name: "my name is Maya Chen", "I'm Maya Chen", or a bare "Maya Chen" when the assistant just asked for the name. */
export function nameIn(text: string, asked: boolean): string | undefined {
  const t = text.replace(EMAIL, ' ').replace(PHONE, ' ').replace(/\s+/g, ' ').trim();
  const SOFT = /\b(?:i am|i'm|im|this is|it's|its)\s+([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-zÀ-ÿ'’-]+){0,2})/i;
  const m = t.match(/\b(?:my name is|name is|name's)\s+([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-zÀ-ÿ'’-]+){0,2})/i)
    ?? (asked ? t.match(SOFT) : null)
    ?? t.match(/\bname\s*[:\-]\s*([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-zÀ-ÿ'’-]+){0,2})/i);
  const cand = m ? m[1]! : asked ? t.replace(/[,.;]+$/g, '') : '';
  const parts = cand.split(' ').filter(Boolean).filter((w) => !/^(and|my|email|phone|number|is)$/i.test(w));
  const cut = [] as string[];
  for (const w of parts) { if (!NAMEWORD.test(w) || NOT_NAME.has(w.toLowerCase())) break; cut.push(w); }
  if (!cut.length || cut.length > 3) return undefined;
  if (!m && cut.length < 2) return undefined;
  return cut.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
}

const visitorTexts = (input: AgentInput) => [...input.history.filter((t) => t.sender === 'visitor').map((t) => t.body), input.text];
const lastAi = (history: Turn[]) => [...history].reverse().find((t) => t.sender === 'ai' && !(t.meta as { greeting?: boolean } | undefined)?.greeting);

export interface Slots { car?: FleetCar; range?: { from: string; to: string }; pickup?: string; name?: string; email?: string; phone?: string; seats?: number; cls?: string; make?: string }
/** What the conversation has told us so far, newest message first. */
export function slotsOf(f: ChatFacts, input: AgentInput): Slots {
  const texts = visitorTexts(input);
  const s: Slots = {};
  const open = f.fleet.filter((c) => c.taking_requests !== false);
  for (const t of [...texts].reverse()) {
    if (!s.car) {
      const code = codesIn(t).map((c) => carByCode(f, c)).find(Boolean);
      const named = carsNamed(f, t);
      if (code) s.car = code; else if (named.length === 1) s.car = named[0];
    }
    if (!s.range) { const r = rangeIn(t, f.today); if (r) s.range = r; }
    const c = contactIn(t);
    if (!s.email && c.email) s.email = c.email;
    if (!s.phone && c.phone) s.phone = c.phone;
  }
  // two single dates in two messages ("dec 10" then "dec 14") make one range
  if (!s.range) {
    const singles = texts.flatMap((t) => datesIn(t, f.today)).slice(-2);
    if (singles.length) s.pickup = singles[singles.length - 1];
    if (singles.length === 2 && singles[0] !== singles[1]) s.range = singles[0]! < singles[1]! ? { from: singles[0]!, to: singles[1]! } : { from: singles[1]!, to: singles[0]! };
  }
  if (!s.car) {
    const ai = [...input.history].reverse().find((t) => t.sender === 'ai' && typeof (t.meta as { car?: string } | undefined)?.car === 'string');
    const slug = (ai?.meta as { car?: string } | undefined)?.car ?? input.car;
    s.car = open.find((c) => c.slug === slug) ?? f.fleet.find((c) => c.slug === slug);
  }
  // a name: from "my name is", or the bare reply to the assistant's own question
  const hist = input.history;
  for (let i = 0; i < texts.length; i++) {
    const body = texts[i]!;
    const prev = i === 0 ? null : [...hist].filter((t) => t.sender !== 'visitor')[i - 1];
    const asked = !!prev && /\bfull name\b|\byour name\b/i.test(prev.body);
    const n = nameIn(body, i === texts.length - 1 ? /\bname\b/i.test(lastAi(hist)?.body ?? '') : asked);
    if (n) s.name = n;
  }
  if (!s.name && input.name) s.name = input.name;
  if (!s.email && input.email) s.email = input.email;
  if (!s.phone && input.phone) s.phone = input.phone;
  const t = input.text.toLowerCase();
  const seats = t.match(/\b(\d)\s*(?:seats?|seater|people|passengers|persons|adults)\b/);
  if (seats) s.seats = Number(seats[1]);
  const cls = ['suv', 'minivan', 'van', 'truck', 'sedan', 'economy', 'luxury', 'premium', 'compact', 'electric'].find((c) => new RegExp(`\\b${c}s?\\b`).test(t));
  if (cls && !['electric'].includes(cls)) s.cls = cls === 'van' ? 'minivan' : cls;
  // REQ-1145: a make asked for ("BMW", "any Mercedes?") narrows the list instead of the cheapest cars of every make
  if (!s.car) s.make = makeIn(f, input.text);
  return s;
}

/** The make of a car in the fleet named in a message (the word after the year in a car's name), lower case. */
export function makeIn(f: Pick<ChatFacts, 'fleet'>, text: string): string | undefined {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9-]+/g, ' ')} `;
  const makes = new Set(f.fleet.map((c) => c.name.replace(/^\d{4}\s+/, '').split(/\s+/)[0]!.toLowerCase()).filter((m) => m.length > 1));
  // REQ-1158: "mercedes" names Mercedes-Benz (the first part of a hyphenated make)
  return [...makes].find((m) => t.includes(` ${m} `) || t.includes(` ${m.split('-')[0]} `));
}
/** "bmw" reads BMW, "toyota" reads Toyota. */
const makeWord = (m: string) => (m.length <= 3 ? m.toUpperCase() : m.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('-'));
const makeOf = (name: string) => name.replace(/^\d{4}\s+/, '').split(/\s+/)[0]!.toLowerCase();

const BOOK = /\b(book|booking|reserve|reservation|request|rent it|take it|sign me up|let'?s do it|go ahead|proceed)\b/i;
const YES = /^(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|do it|sounds good|let'?s do it|that works|perfect)\b/i;
const PRICE = /\b(price|prices|cost|costs|how much|quote|rate|rates|per day|a day|available|availability|free|open|cheap|cheapest|rent|renting|need a car|looking for|want a car|get a car|hire)\b/i;
const FLEET = /\b(what cars|which cars|your cars|your fleet|fleet|options|what do you have|what('s| is) available|cheapest|suv|minivan|sedan|truck|seats?|seater|passengers|people)\b/i;
const THANKS = /^(thanks|thank you|thx|ty|great thanks|perfect thanks|ok thanks|cool thanks|bye|goodbye|that'?s all|no thanks|all good)\b/i;
const GREET = /^(hi|hello|hey|hiya|good (morning|afternoon|evening)|yo|salam|assalam\S*|as-?salam\S*)\b[\s!.,?]*$/i;

const carLine = (c: FleetCar) => `${c.name} (${c.seats} seats, ${c.class}) from ${money(c.daily_rate_cents)} a day, Deposit ${money(c.deposit_cents)}`;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

function missingWords(missing: string[]): string {
  return missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]!;
}

/** The next step for one visitor message, from the facts, the conversation and the results of the tools already run this turn. */
function planStepRaw(f: ChatFacts, input: AgentInput, st: ToolState = {}): Step {
  const text = input.text.trim();
  const slots = slotsOf(f, input);
  const open = f.fleet.filter((c) => c.taking_requests !== false);

  // after a tool: say what it returned
  if (st.quote) {
    const { car, q, from, to } = st.quote;
    return { action: 'reply', reply: `The ${car.name} from ${from} to ${to}: ${q.billable_days} days, ${money(q.total_cents ?? 0)} in total with HST, Deposit ${money(q.deposit_cents ?? 0)}${q.km_allowance_total ? `, ${q.km_allowance_total} km included` : ''}. This is an estimate, not a final price: it may go up or down in the offer a salesperson sends you. Want me to start a booking request (it is not a booking)? I need your full name, email and phone.` };
  }
  if (st.quoteFailed) return { action: 'reply', reply: `The ${st.quoteFailed.car.name} is not free for those dates${st.quoteFailed.message ? ` (${st.quoteFailed.message.slice(0, 140)})` : ''}. I can check which other cars are free: tell me and I will search the same dates.` };
  if (st.rows) {
    const { from, to } = st.rows;
    // REQ-1145: the class or make asked for, checked here too (the search's own class filter is wider than the words)
    const asked = slots.make ?? slots.cls;
    const fit = st.rows.rows.filter((x) => (!slots.make || x.make.toLowerCase() === slots.make)
      && (!slots.cls || x.vehicle_class.toLowerCase().includes(slots.cls) || `${x.make} ${x.model}`.toLowerCase().includes(slots.cls)));
    if (asked && !fit.length && st.rows.rows.length) {
      const near = st.rows.rows.slice(0, 3).map((x) => `${x.vehicle_year} ${x.make} ${x.model}: ${money(x.total_cents)} in total with HST`).join('; ');
      return { action: 'reply', reply: `No ${slots.make ? makeWord(slots.make) : slots.cls} is free from ${from} to ${to}. Free on those dates: ${near}. These are estimates, not final prices.` };
    }
    const rows = asked ? fit : st.rows.rows;
    if (!rows.length) return { action: 'reply', reply: `No car is free from ${from} to ${to}. Try other dates, or send a booking request and a salesperson will look for a car.` };
    const list = rows.slice(0, 4).map((x) => `${x.vehicle_year} ${x.make} ${x.model} (${x.seats} seats): ${money(x.total_cents)} in total with HST for ${x.billable_days} days, Deposit ${money(x.deposit_cents)}`).join('; ');
    return { action: 'reply', reply: `Free from ${from} to ${to}: ${list}${rows.length > 4 ? `; and ${rows.length - 4} more` : ''}. These are estimates, not final prices. Tell me which car you want and I can start a booking request (it is not a booking).` };
  }

  if (needsPerson(text)) return { action: 'handoff', reason: 'a question the rules do not cover', retry: true, reply: 'A team member will answer that.' };
  const lastBody = lastAi(input.history)?.body ?? '';
  const offered = /start a booking request|booking request/i.test(lastBody);
  const wantsBook = BOOK.test(text) || (offered && YES.test(text)) || (offered && !!contactIn(text).email);
  const asksPrice = PRICE.test(text) || FLEET.test(text) || !!slots.make;
  const contactPhase = offered || /full name|your name|email|phone/i.test(lastBody);

  // book: every detail present starts the request, else ask for what is missing
  if (wantsBook || (contactPhase && (slots.email || slots.phone || slots.name))) {
    const missing: string[] = [];
    if (!slots.car) missing.push('which car');
    if (!slots.range) missing.push('the pickup and return dates');
    if (!slots.name) missing.push('your full name');
    if (!slots.email) missing.push('your email');
    if (!slots.phone) missing.push('your phone number');
    if (!missing.length && slots.range!.from < f.today) {
      return { action: 'reply', reply: 'That pickup date has already passed. What pickup and return dates would you like?' };
    }
    if (!missing.length) {
      return { action: 'start_request', car: slots.car!.slug, pickup_date: slots.range!.from, return_date: slots.range!.to, name: slots.name, email: slots.email, phone: slots.phone };
    }
    return { action: 'reply', reply: `Happy to start a booking request (it is not a booking and takes no payment). I still need ${missingWords(missing)}.` };
  }

  // REQ-1145: one date given: it is the pickup, so only the return day is asked for (a visitor who had named the pickup day was
  // asked for both dates again, then "I do not want to repeat myself")
  if (!slots.range && slots.pickup && datesIn(text, f.today).length) {
    if (slots.pickup < f.today) return { action: 'reply', reply: 'That pickup date has already passed. What are your pickup and return dates?' };
    if (/\b(return(ing)?|bring(ing)? (it|the car) back|drop(ping)? (it |the car )?off|until|till|back (on|by))\b/i.test(text) && !/\b(pick(ing)? ?(it |the car )?up|start(ing)?|from)\b/i.test(text)) {
      return { action: 'reply', reply: `Return on ${slots.pickup}, got it. What day would you like to pick the car up? If you already have the car, say so and a team member will help you here.` };
    }
    return { action: 'reply', reply: `Pickup on ${slots.pickup}, got it${slots.car ? `: ${carLine(slots.car)}` : ''}. What day will you bring the car back? Then I check it is free and give you the total with HST.` };
  }

  // a price or availability, with the dates known
  if (slots.range && (asksPrice || slots.car || datesIn(text, f.today).length)) {
    const { from, to } = slots.range;
    if (from < f.today) return { action: 'reply', reply: 'That pickup date has already passed. What are your pickup and return dates?' };
    if (slots.car && !slots.cls && !slots.seats) return { action: 'quote', car: slots.car.slug, pickup_date: from, return_date: to };
    return { action: 'search_cars', pickup_date: from, return_date: to, ...(slots.seats ? { seats: slots.seats } : {}), ...(slots.cls ? { class: slots.cls } : {}) };
  }
  // the car in the conversation answers only a message about a car (REQ-1158: "can you call" got the Maybach pitch again)
  const aboutCar = carsNamed(f, text).length > 0 || codesIn(text).length > 0;
  if (asksPrice || (slots.car && aboutCar)) {
    if (slots.car) {
      return { action: 'reply', reply: `${aboutCar ? 'Good pick. ' : ''}${cap(carLine(slots.car))}. What are your pickup and return dates? I will check it is free and give you the total with HST.` };
    }
    // a size or class asked for
    let pool = open;
    if (slots.seats) pool = pool.filter((c) => c.seats >= slots.seats!);
    if (slots.cls) pool = pool.filter((c) => c.class.toLowerCase().includes(slots.cls!) || c.name.toLowerCase().includes(slots.cls!));
    if (slots.make) pool = pool.filter((c) => makeOf(c.name) === slots.make);
    // nothing of that type or size: say so plainly and offer the closest (the most seats, then the lowest price)
    const none = !pool.length && !!(slots.seats || slots.cls || slots.make);
    if (none) pool = [...open].sort((a, b) => b.seats - a.seats || a.daily_rate_cents - b.daily_rate_cents);
    else if (!pool.length) pool = open;
    const shown = (none ? pool : [...pool].sort((a, b) => a.daily_rate_cents - b.daily_rate_cents)).filter((c) => !c.sample).slice(0, 4);
    const sorry = none ? `We have no ${slots.seats ? `${slots.seats}-seat` : slots.make ? makeWord(slots.make) : slots.cls} available right now. The closest we have: ` : '';
    if (shown.length) return { action: 'reply', reply: `${sorry}${shown.map(carLine).join('; ')}. What are your pickup and return dates? I will check which are free and give you the total with HST.` };
  }

  if (THANKS.test(text)) return { action: 'reply', reply: 'You are welcome. Ask here any time, or send a booking request on the car\'s page.' };
  // REQ-1145: a bare "yes" to our own greeting went to a person
  if (GREET.test(text) || (YES.test(text) && text.length <= 12)) return { action: 'reply', reply: 'Hello! I can give you a price, check which cars are free on your dates, or start a booking request. Which car and dates?' };
  if (slots.range) return { action: 'search_cars', pickup_date: slots.range.from, return_date: slots.range.to };
  // nothing we understand: a person answers
  return { action: 'handoff', reason: 'no rule matched the question', retry: true, reply: 'A team member will help you with that.' };
}

/** REQ-1158: never say the same thing twice in a row. A reply that starts like the assistant's last one is replaced by a short
 *  way forward, so a visitor who asked something else is not given the same pitch again. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const norm60 = (s: string) => norm(s).slice(0, 60);
export function planStep(f: ChatFacts, input: AgentInput, st: ToolState = {}): Step {
  const s = planStepRaw(f, input, st);
  if (s.action !== 'reply' || !s.reply) return s;
  const prev = lastAi(input.history)?.body;
  // a price or a list is compared whole (other times change only the total): the same question again gets a short way forward
  if (st.quote || st.rows || st.quoteFailed) {
    if (prev && norm(prev).startsWith(norm(s.reply))) return { action: 'reply', reply: 'Same as just above for those dates. Want me to start a booking request? I need your full name, email and phone, or other dates to check.' };
    return s;
  }
  if (prev && norm60(prev) === norm60(s.reply)) {
    return { action: 'reply', reply: 'I do not want to repeat myself. Tell me what you need: a price on your dates, which cars are free, or how booking works. Or tap Talk to a person and a team member will help.' };
  }
  return s;
}

export const CONTACT_PROMPT = CONTACT_ASK;
