// REQ-1190: what a spoken note or quote holds, found in plain code first (no model): the amount, the dates and times, the days,
// a phone, an email, booking numbers and plates. Pure (no imports), for the review panel and the tests. Nothing is saved from
// here: the panel shows each find and the person applies it. A card number spoken aloud is removed before anything is kept.
export interface Spoken {
  /** the whole text with card-like numbers removed */ text: string;
  amount: number | null; days: number | null;
  /** local date-times (YYYY-MM-DDTHH:mm) when the words name them */ pickup: string | null; ret: string | null;
  phone: string | null; email: string | null; bookings: string[]; plates: string[]; name: string | null;
}

/** Runs of 13 to 19 digits (with spaces or dashes) are a card number: replaced, never kept. */
export function maskNumbers(s: string): string {
  return s.replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[number removed]');
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };
const p2 = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date, h: number, m: number) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(h)}:${p2(m)}`;

/** The time of day near a date mention ("at 3 pm", "3:30pm", "noon"): hour and minute, else 10:00. */
function timeNear(t: string): [number, number] {
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(t);
  if (m) { let h = Number(m[1]) % 12; if (/p/i.test(m[3]!)) h += 12; return [h, Number(m[2] ?? 0)]; }
  if (/\bnoon\b/i.test(t)) return [12, 0];
  return [10, 0];
}

/** One date mention (today, tomorrow, a weekday, "December 20th", "20th of December 2026", "2026-12-20") as a Date at local noon, or null.
 *  past: something that already happened (a ticket, a receipt), so a day without a year is the last one, not the next one. */
export function dateIn(t: string, now: Date, past = false): Date | null {
  const s = t.toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const add = (n: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n, 12);
  const isoM = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(s);
  if (isoM) return new Date(Number(isoM[1]), Number(isoM[2]) - 1, Number(isoM[3]), 12);
  const md = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2})\\b)?`).exec(s) ?? null;
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join('|')})\\b(?:,?\\s+(20\\d{2})\\b)?`).exec(s) ?? null;
  const mon = md ? MONTHS.indexOf(md[1]!) : dm ? MONTHS.indexOf(dm[2]!) : -1;
  const day = md ? Number(md[2]) : dm ? Number(dm[1]) : 0;
  const year = Number(md?.[3] ?? dm?.[3] ?? 0);
  if (mon >= 0 && day >= 1 && day <= 31) {
    if (year) return new Date(year, mon, day, 12);
    if (past) { const d = new Date(now.getFullYear(), mon, day, 12); return d.getTime() > base.getTime() ? new Date(now.getFullYear() - 1, mon, day, 12) : d; }
    let d = new Date(now.getFullYear(), mon, day, 12);
    if (d.getTime() < base.getTime() - 86400e3) d = new Date(now.getFullYear() + 1, mon, day, 12);
    return d;
  }
  if (/\bday after tomorrow\b/.test(s)) return add(2);
  if (/\btomorrow\b/.test(s)) return add(1);
  if (/\btoday\b|\btonight\b/.test(s)) return add(0);
  if (/\byesterday\b/.test(s)) return add(-1);
  const w = new RegExp(`\\b(next\\s+)?(${WEEK.join('|')})\\b`).exec(s);
  if (w && past) return add(-((now.getDay() - WEEK.indexOf(w[2]!) + 7) % 7 || 7));
  if (w) {
    let ahead = (WEEK.indexOf(w[2]!) - now.getDay() + 7) % 7;
    if (ahead === 0 || w[1]) ahead += ahead === 0 ? 7 : 0;
    return add(ahead);
  }
  return null;
}

export function extractSpoken(raw: string, now: Date = new Date()): Spoken {
  const text = maskNumbers(raw.replace(/\s+/g, ' ').trim());
  const email = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/.exec(text)?.[0] ?? null;
  const phoneM = /(?:\+?1[ .-]?)?\(?\b(\d{3})\)?[ .-]?(\d{3})[ .-]?(\d{4})\b/.exec(text.replace(email ?? '', ''));
  const phone = phoneM ? `${phoneM[1]}-${phoneM[2]}-${phoneM[3]}` : null;
  const bookings = [...new Set([...text.matchAll(/\bCC[- ]?(\d{4,6})\b/gi)].map((m) => `CC-${m[1]}`))];
  const plates = [...new Set([...text.matchAll(/\b([A-Z]{3,4})[ -]?(\d{3,4})\b/g)].map((m) => `${m[1]} ${m[2]}`))].filter((p) => !/^CC /.test(p));
  // the amount: "$1,250", "1250 dollars", "twelve hundred dollars"; the largest named amount is the total
  const amounts = [...text.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?|\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?\s*(?:dollars|bucks|cad)\b/gi)]
    .map((m) => Number(`${(m[1] ?? m[3] ?? '0').replace(/,/g, '')}.${m[2] ?? m[4] ?? '00'}`));
  const hundred = /\b(\w+)\s+hundred\s*(?:dollars)?\b/i.exec(text);
  if (hundred && NUM[hundred[1]!.toLowerCase()]) amounts.push(NUM[hundred[1]!.toLowerCase()]! * 100);
  const amount = amounts.length ? Math.max(...amounts) : null;
  const dayM = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty)[ -]days?\b/i.exec(text);
  const days = dayM ? (Number(dayM[1]) || NUM[dayM[1]!.toLowerCase()] || null) : null;
  // the dates: "from ... to/until/through ...", else the first date as the pickup and the days after it as the return
  const parts = /\b(?:from|starting|pick(?:ing)?\s*up|pickup)\b(.+?)\b(?:to|until|till|through|return(?:ing)?|and back)\b(.+)$/i.exec(text);
  let pickup: string | null = null, ret: string | null = null;
  const a = dateIn(parts?.[1] ?? text, now);
  if (a) {
    const [h, m] = timeNear(parts?.[1] ?? text);
    pickup = iso(a, h, m);
    const b = parts ? dateIn(parts[2]!, now) : null;
    if (b) { const [h2, m2] = timeNear(parts![2]!); ret = iso(b, h2, m2); }
    else if (days) ret = iso(new Date(a.getFullYear(), a.getMonth(), a.getDate() + days, 12), h, m);
  }
  const nameM = /\b(?:for|renter|customer|client)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/.exec(text);
  return { text, amount, days, pickup, ret, phone, email, bookings, plates, name: nameM?.[1] ?? null };
}

/** What was found, as label and words, for the review panel of the website and the app. */
export function spokenFinds(h: Spoken): Array<[string, string]> {
  const all: Array<[string, string | number | null]> = [['Renter', h.name], ['Phone', h.phone], ['Email', h.email], ['Pickup', h.pickup?.replace('T', ' ') ?? null], ['Return', h.ret?.replace('T', ' ') ?? null],
    ['Days', h.days], ['Total', h.amount === null ? null : `$${h.amount.toFixed(2)}`], ['Booking', h.bookings.join(', ')], ['Plate', h.plates.join(', ')]];
  return all.filter(([, v]) => v !== null && v !== '').map(([k, v]) => [k, String(v)]);
}
