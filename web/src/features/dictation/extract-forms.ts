import { dateIn, extractSpoken, maskNumbers, numerals, NUM } from './extract.ts';

// REQ-1190: what a spoken toll, ticket, invoice or expense holds, in plain code (as extract.ts does for a quote). Pure, shared by the
// website and the app. Every find is reviewed on the panel before it goes into the form. An invoice's own words are never put on
// the invoice: only the finds are.
type Finds = Array<[string, string]>;
const p2 = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const clean = (raw: string) => maskNumbers(raw.replace(/\s+/g, ' ').trim());
const dollars = (n: number) => `$${n.toFixed(2)}`;
const shown = (all: Array<[string, string | null]>): Finds => all.filter((x): x is [string, string] => !!x[1]);
const caps = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const MONTH = 'january|february|march|april|may|june|july|august|september|october|november|december', DAY = '\\d{1,2}(?:st|nd|rd|th)?';
const WHEN = `20\\d{2}-\\d{2}-\\d{2}|(?:${MONTH})\\s+${DAY}(?:,?\\s+20\\d{2})?|${DAY}\\s+(?:of\\s+)?(?:${MONTH})(?:,?\\s+20\\d{2})?|(?:next\\s+|last\\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow|yesterday`;
/** The date said after a word such as "due" or "received" (or "due in 30 days", "net 15"), and the text without that part only. */
function dated(t: string, word: string, now: Date, past: boolean): { on: string | null; rest: string } {
  const m = new RegExp(`\\b(?:(?:and\\s+)?(?:is\\s+|was\\s+)?${word}\\b(?:\\s+(?:date|on|by|is|last))*\\s+(?:(${WHEN})\\b|(?:in|within)\\s+(\\d{1,3})\\s+days?\\b)${word === 'due' ? '|net\\s+(\\d{1,3})(?:\\s+days?)?\\b' : ''})`, 'i').exec(t);
  const n = Number(m?.[2] ?? m?.[3] ?? 0);
  const d = !m ? null : n ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12) : dateIn(m[1]!, now, past);
  return m && d ? { on: day(d), rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim() } : { on: null, rest: t };
}

export interface SpokenNotice { text: string; kind: string | null; authority: string | null; notice_number: string | null; plate: string | null;
  /** YYYY-MM-DD, and HH:mm when a time was said */ day: string | null; time: string | null; amount: number | null; place: string | null; due_on: string | null; received_on: string | null }
const KIND_WORDS: Array<[string, RegExp, string]> = [['camera_offence', /\b(?:camera|red light)\b/i, 'Camera offence'], ['parking', /\bparking\b/i, 'Parking'], ['impound', /\bimpound(?:ed)?\b/i, 'Impound'],
  ['tow', /\btow(?:ed|ing)?\b/i, 'Tow'], ['toll_invoice', /\btolls?\b|\b407\b/i, 'Toll'], ['ticket', /\bticket\b/i, 'Ticket'], ['fine', /\bfine\b/i, 'Fine']];
const STREET = 'Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Boulevard|Blvd|Highway|Hwy|Lane|Way|Parkway|Crescent|Court';

