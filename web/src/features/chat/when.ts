// REQ-835, REQ-1145, REQ-1316: the dates, times and lengths a visitor writes, read in plain code, and the way we write them back. Pure.
import { plain } from './words.ts';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const monthNo = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3).toLowerCase())) + 1;
const pad = (n: number) => String(n).padStart(2, '0');
const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s: string, n: number) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400000);
function validDate(y: number, m: number, d: number): string | null {
  const s = `${y}-${pad(m)}-${pad(d)}`;
  const t = utc(s);
  return t.getUTCFullYear() === y && t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? s : null;
}
/** A month and day with no year: this year, or next year when that day has passed (a day of the last two weeks is a slip, not next year). */
function yearless(today: string, m: number, d: number, back = 14): string | null {
  const y = Number(today.slice(0, 4));
  const a = validDate(y, m, d), past = a && a < today ? a : validDate(y - 1, m, d);
  if (back > 0 && past && past >= addDays(today, -back)) return past;
  // REQ-1529: a day that passed in the last three months is a slip or another date of theirs (a birth date): a year ahead was quoted once. We ask.
  if (back > 0 && past && past >= addDays(today, -90)) return null;
  if (a && a >= today) return a;
  return validDate(y + 1, m, d);
}

/** "12/23": the month first, as most people here write it; the day first when that is the only date it can be, or the only one still ahead. */
function slashed(today: string, a: number, b: number, y?: number): string | null {
  const of = (m: number, d: number) => (y ? validDate(y, m, d) : yearless(today, m, d, 0));
  const first = of(a, b), second = of(b, a), slip = !y && a <= 12 ? yearless(today, a, b, 1) : first;
  if (slip === null && validDate(2024, a, b)) return null;   // "12/10" in January
  return first && (first >= today || !second || second < today) ? first : second ?? first;
}

// a day of the month: not a time, a price, a count of people or a length
const DAY = '(\\d{1,2})(?:st|nd|rd|th|ths|e)?(?![\\d/:%]|\\.\\d|\\s*(?:am|pm|a\\.m|p\\.m|people|seat|seater|adult|kid|child|day|night|week|hour|hr|km|min|year|yo\\b|of us|car|dollar|buck))';
const TO = '(?:-|–|—|to|till?|until|through|thru|and return(?:ing)?|return(?:ing)?(?: (?:on|date))?|back(?: on)?|drop ?off)';
const SEP = `(?:\\s*(?:,|&|\\+|\\band\\b|${TO})\\s*(?:on )?(?:the )?)`;
const YEAR = '(?:,?\\s+(20\\d\\d)\\b)?';

