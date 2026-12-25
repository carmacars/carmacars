// Dates on the site are Toronto wall-clock dates and times (no time zone arithmetic in the browser
// beyond turning a Toronto date and time into an instant for the database).
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const TZ = 'America/Toronto';

export const parse = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
export const diffDays = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
export const dow = (iso: string) => parse(iso).getUTCDay();
/** r50 (BR-3): a real calendar day, YYYY-MM-DD (2026-02-31 is not one); what a date column accepts. */
export const realDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(parse(s)) === s;
/** REQ-1343: a day as some browsers write it (12/25/2026, Chrome 110 to 112) read as YYYY-MM-DD; '' for anything that is no day. */
export const dayAsWritten = (s?: string) => { const iso = s?.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (_, m: string, d: string, y: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`); return realDay(iso) ? iso : ''; };
export const validIso = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parse(s).getTime());
export const shortDate = (iso: string) => { const d = parse(iso); return `${DAYS[d.getUTCDay()]!.slice(0, 3)}, ${MONTHS[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCDate()}`; };
export const longDate = (iso: string) => { const d = parse(iso); return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
export const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h! < 12 ? 'a.m.' : 'p.m.'}`; };
export const validTime = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** Today's date in Toronto. */
export function torontoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
/** Minutes since midnight in Toronto now. */
export function torontoMinutesNow(now = new Date()): number {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  return Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
}
/** The instant of a Toronto date and time, as an ISO string with its offset. */
export function torontoInstant(iso: string, time: string): string {
  const guess = new Date(`${iso}T${time}:00Z`);
  // from the clock's own parts: timeZoneName 'longOffset' throws in Chrome before 95 and Safari before 15.4 (REQ-1343)
  const offsetMin = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, Number(x.value)]));
    return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!) - d.getTime()) / 60000);
  };
  let off = offsetMin(guess);
  off = offsetMin(new Date(guess.getTime() - off * 60000));
  const sign = off < 0 ? '-' : '+'; const a = Math.abs(off);
  return `${iso}T${time}:00${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}
/** Toronto date and minutes-of-day of an instant. */
export function torontoParts(instant: string | Date): { date: string; minutes: number } {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return { date: torontoToday(d), minutes: torontoMinutesNow(d) };
}
export const minutesToClock = (m: number) => clock(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
export const timeSlots = (step = 30) => Array.from({ length: 1440 / step }, (_, i) => `${String(Math.floor((i * step) / 60)).padStart(2, '0')}:${String((i * step) % 60).padStart(2, '0')}`);

/** r48: a date and time box's value ("YYYY-MM-DDTHH:MM") for an instant, in Toronto wall-clock time (never the browser's
 *  own zone: a staff member abroad, or a browser set to UTC, sees and types the same 10:00 the renter sees). */
export function torontoInputOf(instant: string | Date): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(d.getTime())) return '';
  const { date, minutes } = torontoParts(d);
  return `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
/** The instant (ISO, UTC) of a date and time box's value read as Toronto time; null when it is not a date and time. */
export function instantOfTorontoInput(v: unknown): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/) : null;
  if (!m) return null;
  const d = new Date(torontoInstant(m[1]!, m[2]!));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