export function spokenNotice(raw: string, now: Date = new Date()): SpokenNotice {
  const text = clean(raw), digits = numerals(text);
  const due = dated(digits, 'due', now, false), got = dated(due.rest, 'received', now, true);
  const t = got.rest, base = extractSpoken(t, now);
  const when = dateIn(t, now, true);
  const clock = /\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b|\bnoon\b/i.test(t);
  const num = /\b(?:notice|ticket|invoice|infraction|reference|offence)\s*(?:number|no\.?|#)\s*(?:is\s+)?([A-Z]{0,4}[ -]?\d[A-Z0-9-]*(?:[ -]\d+)*)/i.exec(t)?.[1]?.replace(/\s/g, '') ?? null;
  const by = /\b((?:City|Town|Region|Municipality|Regional Municipality) of [A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(t)?.[1] ?? /\b(?:issued by|from)\s+(?:the\s+)?([A-Z][\w&'.]*(?: [A-Z][\w&'.]*){0,4})/.exec(t)?.[1] ?? null;
  // a due date without a year that lands far ahead has already passed: this year's
  if (due.on && !/\b20\d{2}\b/.test(digits) && new Date(`${due.on}T12:00`).getTime() - now.getTime() > 200 * 86400e3) due.on = `${Number(due.on.slice(0, 4)) - 1}${due.on.slice(4)}`;
  const said = by && dateIn(by, now) === null ? by : null;
  return { text, kind: KIND_WORDS.find(([, re]) => re.test(t))?.[0] ?? null, authority: /\b407\b/.test(t) ? '407 ETR' : said ? caps(said.replace(/\.$/, '')) : null, notice_number: num,
    plate: base.plates[0] ?? /\bplate\s+(?:number\s+|is\s+)?([A-Z0-9]{2,4}[ -]?[A-Z0-9]{2,4})\b/.exec(t)?.[1] ?? null, day: when ? day(when) : null, time: when && clock ? (base.pickup?.slice(11) ?? null) : null,
    amount: base.amount, place: new RegExp(`\\b(?:at|on|near)\\s+((?:\\d+\\s+)?(?:[A-Z][\\w'.]*\\s+){1,4}(?:${STREET})\\b(?:\\s+(?:East|West|North|South))?)`).exec(t)?.[1] ?? null, due_on: due.on, received_on: got.on };
}
export const noticeFinds = (n: SpokenNotice): Finds => shown([['Kind', KIND_WORDS.find(([k]) => k === n.kind)?.[2] ?? null], ['Issued by', n.authority], ['Notice number', n.notice_number], ['Plate', n.plate],
  ['When', n.day ? `${n.day}${n.time ? ` ${n.time}` : ' (no time said)'}` : null], ['Amount', n.amount === null ? null : dollars(n.amount)], ['Place', n.place], ['Due', n.due_on], ['Received', n.received_on]]);

export interface SpokenLine { description: string; quantity: string; unit: string }
export interface SpokenInvoice { text: string; name: string | null; email: string | null; phone: string | null; booking: string | null; claim: string | null; due_on: string | null; lines: SpokenLine[] }
const COUNT = `\\d+(?:\\.\\d+)?|${Object.keys(NUM).join('|')}`;
const MONEY = '(?:\\$\\s?(\\d+(?:\\.\\d{1,2})?)(?:\\s*(?:dollars|bucks))?|(\\d+(?:\\.\\d{1,2})?)\\s*(?:dollars|bucks))';
const tidy = (s: string) => caps(s.replace(/^[\s,.:]+|[\s,.:]+$/g, '').replace(/^(?:(?:the|a|an|for|of|and|plus|also|with)\s+)+/i, '').replace(/(?:\s+(?:the|a|an|for|at|of|is|costs?|total))+$/i, '').trim()).slice(0, 200);

/** "three days of storage at 80 dollars a day" is 3 x 80; "a tow for 250 dollars" is one line of 250. */
function lineOf(part: string): SpokenLine | null {
  const m = new RegExp(MONEY, 'i').exec(part);
  if (!m) return null;
  const unit = Number(m[1] ?? m[2]).toFixed(2);
  const after = part.slice(m.index + m[0].length), before = part.slice(0, m.index);
  const each = /^\s*(?:each|a piece|apiece|per\s+\w+|an?\s+(?:day|week|month|hour|night|unit|km|kilometre))\b/i.exec(after);
  const count = each ? new RegExp(`\\b(${COUNT})\\s+((?:days?|weeks?|months?|hours?|nights?)\\s+(?:of\\s+)?)?`, 'i').exec(before) : null;
  const rest = each ? after.slice(each[0].length) : after;
  const words = count ? before.replace(count[0], ' ') : before;
  const description = tidy(`${words} ${rest}`.replace(/\s+/g, ' ')) || (count?.[2] ? caps(count[2].replace(/\s*of\s*$/, '').trim()) : '');
  return { description, quantity: count ? String(NUM[count[1]!.toLowerCase()] ?? Number(count[1])) : '1', unit };
}

export function spokenInvoice(raw: string, now: Date = new Date()): SpokenInvoice {
  const text = clean(raw);
  const due = dated(numerals(text), 'due', now, false);
  const base = extractSpoken(text, now);
  const claim = /\bCLM[- ]?(\d{3,6})\b/i.exec(text)?.[1] ?? null;
  const who = /\b(?:[Ii]nvoice|[Bb]ill)\s+(?:to\s+|for\s+)?([A-Z][\w&'-]*(?:\s+(?:[A-Z][\w&'-]*|and(?=\s+[A-Z])))*)/.exec(due.rest);
  let t = due.rest;
  if (who) t = t.replace(who[0], ' ');
  for (const x of [base.email, claim && /\b(?:claim\s+(?:number\s+)?)?CLM[- ]?\d+\b/i.exec(t)?.[0], /\b(?:booking\s+(?:number\s+)?)?CC[- ]?\d{4,6}\b/i.exec(t)?.[0], base.phone && /(?:phone\s+)?(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/i.exec(t)?.[0]]) if (x) t = t.replace(x, ' ');
  // "cleaning and detailing 120 dollars" is one line: words joined by "and" wait for their price
  const parts = t.split(/[,;]|\.(?!\d)|\b(?:plus|then)\b/i).flatMap((x) => x.split(/\band\b/i).reduce<string[]>((a, y) => (a.length && !new RegExp(MONEY, 'i').test(a[a.length - 1]!) ? [...a.slice(0, -1), `${a[a.length - 1]!.trimEnd()} and ${y.trimStart()}`] : [...a, y]), []));
  const lines = parts.map(lineOf).filter((x): x is SpokenLine => !!x && !/^(?:in\s+)?total$/i.test(x.description));
  return { text, name: who?.[1] ?? null, email: base.email, phone: base.phone, booking: base.bookings[0] ?? null, claim: claim && `CLM-${claim}`, due_on: due.on, lines };
}
export const invoiceFinds = (v: SpokenInvoice): Finds => shown([['For', v.name], ['Email', v.email], ['Phone', v.phone], ['Booking', v.booking], ['Claim', v.claim], ['Due', v.due_on],
  ...v.lines.map((l, i): [string, string] => [`Line ${i + 1}`, `${l.description || 'No description'}: ${l.quantity === '1' ? '' : `${l.quantity} x `}$${l.unit}`])]);

/** The spoken lines into a draft's lines: they replace untouched empty lines and are added after typed ones. */
export function putLines<T extends { description: string; unit: string }>(have: T[], lines: SpokenLine[], make: (l: SpokenLine) => T, untouched: (l: T) => boolean = (l) => !l.description.trim() && !l.unit.trim()): T[] {
  return lines.length ? [...have.filter((l) => !untouched(l)), ...lines.map(make)] : have;
}

export interface SpokenExpense { text: string; amount: number | null; tax: number | null; on: string | null; vendor: string | null; category: string | null; booking: string | null }
export function spokenExpense(raw: string, categories: Array<{ code: string; label: string }> = [], now: Date = new Date()): SpokenExpense {
  const text = clean(raw), said = numerals(text);
  const taxM = new RegExp(`${MONEY}\\s+(?:in\\s+|of\\s+)?(?:HST|tax)\\b|\\b(?:HST|tax)\\s+(?:of\\s+|was\\s+|is\\s+)?${MONEY}`, 'i').exec(said);
  const tax = taxM ? Number(taxM.slice(1).find(Boolean)) : null;
  const rest = taxM ? said.replace(taxM[0], ' ') : said;
  const when = dateIn(rest, now, true), base = extractSpoken(rest, now), low = ` ${text.toLowerCase()} `;
  const word = (l: string) => l.toLowerCase().split(/[^a-z]+/).some((w) => w.length > 2 && !['and', 'the', 'for', 'other', 'car'].includes(w) && new RegExp(`\\b${w.replace(/s$/, '')}`).test(low));
  return { text, amount: base.amount, tax, on: when ? day(when) : null, vendor: /\b(?:at|from)\s+([A-Z][\w&'-]*(?:\s+[A-Z][\w&'-]*){0,4})/.exec(rest)?.[1] ?? null, category: categories.find((c) => word(c.label))?.code ?? null, booking: base.bookings[0] ?? null };
}
export const expenseFinds = (categories: Array<{ code: string; label: string }>) => (x: SpokenExpense): Finds => shown([['Amount before tax', x.amount === null ? null : dollars(x.amount)], ['HST', x.tax === null ? null : dollars(x.tax)], ['Date', x.on], ['Vendor', x.vendor],
  ['Category', categories.find((c) => c.code === x.category)?.label ?? null], ['Booking', x.booking]]);