/** REQ-1529: a birth date or a licence's own dates are no trip dates ("born 5 dec 1998", "my licence expires jan 20 2028"). */
const ONE_DATE = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}|${MON}\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+(?:19|20)\\d\\d\\b)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of )?${MON}(?:,?\\s+(?:19|20)\\d\\d\\b)?)`;
const NOT_TRIP = new RegExp(`\\b(?:born|birth ?date|date of birth|d\\.?o\\.?b|(?:licen[cs]e|permit|insurance|policy)\\b[^.,;\\n]{0,20}\\b(?:expir\\w*|issued|since|valid until|valid till)|expiry(?: date)?)\\b\\.?(?:[\\s:-]|\\b(?:is|on|until|the)\\b)*${ONE_DATE}|\\bbirth ?day\\b(?:[\\s:-]|\\b(?:is|on|the)\\b)*(?:${MON}\\.?\\s*\\d{1,2}|\\d{1,2}\\s+${MON}),?\\s+(?:19|20)\\d\\d\\b`, 'g');

interface Found { dates: string[]; list: boolean }
/** Every date a text names, in the order written, and whether they are a list of days ("24, 25, 26 december"). */
function find(text: string, today: string): Found {
  const t = plain(text).replace(NOT_TRIP, (m) => ' '.repeat(m.length));
  const found: Array<{ at: number; iso: string }> = [];
  const taken: Array<[number, number]> = [];
  let list = false;
  const free = (a: number, b: number) => !taken.some(([x, y]) => a < y && b > x);
  const take = (a: number, b: number, ...isos: Array<string | null>) => { taken.push([a, b]); isos.forEach((v, i) => { if (v) found.push({ at: a + i * 0.001, iso: v }); }); };
  const each = (re: RegExp, f: (m: RegExpMatchArray) => void) => { for (const m of t.matchAll(re)) if (free(m.index!, m.index! + m[0].length)) f(m); };
  const at = (m: RegExpMatchArray, ...isos: Array<string | null>) => take(m.index!, m.index! + m[0].length, ...isos);
  each(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => at(m, validDate(+m[1]!, +m[2]!, +m[3]!)));
  // REQ-1145: "12/23/2026", "12-23-26", "2026/12/23" and, with a word like pickup or a second one beside it, "12/23"
  each(/(?<![\d/-])(\d{4})\/(\d{1,2})\/(\d{1,2})(?![\d/])/g, (m) => at(m, validDate(+m[1]!, +m[2]!, +m[3]!)));
  each(/(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-])/g, (m) => at(m, slashed(today, +m[1]!, +m[3]!, +m[4]! < 100 ? 2000 + +m[4]! : +m[4]!)));
  const short = [...t.matchAll(/(?<![\d/$.-])(\d{1,2})\/(\d{1,2})(?![\d/%])/g)].filter((m) => m[0] !== '24/7' && free(m.index!, m.index! + m[0].length));
  // "is the tank 1/2 or 3/4 full" names no day
  const fuel = /\b(tank|fuel|gas|full|empty)\b/.test(t);
  for (const m of short) if (!(fuel && /^(1\/[2348]|2\/3|[357]\/8|3\/4)$/.test(m[0])) && (short.length > 1 || /\b(from|on|pick ?up|drop ?off|return|until|till|to|by|date)\b[\s:]*(date|is|on|for|the|\s|:)*$/.test(t.slice(0, m.index!)))) at(m, slashed(today, +m[1]!, +m[2]!));
  /** The days of one month as dates, the later ones never before the first ("dec 30 to 2" ends in January). */
  const days = (month: number, nums: number[], year?: string): Array<string | null> => {
    const first = year ? validDate(+year, month, nums[0]!) : yearless(today, month, nums[0]!);
    return nums.map((d, i) => {
      if (!first || i === 0) return first;
      const same = validDate(+first.slice(0, 4), month, d);
      return same && same >= first ? same : d < nums[0]! ? validDate(+first.slice(0, 4) + (month === 12 ? 1 : 0), (month % 12) + 1, d) : same;
    });
  };
  const isList = (between: string) => /[,&+]|\band\b/.test(between) && !new RegExp(`\\b(?:to|till?|until|through|thru|return\\w*|back)\\b|[-–—]`).test(between);
  // two months: "dec 28 to jan 3", "28 dec - 3 jan"
  each(new RegExp(`\\b${MON}\\.?\\s*(?:the )?${DAY}${YEAR}${SEP}${MON}\\.?\\s*${DAY}${YEAR}`, 'g'), (m) => {
    const a = m[3] ? validDate(+m[3], monthNo(m[1]!), +m[2]!) : yearless(today, monthNo(m[1]!), +m[2]!);
    const m2 = monthNo(m[4]!);
    at(m, a, a ? validDate(m[6] ? +m[6] : +a.slice(0, 4) + (m2 < monthNo(m[1]!) ? 1 : 0), m2, +m[5]!) : null);
  });
  // "dec 24, 25, 26", "december 10 until 14", "dec 28 return 29th"
  each(new RegExp(`\\b${MON}\\.?\\s*(?:the )?${DAY}((?:${SEP}${DAY}(?!\\s*(?:of )?${MON}\\b))+)${YEAR}`, 'g'), (m) => {
    const rest = [...m[3]!.matchAll(/\d{1,2}/g)].map((x) => +x[0]);
    if (isList(m[3]!)) list = true;
    at(m, ...days(monthNo(m[1]!), [+m[2]!, ...rest], m[m.length - 1]));
  });
  // "24,25,26 december", "24 to 26 december", "24th till the 27th of december"
  each(new RegExp(`(?<![\\d/:$.])${DAY}((?:${SEP}${DAY})+)\\s*(?:of )?${MON}\\b${YEAR}`, 'g'), (m) => {
    let nums = [+m[1]!, ...[...m[2]!.matchAll(/\d{1,2}/g)].map((x) => +x[0])];
    const month = monthNo(m[m.length - 2]!), last = nums[nums.length - 1]!, year = m[m.length - 1];
    if (isList(m[2]!)) {
      // the days that lead up to the last one: "for 2, 24, 25 december" starts on the 24th
      while (nums.length > 1 && (nums[0]! >= nums[1]! || nums[0]! < last - 31)) nums = nums.slice(1);
      list = nums.length > 1;
    }
    if (nums[0]! > last) { const end = year ? validDate(+year, month, last) : yearless(today, month, last); at(m, end ? validDate(+end.slice(0, 4) - (month === 1 ? 1 : 0), month === 1 ? 12 : month - 1, nums[0]!) : null, end); }
    else at(m, ...days(month, nums, year));
  });
  // "10 dec return 14", "24 december to 26th"
  each(new RegExp(`(?<![\\d/:$.])${DAY}\\s*(?:of )?${MON}\\b\\.?${YEAR}${SEP}${DAY}(?!\\s*(?:of )?${MON}\\b)`, 'g'), (m) => at(m, ...days(monthNo(m[2]!), [+m[1]!, +m[4]!], m[3])));
  each(new RegExp(`\\b${MON}\\.?\\s*(?:the )?${DAY}(?!\\s*(?:of )?${MON}\\b)${YEAR}`, 'g'), (m) => at(m, m[3] ? validDate(+m[3], monthNo(m[1]!), +m[2]!) : yearless(today, monthNo(m[1]!), +m[2]!)));
  each(new RegExp(`(?<![\\d/:$.])(\\d{1,2})(?:st|nd|rd|th|e)?\\s*(?:of\\s+)?${MON}\\b\\.?${YEAR}`, 'g'), (m) => at(m, m[3] ? validDate(+m[3], monthNo(m[2]!), +m[1]!) : yearless(today, monthNo(m[2]!), +m[1]!)));
  // holidays people name
  each(/\b(christmas eve|xmas eve|christmas|xmas|noel|boxing day|new year'?s eve|new year'?s?(?: day)?)\b/g, (m) => at(m, /eve/.test(m[1]!) ? yearless(today, 12, /new/.test(m[1]!) ? 31 : 24, 0) : /boxing/.test(m[1]!) ? yearless(today, 12, 26, 0) : /new/.test(m[1]!) ? yearless(today, 1, 1, 0) : yearless(today, 12, 25, 0)));
  each(/\b(today|tonight|right now|day after tomorrow|tomorrow)\b/g, (m) => at(m, m[1] === 'tomorrow' ? addDays(today, 1) : m[1] === 'day after tomorrow' ? addDays(today, 2) : today));
  each(/\b(this|next|the|on the|for the)\s+(?:coming\s+)?weekend\b/g, (m) => {
    // Saturday morning to Monday morning: both days of the weekend
    const dow = utc(today).getUTCDay();
    const sat = addDays(today, dow === 0 ? -1 : 6 - dow);
    const start = m[1] === 'next' ? addDays(sat, 7) : sat < today ? today : sat;
    at(m, start, addDays(m[1] === 'next' ? addDays(sat, 7) : sat, 2));
  });
  each(/\b(?:(next|this|on)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b|\b(on|this|next|from|to|till|until|and|-)\s*(sun|mon|tues?|wed|thur?s?|fri|sat)\b/g, (m) => {
    const word = m[2] ?? m[4]!, before = m[1] ?? m[3];
    let diff = (DAYS.findIndex((d) => d.startsWith(word.slice(0, 3))) - utc(today).getUTCDay() + 7) % 7;
    if (diff === 0 && before !== 'this') diff = 7;
    at(m, addDays(today, diff));
  });
  // "the 27th to the 30th", "from 27 to 30": the next such days
  if (!found.length) each(new RegExp(`(?:\\b(?:from|between)\\s+(?:the )?${DAY}|\\b(\\d{1,2})(?:st|nd|rd|th))${SEP}(?:the )?${DAY}(?=\\s|$|[.,?!])`, 'g'), (m) => {
    const a = +(m[1] ?? m[2])!, b = +m[3]!, month = +today.slice(5, 7);
    if (!a || !b || a > 31 || b > 31 || /\$|\b(price|dollars?|bucks|budget|km)\b/.test(t)) return;
    at(m, ...days(a >= +today.slice(8) ? month : (month % 12) + 1, [a, b]));
  });
  if (!found.length) each(new RegExp(`\\bon (?:the )?${DAY}`, 'g'), (m) => { const d = +m[1]!, month = +today.slice(5, 7); if (d >= 1 && d <= 31) at(m, ...days(d >= +today.slice(8) ? month : (month % 12) + 1, [d])); });
  if (!found.length) each(/\b(?:on |for |by |until |till )?the (\d{1,2})(?:st|nd|rd|th)\b(?! (?:floor|car|time|day))/g, (m) => {
    const d = +m[1]!, month = +today.slice(5, 7);
    if (d >= 1 && d <= 31) at(m, ...days(d >= +today.slice(8) ? month : (month % 12) + 1, [d]));
  });
  const out = found.sort((a, b) => a.at - b.at).map((x) => x.iso).filter((x) => x >= addDays(today, -60));   // a year long past is no trip
  return { dates: out.filter((v, i, arr) => arr.indexOf(v) === i), list };
}
/** The dates a text names, in the order written: 2026-12-10, "dec 10", "10th of december", "24, 25, 26 dec", "tomorrow", "next friday". */
export const datesIn = (text: string, today: string): string[] => find(text, today).dates;

/** "for 3 days", "3-day", "5 nights", "for a week", "24 hours": the length of a rental in days, or null. "$60 a day" is a price, not a length. */
export function lengthIn(text: string): number | null {
  const t = plain(text);
  const m = t.match(/\b(\d{1,3})[\s-]*(day|night|week|month|hour|hr)s?\b(?!\s+(?:ahead|notice|before|ago|earlier))/) ?? t.match(/\b(?:for|just|only|like)\s+(a|one|the)\s*(?:whole |full |single )?(day|night|week|month)\b/);
  if (!m) return null;
  const n = Number(m[1]) || 1;
  if (m[2] === 'hour' || m[2] === 'hr') return n >= 24 ? Math.ceil(n / 24) : null;
  return n * (m[2] === 'week' ? 7 : m[2] === 'month' ? 30 : 1) || null;
}
/** "for 6 hours": a rental shorter than a day, in hours. */
const hoursIn = (text: string): number | null => { const n = Number(plain(text).match(/\b(\d{1,2})[\s-]*(?:hour|hr)s?\b(?!\s+(?:ahead|notice|before))/)?.[1]); return n > 0 && n < 24 ? n : null; };

/** The pickup and return a text gives: two dates, or one date and a length. */
export function rangeIn(text: string, today: string): { from: string; to: string } | null {
  const { dates: d, list } = find(text, today);
  const n = lengthIn(text);
  if (d.length >= 2) {
    // REQ-1529: "Jan 31 till Jan 2" is a slip, not Jan 2 to Jan 31: only "return the 5th, pick up the 2nd" turns round; else we ask
    if (!list && d[0]! > d[1]! && !/\b(return|drop|bring|back)\w*\b.*\b(pick|start|from|collect)/.test(plain(text))) return null;
    const s = [...d].sort(), from = s[0]!, last = list ? s[s.length - 1]! : (d[0]! < d[1]! ? d[1]! : d[0]!);
    return { from: list ? from : (d[0]! < d[1]! ? d[0]! : d[1]!), to: list && n === daysBetween(from, last) + 1 ? addDays(from, n) : last };
  }
  if (d.length === 1 && n) return { from: d[0]!, to: addDays(d[0]!, n) };
  const t = timesIn(text);
  if (d.length === 1 && t.pickup && t.return && t.return > t.pickup) return { from: d[0]!, to: d[0]! };
  return null;
}

export interface Times { pickup?: string; return?: string; /** "for 6 hours" */ hours?: number }
const clock = (h: string, min: string | undefined, half: string | undefined): string | undefined => {
  let n = Number(h);
  if (half) { if (n < 1 || n > 12) return undefined; n = (n % 12) + (half[0] === 'p' ? 12 : 0); }
  return n < 24 ? `${pad(n)}:${min ?? '00'}` : undefined;
};
/** The times of day a text gives: the first is the pickup, the last the return; "for 6 hours" ends that much later. */
export function timesIn(text: string): Times {
  const t = plain(text).replace(/\bnoon\b/g, '12pm').replace(/\bmidnight\b/g, '11:59pm').replace(/([ap])\.m\.?/g, '$1m')
    .replace(/\b(\d{1,2})(?::(\d\d))?\s*(-|to|till?|until)\s*(\d{1,2}(?::\d\d)?)\s*([ap]m)\b/g, (_a, h: string, mm: string | undefined, sep: string, b: string, half: string) => `${h}${mm ? `:${mm}` : ''}${half} ${sep} ${b}${half}`);
  const all = [...t.matchAll(/(?<![\d:/$])(\d{1,2})(?::([0-5]\d))?\s*([ap]m)\b|(?<![\d:/$])([01]?\d|2[0-3]):([0-5]\d)\b/g)].map((m) => clock(m[1] ?? m[4]!, m[2] ?? m[5], m[3])).filter((x) => x !== undefined);
  const hours = hoursIn(text);
  const first = all[0] ?? (hours ? '10:00' : undefined);
  if (!first) return {};
  const onlyReturn = all.length === 1 && /\b(return|bring|drop|back|until|till)\b/.test(t) && !/\bpick|\bfrom\b|\bstart/.test(t);
  if (onlyReturn) return { return: first };
  const end = hours && all.length < 2 ? Number(first.slice(0, 2)) + hours : 0;
  return { pickup: first, ...(hours && all.length < 2 ? { hours } : {}), ...(end && end < 24 ? { return: `${pad(end)}${first.slice(2)}` } : all.length > 1 ? { return: all[all.length - 1]! } : {}) };
}

/** "Dec 27" ("Jan 3, 2028" when it is far ahead). */
export function dayWords(d: string, today?: string): string {
  const name = MONTHS[+d.slice(5, 7) - 1]!;
  return `${name[0]!.toUpperCase()}${name.slice(1, 3)} ${+d.slice(8)}${today && d > addDays(today, 300) ? `, ${d.slice(0, 4)}` : ''}`;
}
const timeWords = (t: string) => { const h = +t.slice(0, 2); return `${h % 12 || 12}${t.slice(3) === '00' ? '' : `:${t.slice(3)}`} ${h < 12 ? 'am' : 'pm'}`; };
/** "Dec 24 to Dec 26", "Dec 24, 2 pm to Dec 25, 2 pm", "Dec 19, 2 pm to 11 pm". */
export function spanWords(from: string, to: string, times?: Times, today?: string): string {
  const p = times?.pickup, r = times?.return ?? times?.pickup;
  if (from === to && p && r) return `${dayWords(from, today)}, ${timeWords(p)} to ${timeWords(r)}`;
  return `${dayWords(from, today)}${p ? `, ${timeWords(p)}` : ''} to ${dayWords(to, today)}${p && r ? `, ${timeWords(r)}` : ''}`;
}
