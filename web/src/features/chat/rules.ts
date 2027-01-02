// REQ-835: the live chat's planner in plain code. It does what the model did in runAgent: read the visitor's message and the
// conversation, then choose the next step (reply, quote, search_cars, start_request or handoff). No model call, so a slow or
// busy server model can never leave a visitor waiting. Every price still comes from the database's pricing functions through the
// same tools, and every reply still passes checkReply (guardrails.ts). A message no rule understands is handed to a person.
import { withArticle } from '../../lib/article.ts';
import { carByCode, codesIn, CONTACT_ASK, quoteWords, type AgentInput, type ChatFacts, type FleetCar, type QuoteResult, type SearchRow, type Step, type Turn } from './agent.ts';
import { money, needsPerson } from './guardrails.ts';
import type { ShownCar } from './ui.ts';
import { kmWords, policyExtra } from './policy.ts';
import { canonMake, carsAsked, kindOf, makeOf, plain, type CarsAsked, type Kind } from './words.ts';
import { addDays, datesIn, dayWords, daysBetween, lengthIn, rangeIn, spanWords, timesIn, type Times } from './when.ts';
export { addDays, datesIn, lengthIn, rangeIn } from './when.ts';

export interface ToolState {
  quote?: { car: FleetCar; q: QuoteResult; from: string; to: string; times?: Times };
  quoteFailed?: { car: FleetCar; message: string; busy?: boolean };
  /** `wide`: searched with no filter, after nothing matched what was asked. */
  rows?: { rows: SearchRow[]; from: string; to: string; times?: Times; wide?: boolean };
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
export function contactIn(text: string): { email?: string; phone?: string } {
  const e = text.match(EMAIL)?.[0];
  const p = text.replace(EMAIL, ' ').match(PHONE)?.[0];
  return { ...(e ? { email: e.toLowerCase() } : {}), ...(p ? { phone: p.replace(/[^\d+]/g, '') } : {}) };
}
const NAMEWORD = /^[A-Za-zÀ-ÿ'’-]{2,24}$/;
const NOT_NAME = new Set(['yes', 'no', 'ok', 'okay', 'sure', 'thanks', 'thank', 'hello', 'hi', 'hey', 'please', 'tomorrow', 'today', 'looking', 'for', 'in', 'interested', 'good', 'fine', 'great', 'wondering', 'just', 'trying', 'not', 'a', 'the', 'new', 'here', 'back', 'from', 'to', 'at', 'on', 'next', 'this', 'that', 'also', 'still', 'only', 'ready', 'about', 'with', 'planning', 'needing', 'need', 'want', 'wanting', 'going', 'coming', 'booking', 'how', 'what', 'when', 'where', 'why', 'who', 'which', 'can', 'could', 'do', 'does', 'is', 'are', 'will', 'would', 'any', 'many', 'much', 'friday', 'monday', 'tuesday', 'wednesday', 'thursday', 'saturday', 'sunday']);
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

/** What the visitor wrote so far, oldest first, this message last. The stored history already ends with it: read once, or one date said twice reads as two. */
const visitorTexts = (input: AgentInput) => {
  const said = input.history.filter((t) => t.sender === 'visitor').map((t) => t.body);
  if (said[said.length - 1]?.trim() === input.text.trim()) said.pop();
  return [...said, input.text];
};
const lastAi = (history: Turn[]) => [...history].reverse().find((t) => t.sender === 'ai' && !(t.meta as { greeting?: boolean } | undefined)?.greeting);

/** What the assistant said just before each of those messages, in the same order ("What day will you bring the car back?"). */
function before(input: AgentInput): string[] {
  const out = [''];
  for (const m of input.history) if (m.sender === 'visitor') out.push(''); else if (m.sender === 'ai') out[out.length - 1] = m.body;
  return out.slice(0, visitorTexts(input).length);
}

const TIERS = ['economy', 'standard', 'premium', 'luxury', 'exotic'];
const CLASSES: Array<[string, RegExp]> = [
  ['minivan', /\b(mini ?vans?|vans?)\b/], ['suv', /\b(suvs?|crossovers?|4x4|awd)\b/], ['truck', /\b(trucks?|pick ?up trucks?)\b/], ['sedan', /\bsedans?\b/], ['convertible', /\b(convertibles?|cabriolets?|cabrio|drop ?top|topless)\b/], ['coupe', /\bcoupes?\b/],
  ['economy', /\b(economy|economic(al)?|compact|basic car|small car|budget car)\b/], ['luxury', /\b(luxury|luxurious|fancy)\b/], ['premium', /\bpremium\b/], ['exotic', /\b(exotics?|supercars?|super car|sports? ?cars?)\b/], ['standard', /\b(standard|mid ?size) (car|class)\b/]
];
/** The class code the search knows for a class word. */
const CODE: Record<string, string> = { minivan: 'van', truck: 'pickup' };
/** Seats asked for: "7 seater", "7-seat", "fit 6 people", "family of 5", "we are 8", "2 adults and 3 kids". */
export function seatsIn(text: string): number | undefined {
  const t = plain(text);
  const both = t.match(/\b(\d{1,2})\s*adults?\b.{0,12}?\b(\d{1,2})\s*(?:kids?|children|child|babies|baby)\b/);
  const n = both ? Number(both[1]) + Number(both[2]) : Number(t.match(/\b(\d{1,2})\s*(?:\+|plus|or more)?[\s-]*(?:seats?|seater|people|adults|of us|friends)\b/)?.[1] ?? t.match(/\b(?:family|group|party) of (\d{1,2})\b|\bwe(?: a|')re (\d{1,2})\b(?!\s*(?:min|hour|day|km))|\b(?:fits?|seats?|for) (\d{1,2})(?=\s*$|\s*[,.?!]|\s+(?:from|on|dec|jan|please))/)?.slice(1).find(Boolean));
  return n >= 2 && n <= 60 ? n : undefined;
}
/** The most a day costs in the visitor's words ("under $50 a day", "price between 30 and 45"), in cents. */
export function budgetIn(text: string): number | undefined {
  const t = plain(text);
  if (!/\$|\b(price|dollars?|bucks|budget|a day|per day|daily|cad)\b/.test(t)) return undefined;
  const m = t.match(/\b(?:between|from)?\s*\$?\s*(\d{2,4})\s*(?:-|to|and|\s)\s*\$?\s*(\d{2,4})\s*(?:\$|dollars|bucks|a day|per day|cad|$)/) ?? t.match(/\b(?:under|below|less than|max(?:imum)?|up to|budget(?: is| of|:)?|around|about|not more than)\s*(?:of |is )?\$?\s*(\d{2,4})\b(?!\s*(?:km|people|min|year|days|seat|th|st))/);
  const n = Number(m?.[2] ?? m?.[1]);
  return n >= 15 && n <= 5000 ? n * 100 : undefined;
}

export interface Slots {
  car?: FleetCar; /** every car of the model named, when there are several */ cars?: FleetCar[]; /** a model or make we do not have */ missing?: CarsAsked['missing'];
  range?: { from: string; to: string }; pickup?: string; back?: string; times?: Times; name?: string; email?: string; phone?: string;
  seats?: number; cls?: string; make?: string; makeName?: string; electric?: boolean; budget?: number;
}
const ANY = /\b(any|other|another|different|all|which|what) (cars?|one|ones|type|kind|vehicles?|options?|models?|else)\b|\b(something else|anything|doesn'?t matter|whatever|others)\b/;
/** "how do I charge the electric car" asks no electric car. */
const CHARGING = /\bcharg(e|ing|er)\b/;
/** REQ-1429: a list without the cars the visitor turned down on a card, the liked ones first. A car or model they name stays. `lift` false keeps the given order (the nearest match). */
function preferred<T>(input: AgentInput, list: T[], slug: (x: T) => string, named: boolean, lift = true): T[] {
  if (named) return list;
  const out = list.filter((x) => !input.passed?.includes(slug(x)));
  return lift ? [...out].sort((a, b) => Number(!!input.liked?.includes(slug(b))) - Number(!!input.liked?.includes(slug(a)))) : out;
}
const RETURN = /\b(return(ing)?|bring(ing)? (it|the car|her) back|drop(ping)? (it |the car )?off|until|till|back (on|by))\b/;
const PICKUP = /\b(pick(ing)? ?(it |the car )?up|start(ing)?|from)\b/;
const ORDINAL = /\b(?:the )?(first|1st|second|2nd|third|3rd|fourth|4th|last|cheapest|lowest)(?: (?:one|car|option|price))?\b/;

/** The dates of the conversation, oldest message to newest: a range, or the one day given so far. */
function datesOf(f: ChatFacts, input: AgentInput): Pick<Slots, 'range' | 'pickup' | 'back' | 'times'> {
  const said = visitorTexts(input);
  let from: string | undefined, to: string | undefined, times: Times | undefined;
  const asks = before(input);
  for (const [i, text] of said.entries()) {
    const t = plain(text), r = rangeIn(text, f.today), d = datesIn(text, f.today), n2 = lengthIn(text), at = timesIn(text);
    if (at.pickup || at.return) times = { ...(r || d.length ? {} : times), ...at };
    if (r) { [from, to] = [r.from, r.to]; continue; }
    if (d.length === 1) {
      const day = d[0]!;
      const isBack = (RETURN.test(t) && !PICKUP.test(t)) || (/bring the car back/i.test(asks[i]!) && !PICKUP.test(t));
      if (isBack) { to = day; if (from && from > to) from = undefined; }
      else if (from && to && (day === from || day === to)) { /* a day already known, said again */ }
      else if (from && !to && day > from && !PICKUP.test(t)) to = day;
      else { from = day; if (to && to < from) to = undefined; else if (to && !/pick the car up/i.test(asks[i]!) && !PICKUP.test(t)) to = undefined; }
    } else if (n2 && from && (!to || /\b(instead|make it|actually|only|just|what about|how about|for)\b/.test(t))) to = addDays(from, n2);
  }
  if (times && !times.pickup && !times.return) times = undefined;
  if (from && to) return { range: { from, to }, ...(times ? { times } : {}) };
  return { ...(from ? { pickup: from } : {}), ...(to ? { back: to } : {}), ...(times ? { times } : {}) };
}

/** The cars an answer of ours listed, in its order: by car code, else by the longest name in each part. */
function listedCars(f: ChatFacts, listed: string): FleetCar[] {
  return listed.split(/[;\n]/).map((part) => codesIn(part).map((x) => carByCode(f, x)).find(Boolean)
    ?? f.fleet.filter((c) => part.includes(c.name)).sort((a, b) => b.name.length - a.name.length)[0]).filter((c) => c !== undefined);
}
/** The car's name, with its car code when two cars in the list have the same name. */
const labelOf = (c: FleetCar, shown: FleetCar[]) => (c.code && shown.filter((x) => x.name === c.name).length > 1 ? `${c.name}, car code ${c.code}` : c.name);

/** What the conversation has told us so far, newest message first. */
export function slotsOf(f: ChatFacts, input: AgentInput): Slots {
  const texts = visitorTexts(input);
  const s: Slots = { ...datesOf(f, input) };
  const lists = before(input).reverse();
  let settled = false; // a car, a model or "any car" said: what older messages asked for no longer counts
  for (const [k, text] of [...texts].reverse().entries()) {
    const t = plain(text);
    const c = contactIn(text);
    if (!s.email && c.email) s.email = c.email;
    if (!s.phone && c.phone) s.phone = c.phone;
    if (settled) continue;
    const code = codesIn(text).map((x) => carByCode(f, x)).find(Boolean);
    const asked = carsAsked(f.fleet, text);
    // "the second one" of the cars just listed
    const listed = lists[k] ?? '';
    const pick = !asked.cars.length && !asked.make && /\$/.test(listed) ? ORDINAL.exec(t)?.[1] : undefined;
    const options = !asked.cars.length && !asked.make && /\$/.test(listed) ? listedCars(f, listed) : [];
    // "v8", "the white one": the word that sets one of those cars apart
    const words = options.length > 1 && !pick && t.split(/\s+/).length <= 5 && !datesIn(text, f.today).length ? t.split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^(the|one|car|for|and|my|is|it|ok|yes|please|with|want|have)$/.test(w)) : [];
    const apart = words.length ? options.filter((o) => words.some((w) => ` ${plain(o.name).replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${w} `))) : [];
    const chosen = pick ? options[pick === 'last' ? options.length - 1 : /^(2|sec)/.test(pick) ? 1 : /^(3|th)/.test(pick) ? 2 : /^(4|fo)/.test(pick) ? 3 : 0] : apart.length === 1 ? apart[0] : undefined;
    const cars = code ? [code] : chosen ? [chosen] : asked.cars;
    const cls = CLASSES.find(([, re]) => re.test(t.replace(/\bpick ?up\b(?! truck)/g, ' ')))?.[0];
    const seats = seatsIn(text), budget = budgetIn(text);
    const naming = cars.length || asked.missing;
    if (naming && !s.make && !s.cls && s.seats === undefined) {
      if (cars.length === 1) s.car = cars[0]; else if (cars.length) s.cars = cars;
      if (asked.missing) s.missing = asked.missing;
    }
    if (!s.make && asked.make?.have && !naming) { s.make = asked.make.canon; s.makeName = asked.make.name; }
    // "BMW" after "economy" is a BMW; "BMW" after "SUV" is a BMW SUV
    if (!s.cls && cls && !naming && !(s.make && k > 0 && TIERS.includes(cls))) s.cls = cls;
    if (s.seats === undefined && seats && (!naming || k === 0)) s.seats = seats;
    if (s.budget === undefined && budget) s.budget = budget;
    if (!naming && /\b(electric|evs?)\b/.test(t) && !CHARGING.test(t)) s.electric = true;
    if (naming || (ANY.test(t) && !(k === 0 && (seats || cls || asked.make)))) settled = true;
  }
  if (!s.car && !s.cars && !s.missing && !s.make && !s.cls && !s.seats && !s.electric && !s.budget && !(settled || ANY.test(plain(input.text)))) {
    const ai = [...input.history].reverse().find((t) => t.sender === 'ai' && typeof (t.meta as { car?: string } | undefined)?.car === 'string');
    const slug = (ai?.meta as { car?: string } | undefined)?.car ?? input.car;
    s.car = f.fleet.find((c) => c.slug === slug);
  }
  // "Tesla" said, one Tesla priced, nothing else asked for since: that car it is
  if (!s.car && !s.cars && !s.missing && (s.make || s.cls || s.seats)) {
    const at = input.history.findLastIndex((m) => m.sender === 'ai' && typeof (m.meta as { car?: string } | undefined)?.car === 'string');
    const c = at < 0 ? undefined : f.fleet.find((x) => x.slug === (input.history[at]!.meta as { car?: string }).car);
    const since = [...input.history.slice(at + 1).filter((m) => m.sender === 'visitor').map((m) => m.body), input.text];
    if (c && fits(f, s, c) && !since.some((x) => { const w = carsAsked(f.fleet, x), t = plain(x); return w.make || w.missing || w.cars.length || seatsIn(x) || ANY.test(t) || CLASSES.some(([, re]) => re.test(t)); })) s.car = c;
  }
  // "this one" on a car's page is that car
  if (!s.car && input.car && /\bthis (car|one|vehicle|suv)\b/i.test(input.text)) { s.car = f.fleet.find((c) => c.slug === input.car); if (s.car) { delete s.make; delete s.cls; delete s.cars; delete s.missing; } }
  // a name: from "my name is", or the bare reply to the assistant's own question
  for (const [i, body] of texts.entries()) { const n = nameIn(body, /\bname\b/i.test(lists[texts.length - 1 - i] ?? '')); if (n) s.name = n; }
  if (!s.name && input.name) s.name = input.name;
  if (!s.email && input.email) s.email = input.email;
  if (!s.phone && input.phone) s.phone = input.phone;
  return s;
}

/** REQ-1316: what runAgent needs before the planner: whether this message asks a price on dates (then no general answer replaces it), and the cars it is about. */
export function readAsk(f: ChatFacts, input: AgentInput): { priced: boolean; cars: FleetCar[]; days?: number } {
  const s = slotsOf(f, input), t = plain(input.text);
  const asked = carsAsked(f.fleet, input.text);
  const named = asked.cars.length > 0 || !!asked.make || !!asked.missing || codesIn(input.text).length > 0;
  const now = !!rangeIn(input.text, f.today);
  const cars = s.car ? [s.car] : s.cars ?? [];
  // "how many km with the Forte" on known dates: the quote has the kilometres and the price of an extra one
  const km = KM.test(t) && !!s.range && !!s.car;
  return { priced: km || (now && (named || !!seatsIn(input.text) || CLASSES.some(([, re]) => re.test(t)) || /\b(how much|price|cost|total|available|free|need|want|looking|rent|rental|cars?|vehicle)\b/.test(t) || !!timesIn(input.text).pickup) && !EXISTING.test(t)), cars, ...(s.range ? { days: Math.max(1, daysBetween(s.range.from, s.range.to)) } : {}) };
}
/** Whether this message continues a car chosen before it (so "v8" picks from our list, and "ok" does not). */
const carsAskedBefore = (f: ChatFacts, input: AgentInput) => { const last = [...input.history].reverse().find((m) => m.sender === 'visitor' && m.body.trim() !== input.text.trim()); return !!last && slotsOf(f, { ...input, text: last.body, history: input.history.slice(0, input.history.lastIndexOf(last)) }).car !== undefined; };
/** A question about a rental they already have, not a new price. */
const EXISTING = /\b(extend|extension|longer|change|reschedule|move|my (booking|rental|reservation|request|offer)|already (have|got|booked))\b/;
export const KM = /\b(kms?|kilomet\w*|mileage|unlimited|miles)\b/;

const BOOK = /\b(book|booking|reserve|reservation|request|rent it|take it|i'?ll take|sign me up|let'?s do it|go ahead|proceed)\b/i;
const NOT_BOOK = /\b(not|don'?t|do not|never|without)\b[^.?!]{0,30}\b(book|booking|reserv\w*|request)\b|\b(my|the|a|an) (booking|reservation|request) (is|was|has|for)\b/i;
const YES = /^(yes|yeah|yea|ya|yep|yup|yess+|sure|ok|okay|okey|k|please|go ahead|do it|sounds good|let'?s do it|that works|perfect|great|of course|correct|right|oui|si)\b/i;
const ONLY_YES = /^(?:(?:yes|yeah|yea|ya|yep|yup|yess+|sure|ok|okay|okey|k|please|plz|pls|go ahead|do it|sounds good|that works|perfect|great|of course|correct|right|oui|si|cool|alright|i do|i would|i am)[\s,.!]*)+$/i;
const ONLY_NO = /^(no|nope|nah|not now|not yet|no need|non|never ?mind|nvm|forget it)[\s,.!]*$/i;
const PRICE = /\b(price|prices|cost|costs|how much|quote|rate|rates|per day|a day|available|availability|free|open|cheap|cheaper|cheapest|lowest|rent|renting|rental|need a (?:[a-z]+ )?car|looking for|want a (?:[a-z]+ )?car|get a car|hire|car for|looking (?:for|4)|(?:need|want|get) (?:a |an |some |this |that )?(?:[a-z]+ )?(?:car|vehicle))\b/i;
const FLEET = /\b(what cars|which cars|your cars|your fleet|fleet|options|what do you have|what('s| is) available|cheapest|seats?|seater|passengers|people|do you have|recommend\w*|popular|suggest\w*)\b/i;
const THANKS = /^(?:(?:ok|okay|k|cool|great|perfect|alright|awesome|no|yes|good|nice)[\s,.!]*)?(thanks?|thank ?(you|u)|thankyou|thx|tnx|ty|tysm|merci|gracias|appreciate (it|that)|bye|goodbye|good ?night|that'?s all|that is all|all good|i'?m good|have a (good|nice|great) (day|one|night|evening))\b/i;
const GREET = /^(hi+|hello+|hey+|hiya|good (morning|afternoon|evening|day)|yo+|sup|what'?s (?:up|good)|whats ?up|wass?up|salam|assalam\S*|as-?salam\S*|bonjour|bonsoir|salut|allo|hola|namaste|sat sri akal)\b[\s!.,?]*((there|guys|all|team|sir|bro|what'?s (?:up|good)|carmacars|carma cars|how are you|how'?s it going|ca va|comment (ca va|allez[- ]vous))\b[\s!.,?]*)*$/i;
const FRENCH = /\b(bonjour|bonsoir|salut|merci|voiture|louer|je (veux|voudrais|cherche|suis)|combien|avez[- ]vous|est[- ]ce que|s'il vous)\b/i;
const INSULT = /\b(stupid|idiots?|useless|dumb|trash|garbage|sucks?|fuck\w*|shit\w*|wtf|bs|bullshit|annoying|joke)\b/i;

const seatsWords = (c: { seats: number | null }) => (c.seats ? `${c.seats} seats` : '');
const carLine = (c: FleetCar, _i?: number, shown: FleetCar[] = []) => `${labelOf(c, shown)} (${[seatsWords(c), c.class].filter(Boolean).join(', ')}) from ${money(c.daily_rate_cents)} a day, Deposit ${money(c.deposit_cents)}`;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const days = (n?: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** One car a line: easier to read on a phone than one long sentence. */
const lines = (xs: string[]) => `\n${xs.map((x) => `\u2022 ${x}`).join('\n')}\n`;
const list = (xs: string[], word: string) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}` : xs[0]!);
const missingWords = (missing: string[]) => list(missing, 'and');

const classFits = (cls: string, c: Pick<FleetCar, 'class' | 'name'>, kind?: Kind) => {
  const cl = c.class.toLowerCase();
  if (cls === 'suv') return cl.includes('suv') || kind === 'suv';
  if (cls === 'minivan') return cl.includes('van') || kind === 'van';
  if (cls === 'truck') return /pickup|truck/.test(cl) || kind === 'pickup';
  if (TIERS.includes(cls)) return cl.includes(cls);
  if (cls === 'sedan') return /sedan/i.test(`${cl} ${c.name}`) || kind === 'sedan' || kind === 'small';
  return cl.includes(cls) || new RegExp(cls === 'convertible' ? 'convertible|cabrio|spyder|spider|soft top' : cls).test(c.name.toLowerCase());
};
/** Does this car fit what was asked: the model, the make, at least the seats, the class, electric, the most a day? A car with unknown seats never fits a number of seats. */
function fits(f: ChatFacts, s: Slots, c: FleetCar, searched = false): boolean {
  if (s.cars && !s.cars.some((x) => x.slug === c.slug)) return false;
  if (s.missing) return false;
  if (s.car && !s.cars && s.car.slug !== c.slug) return false;
  if (s.seats && !(c.seats >= s.seats)) return false;
  if (s.make && makeOf(f.fleet, c) !== s.make) return false;
  if (s.electric && c.fuel !== 'electric') return false;
  if (s.budget && c.daily_rate_cents > s.budget) return false;
  return !s.cls || searched || classFits(s.cls, c, kindOf(f.fleet, c));
}
const wantsType = (s: Slots) => !!(s.cars || s.missing || s.make || s.cls || s.seats || s.electric || s.budget);
/** "7-seat SUV", "BMW", "Kia Forte", "electric car". */
function askedWords(s: Slots): string {
  if (s.missing) return s.missing.name;
  if (s.cars) return s.cars[0]!.name.replace(/^\d{4}\s+/, '').split(' ').slice(0, 2).join(' ');
  const parts = [s.seats ? `${s.seats}-seat` : '', s.electric ? 'electric' : '', s.cls && TIERS.includes(s.cls) ? s.cls : '', s.makeName ?? '', s.cls && !TIERS.includes(s.cls) ? (s.cls === 'suv' ? 'SUV' : s.cls) : ''].filter(Boolean);
  if (!s.makeName && !(s.cls && !TIERS.includes(s.cls))) parts.push('car');
  return parts.join(' ') + (s.budget ? ' at that price' : '');
}
/** The nearest cars to what was asked and is not there: the most seats when seats were asked, the same kind of car, the same make, then the price. */
function nearest(f: ChatFacts, s: Slots, pool: FleetCar[]): FleetCar[] {
  const kind = s.missing?.kind ?? (s.cars ? kindOf(f.fleet, s.cars[0]!) : s.car ? kindOf(f.fleet, s.car) : undefined);
  const near = (c: FleetCar) => {
    const k = kindOf(f.fleet, c);
    const like = !!kind && (k === kind || (kind === 'sport' && (k === 'exotic' || /convertible|coupe/i.test(c.name))) || (kind === 'exotic' && k === 'sport') || (kind === 'van' && c.seats >= 7));
    return (kind && k === kind ? 5 : like ? 3 : 0) + (s.missing && makeOf(f.fleet, c) === s.missing.make ? 1 : 0) + (s.make && makeOf(f.fleet, c) === s.make ? 2 : 0) + (s.cls && classFits(s.cls, c, k) ? 3 : 0) + ((s.electric || s.missing?.make === 'tesla') && c.fuel === 'electric' ? 3 : 0);
  };
  return [...pool].sort((a, b) => (s.seats ? (Math.min(b.seats ?? 0, s.seats) - Math.min(a.seats ?? 0, s.seats)) : 0) || near(b) - near(a) || a.daily_rate_cents - b.daily_rate_cents);
}

const DATES_ASK = 'What are your pickup and return dates? I will check it is available and give you the total with HST.';
const DATES_ASK_LIST = 'What are your pickup and return dates? I will check which are available and give you the total with HST.';

const ALL_PASSED = 'You said no to every car that fits. Tap Undo on a card, name a car, or tell me other dates or a type.';

/** The reply after a search: only cars that fit what was asked, or plainly that there is none and the nearest that are free. */
function rowsReply(f: ChatFacts, input: AgentInput, slots: Slots, rows: NonNullable<ToolState['rows']>, failed: ToolState['quoteFailed']): Step {
  const when = spanWords(rows.from, rows.to, rows.times, f.today);
  const bySlug = new Map(f.fleet.map((c) => [c.slug, c]));
  // the car's name as its page shows it ("Hyundai Santa Fe"); the search splits it into parts
  const all = rows.rows.map((x) => { const c = bySlug.get(x.slug); return { x, c: c ?? { slug: x.slug, name: `${x.vehicle_year ?? ''} ${x.make} ${x.model}`.trim(), class: x.vehicle_class, seats: x.seats, daily_rate_cents: x.daily_rate_cents, deposit_cents: x.deposit_cents, fuel: '', transmission: '', vehicle_id: '' } as FleetCar }; });
  const line = ({ x, c }: (typeof all)[number], _i: number, shown: typeof all) => `${labelOf(c, shown.map((r) => r.c))}${seatsWords(c) ? ` (${seatsWords(c)})` : ''}: ${money(x.total_cents)} in total with HST for ${days(x.billable_days)}, Deposit ${money(x.deposit_cents)}`;
  const inFleet = (c: FleetCar) => bySlug.has(c.slug);
  const fit = failed ? [] : all.filter(({ c, x }) => (inFleet(c) ? fits(f, slots, c, !rows.wide && !!slots.cls && !TIERS.includes(slots.cls)) : (!slots.make || canonMake(x.make) === slots.make) && (!slots.seats || x.seats >= slots.seats) && !slots.cars && !slots.missing && (!slots.cls || classFits(slots.cls, c))));
  const tail = 'These are estimates, not final prices.';
  const card = ({ x, c }: (typeof all)[number]): ShownCar => ({ slug: c.slug, total_cents: x.total_cents, days: x.billable_days, deposit_cents: x.deposit_cents });
  if (fit.length) {
    const cheap = /\b(cheap\w*|lowest)\b/.test(plain(input.text));
    const best = preferred(input, fit, (r) => r.c.slug, !!(slots.car || slots.cars), !cheap);
    if (!best.length) return { action: 'reply', reply: ALL_PASSED };
    return { action: 'reply', reply: `${cheap ? `The lowest prices available ${when}` : `Available ${when}`}:${lines([...best.slice(0, 4).map(line), ...(best.length > 4 ? [`and ${best.length - 4} more`] : [])])}${tail} Tell me which car you want and I can start a booking request (it is not a booking).`, cars: best.slice(0, 4).map(card) };
  }
  if (!all.length) return { action: 'reply', reply: `No car is available from ${when}. Try other dates, or send a booking request and we will look for a car.` };
  const order = nearest(f, failed ? { car: failed.car } : slots, all.map((r) => r.c));
  const shown = preferred(input, order.filter((c) => !failed || c.slug !== failed.car.slug), (c) => c.slug, false, false).slice(0, 3).map((c) => all.find((r) => r.c === c)!);
  const none = failed ? `${KM.test(plain(input.text)) ? `${kmWords(f, { cars: [failed.car] })} ` : ''}The ${failed.car.name} is not available from ${when}.`
    : slots.missing ? `We do not have ${withArticle(slots.missing.name)} right now.`
    : slots.seats && !f.fleet.some((c) => c.seats >= slots.seats!) ? `We do not have a car with ${slots.seats} seats.` : `No ${askedWords(slots)} is available from ${when}.`;
  if (!shown.length) return { action: 'reply', reply: `${none} ${ALL_PASSED}` };
  return { action: 'reply', reply: `${none} The nearest ${slots.seats ? 'by seats ' : ''}that are available${slots.missing || slots.seats ? ` ${when}` : ' on those dates'}:${lines(shown.map(line))}${tail}`, cars: shown.map(card) };
}

/** The first half hour a car can be ready today, or null when that is past midnight. */
function soonest(now: string, notice: number): string | null {
  const min = Math.ceil((Number(now.slice(0, 2)) * 60 + Number(now.slice(3)) + notice) / 30) * 30;
  return min >= 24 * 60 ? null : `${String(Math.floor(min / 60)).padStart(2, '0')}:${min % 60 ? '30' : '00'}`;
}

/** What a bare "yes" or "no" answers: the question the assistant just asked. */
function yesReply(f: ChatFacts, input: AgentInput, slots: Slots): Step {
  const last = [...input.history].reverse().find((t) => t.sender === 'ai');
  const q = last?.body ?? '';
  const greeting = !!(last?.meta as { greeting?: boolean } | undefined)?.greeting || (!!last && !lastAi(input.history));
  if (/phone number or email to reach you/i.test(q) && !/dates\?|which car/i.test(q)) return { action: 'reply', reply: 'Great. What is the number or email? Type it here and we use it only to answer you.' };
  if (slots.car && (greeting || !slots.range)) return { action: 'reply', reply: `Great. ${cap(carLine(slots.car))}. ${DATES_ASK}`, cars: [{ slug: slots.car.slug }] };
  if (/which car you want/i.test(q)) return { action: 'reply', reply: 'Great. Which one? Write its name, or "the first one".' };
  if (slots.range) return { action: 'reply', reply: `Great. For ${spanWords(slots.range.from, slots.range.to, slots.times, f.today)}, which car or what size do you need?` };
  return { action: 'reply', reply: 'Great. What are your pickup and return dates, and which car or how many seats do you need?' };
}

/** The next step for one visitor message, from the facts, the conversation and the results of the tools already run this turn. */
function planStepRaw(f: ChatFacts, input: AgentInput, st: ToolState = {}): Step {
  const text = input.text.trim(), t = plain(text);
  const slots = slotsOf(f, input);
  const open = f.fleet.filter((c) => c.taking_requests !== false);

  // after a tool: say what it returned
  if (st.quote) return { action: 'reply', reply: quoteWords(st.quote.car, st.quote.q, spanWords(st.quote.from, st.quote.to, st.quote.times, f.today)), cars: [{ slug: st.quote.car.slug, total_cents: st.quote.q.total_cents, days: st.quote.q.billable_days, deposit_cents: st.quote.q.deposit_cents }] };
  if (st.rows) {
    if (!st.rows.rows.length && !st.rows.wide && wantsType(slots)) return { action: 'search_cars', pickup_date: st.rows.from, return_date: st.rows.to, wide: true };
    return rowsReply(f, input, slots, st.rows, st.quoteFailed);
  }
  if (st.quoteFailed) {
    // taken on those dates: the nearest cars that are free, at once
    if (st.quoteFailed.busy !== false && slots.range) return { action: 'search_cars', pickup_date: slots.range.from, return_date: slots.range.to, wide: true };
    return { action: 'reply', reply: `The ${st.quoteFailed.car.name} cannot be booked for those dates${st.quoteFailed.message ? `: ${st.quoteFailed.message.replace(/\.$/, '').slice(0, 160)}` : ''}. Tell me other dates or another car and I will check again.` };
  }

  if (needsPerson(text) && !policyExtra(f, text)) return { action: 'handoff', reason: 'a question the rules do not cover', retry: true, reply: 'Leave your phone number or email so we can reach you if you close the chat.' };
  const lastBody = lastAi(input.history)?.body ?? '';
  const contact = contactIn(text);
  const dated = datesIn(text, f.today).length > 0 || (!!lengthIn(text) && !!(slots.range || slots.pickup));
  const namedNow = carsAsked(f.fleet, text);
  const typed = CLASSES.some(([, re]) => re.test(t.replace(/\bpick ?up\b(?! truck)/g, ' '))) || !!seatsIn(text) || !!budgetIn(text) || !!namedNow.make || !!namedNow.missing || /\belectric\b/.test(t);
  const picks = /\$/.test(lastBody) && !!slots.car && !namedNow.cars.length && t.split(/\s+/).length <= 7 && (ORDINAL.test(t) || !carsAskedBefore(f, input));
  const aboutCar = namedNow.cars.length > 0 || codesIn(text).length > 0 || picks || /\bthis (car|one)\b/.test(t);
  // the assistant offered a request, or is collecting its details
  const offered = /start (?:a booking request \(it is not|your booking request)/i.test(lastBody) && /full name, email and phone/i.test(lastBody);
  const collecting = /I still need/i.test(lastBody);
  const gaveName = !!nameIn(text, offered || (collecting && /full name/i.test(lastBody)));
  const wantsBook = (BOOK.test(text) && !NOT_BOOK.test(text)) || (offered && YES.test(text)) || ((offered || collecting) && (!!contact.email || !!contact.phone || gaveName))
    || (collecting && (dated || aboutCar) && !(aboutCar && slots.range && slots.car));

  if (ONLY_NO.test(text)) return { action: 'reply', reply: 'No problem. Ask me anything else, any time: a price on your dates, which cars are available, or how booking works.' };

  // book: every detail present starts the request, else ask for what is missing
  // REQ-1316: "the Hyundai Elantra" when we have three of them: the three are shown to choose from, never "which car" (LC-1838)
  if (wantsBook && !(slots.missing && !slots.car && carsAsked(f.fleet, text).missing) && !(slots.cars && !slots.car && (slots.range || namedNow.cars.length))) {
    const missing: string[] = [];
    if (!slots.car) missing.push('which car');
    if (!slots.range) missing.push(slots.pickup ? 'the return date' : slots.back ? 'the pickup date' : 'the pickup and return dates');
    if (!slots.name) missing.push('your full name');
    if (!slots.email) missing.push('your email');
    if (!slots.phone) missing.push('your phone number');
    if (slots.range && slots.range.from < f.today) return { action: 'reply', reply: 'That pickup date has already passed. What pickup and return dates would you like?' };
    if (!missing.length) {
      return { action: 'start_request', car: slots.car!.slug, pickup_date: slots.range!.from, return_date: slots.range!.to, name: slots.name, email: slots.email, phone: slots.phone, ...(slots.times?.pickup || slots.times?.return ? { note: `Times: ${spanWords(slots.range!.from, slots.range!.to, slots.times)}` } : {}) };
    }
    return { action: 'reply', reply: `${collecting ? 'Thanks. For the booking request' : 'Happy to start a booking request (it is not a booking and takes no payment).'} I still need ${missingWords(missing)}.` };
  }

  if (ONLY_YES.test(text)) return yesReply(f, input, slots);
  // a number or an email on its own, left for us
  if ((contact.phone || contact.email) && !dated && !aboutCar && !typed && !PRICE.test(text)) {
    return { action: 'reply', reply: `Thanks, we have your ${contact.phone && contact.email ? 'phone and email' : contact.phone ? 'number' : 'email'}. ${slots.range ? 'Which car or what size do you need?' : 'Which car or what size do you need, and what are your pickup and return dates?'}` };
  }

  // REQ-1145: one date given: it is the pickup, so only the return day is asked for (a visitor who had named the pickup day was
  // asked for both dates again, then "I do not want to repeat myself")
  if (!slots.range && (slots.pickup || slots.back) && dated) {
    if ((slots.pickup ?? slots.back!) < f.today) return { action: 'reply', reply: 'That date has already passed. What are your pickup and return dates?' };
    if (!slots.pickup) return { action: 'reply', reply: `Return on ${dayWords(slots.back!, f.today)}, got it. What day would you like to pick the car up? If you already have the car, say so and we will help you here.` };
    return { action: 'reply', reply: `Pickup on ${dayWords(slots.pickup, f.today)}, got it${slots.car ? `: ${carLine(slots.car)}` : wantsType(slots) ? `: ${askedWords({ ...slots, missing: undefined })}`.replace(/: car$/, '') : ''}. What day will you bring the car back? Then I check it is available and give you the total with HST.` };
  }

  const asksPrice = PRICE.test(t) || FLEET.test(t) || typed || KM.test(t) || ANY.test(t);
  // a price or availability, with the dates known
  if (slots.range && (asksPrice || aboutCar || dated)) {
    const { from } = slots.range;
    let to = slots.range.to;
    if (from < f.today) return { action: 'reply', reply: 'That pickup date has already passed. What are your pickup and return dates?' };
    const most = f.rules.max_days ?? 30;
    if (daysBetween(from, to) > most) return { action: 'reply', reply: `One booking can run up to ${most} days. Give me a return date within that and I will price it, or tap Talk to a person for a longer rental.` };
    const at: { pickup_time?: string; return_time?: string } = { ...(slots.times?.pickup ? { pickup_time: slots.times.pickup } : {}), ...(slots.times?.return ?? slots.times?.pickup ? { return_time: slots.times?.return ?? slots.times?.pickup } : {}) };
    // a rental that starts today is priced from a time still ahead, with the notice we need
    if (from === f.today && f.now) {
      const soon = soonest(f.now, f.rules.notice_minutes ?? 120);
      if (!soon) return { action: 'reply', reply: `It is too late for a pickup today: we need ${Math.round((f.rules.notice_minutes ?? 120) / 60)} hours to get a car ready. Tomorrow works: what time?` };
      if ((at.pickup_time ?? '10:00') < soon) {
        at.pickup_time = soon;
        const end = slots.times?.hours ? Number(soon.slice(0, 2)) + slots.times.hours : null;
        if (end !== null && end < 24) at.return_time = `${String(end).padStart(2, '0')}${soon.slice(2)}`;
        else if (end !== null) { at.return_time = `${String(end - 24).padStart(2, '0')}${soon.slice(2)}`; to = addDays(from, 1); }
        else if (!slots.times?.return && from !== to) at.return_time = soon;
      }
    }
    if (from === to && !(at.pickup_time && at.return_time && at.return_time > at.pickup_time)) return { action: 'reply', reply: `Pickup and return on ${dayWords(from, f.today)}, got it. At what times? For example 10 am to 6 pm.` };
    if (slots.car && slots.seats && slots.car.seats < slots.seats) return { action: 'search_cars', pickup_date: from, return_date: to, seats: slots.seats, ...at };
    if (slots.car) return { action: 'quote', car: slots.car.slug, pickup_date: from, return_date: to, ...at };
    return { action: 'search_cars', pickup_date: from, return_date: to, ...at, ...(slots.missing || slots.cars ? { wide: true } : { ...(slots.seats ? { seats: slots.seats } : {}), ...(slots.cls ? { class: CODE[slots.cls] ?? slots.cls } : {}) }) };
  }
  // the car in the conversation answers only a message about a car (REQ-1158: "can you call" got the Maybach pitch again)
  if (asksPrice || aboutCar) {
    if (slots.car && slots.seats && slots.car.seats < slots.seats) {
      const big = open.filter((c) => c.seats >= slots.seats!).sort((a, b) => a.daily_rate_cents - b.daily_rate_cents).slice(0, 3);
      return { action: 'reply', reply: `The ${slots.car.name} has ${slots.car.seats} seats.${big.length ? ` With ${slots.seats} seats or more:${lines(big.map(carLine))}` : ' '}${DATES_ASK_LIST}`, cars: big.map((c) => ({ slug: c.slug })) };
    }
    if (slots.car && /\bhow many (seat|seats|seater|people)\b/.test(t)) return { action: 'reply', reply: `${slots.car.seats ? `The ${slots.car.name} has ${slots.car.seats} seats.` : `The number of seats of the ${slots.car.name} is not on its page yet: tap Talk to a person and we check it.`} It is from ${money(slots.car.daily_rate_cents)} a day. ${DATES_ASK}` };
    if (slots.car) return { action: 'reply', reply: `${aboutCar ? 'Good pick. ' : ''}${cap(carLine(slots.car))}. ${DATES_ASK}`, cars: [{ slug: slots.car.slug }] };
    // a size, a class, a make or a model asked for
    const weekly = /\bweek(ly|s)?\b/.test(t);
    const pool = open.filter((c) => !c.sample && fits(f, slots, c));
    const none = !pool.length && wantsType(slots);
    const shown = preferred(input, none ? nearest(f, slots, open.filter((c) => !c.sample)) : pool.sort((a, b) => a.daily_rate_cents - b.daily_rate_cents), (c) => c.slug, !!(slots.car || slots.cars), !none).slice(0, 4);
    const sorry = !none ? '' : slots.missing ? `We do not have ${withArticle(slots.missing.name)} right now. The nearest we have:` : `We have no ${askedWords(slots)} available right now. The closest we have:`;
    if (!shown.length && (none || pool.length)) return { action: 'reply', reply: ALL_PASSED };
    if (shown.length) return { action: 'reply', reply: `${sorry || 'We have:'}${lines(shown.map((c, i) => (weekly && c.weekly_rate_cents ? carLine(c, i, shown).replace(`${money(c.daily_rate_cents)} a day`, `${money(c.weekly_rate_cents)} a week`) : carLine(c, i, shown))))}${slots.pickup ? `Pickup on ${dayWords(slots.pickup, f.today)}. What day will you bring the car back?` : DATES_ASK_LIST}`, cars: shown.map((c) => ({ slug: c.slug })) };
  }

  // "I told you the dates", "I don't have the car yet": what we have so far, and the one thing still open
  if (/\b(told|gave|given|said|wrote|sent) (you|u|it|them|already|the)\b|\balready (told|gave|said)\b|\bdon'?t have (the|a|any) car\b/.test(t) && (slots.range || slots.pickup)) {
    const have = [slots.car?.name, slots.range ? spanWords(slots.range.from, slots.range.to, slots.times, f.today) : `pickup on ${dayWords(slots.pickup!, f.today)}`].filter(Boolean).join(', ');
    return { action: 'reply', reply: `Yes, I have: ${have}. ${!slots.range ? 'What day will you bring the car back?' : slots.car ? 'Shall I price it?' : 'Which car or how many seats do you need?'}` };
  }
  if (THANKS.test(text)) return { action: 'reply', reply: 'You are welcome. Ask here any time, or send a booking request on the car\'s page.' };
  if (GREET.test(text.trim())) return { action: 'reply', reply: `${FRENCH.test(text) ? 'Bonjour!' : 'Hello!'} I can give you a price, check which cars are available on your dates, or start a booking request. Which car and dates?` };
  if (/\bwhat (else |info |information |details )?(do|does|did) (you|u) need\b/.test(t)) return { action: 'reply', reply: 'For a price: your pickup and return dates, and the car or how many seats. To start a booking request, also your full name, email and phone.' };
  if (/\b(not sure|don'?t know|idk|undecided|just (looking|browsing)|thinking about it)\b/.test(t)) return { action: 'reply', reply: 'No rush. Tell me how many people, what the trip is for and roughly which days, and I will show you what fits and what it costs.' };
  if (!/[a-z0-9]{2}/i.test(text)) return { action: 'reply', reply: 'How can I help? Give me your dates and the car or number of seats you need and I will price it.' };
  if (INSULT.test(text)) return { action: 'reply', reply: 'Sorry this has been frustrating. Give me your dates and the car or size you need and I will price it now, or tap Talk to a person.' };
  if (FRENCH.test(text)) return { action: 'reply', reply: 'Bonjour! I answer in English here. Write your pickup and return dates and the car or number of seats you need, and I will give you the price.' };
  // nothing we understand: the small model tries, then a person answers. A car list is never the answer to a question we did not read.
  return { action: 'handoff', reason: 'no rule matched the question', retry: true, reply: 'Leave your phone number or email so we can reach you if you close the chat.' };
}

/** REQ-1158: never say the same thing twice in a row. A visitor who would read the assistant's last answer again gets an
 *  apology and a person at once (REQ-1316, LC-1850). */
const norm60 = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
export function planStep(f: ChatFacts, input: AgentInput, st: ToolState = {}): Step {
  const s = planStepRaw(f, input, st);
  if (s.action !== 'reply' || !s.reply || st.quote || (st.quoteFailed && !st.rows)) return s; // a quote again can be the answer: it also has the kilometres
  const tool = !!st.rows; // a price list starts like the last one on the same dates: only the very same one counts
  const prev = lastAi(input.history)?.body;
  if (prev && (tool ? prev === s.reply : norm60(prev) === norm60(s.reply))) {
    // a greeting or a thank-you said twice needs no person
    const t = input.text.trim();
    if (GREET.test(t) || THANKS.test(t) || ONLY_YES.test(t) || ONLY_NO.test(t)) return { action: 'reply', reply: 'I am here. Tell me your dates and the car or number of seats you need and I will price it. Or tap Talk to a person.' };
    return { action: 'handoff', reason: 'the assistant had only the same answer again', retry: true, repeat: true };
  }
  return s;
}

export const CONTACT_PROMPT = CONTACT_ASK;
