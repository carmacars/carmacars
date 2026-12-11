// Dates as the website writes them (web/src/lib/dates.ts: "Fri, Nov 20", "Friday, November 20, 2026", "10:00 a.m."), and
// the month grid of the date picker. No imports.
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const parse = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const diffDays = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
export const shortDate = (iso: string) => { const d = parse(iso); return `${DAYS[d.getUTCDay()]!.slice(0, 3)}, ${MONTHS[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCDate()}`; };
export const longDate = (iso: string) => { const d = parse(iso); return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
export const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h! < 12 ? 'a.m.' : 'p.m.'}`; };
/** The month a number of months after "2026-11" ("2027-01"). */
export const monthAdd = (ym: string, n: number) => { let y = +ym.slice(0, 4); let m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${String(m + 1).padStart(2, '0')}`; };
/** The cells of a month: blanks before the first, then each day ("2026-11-01"). */
export function monthCells(ym: string): Array<string | null> {
  const y = +ym.slice(0, 4); const mo = +ym.slice(5, 7) - 1;
  const first = new Date(Date.UTC(y, mo, 1)).getUTCDay(); const n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return [...Array<null>(first).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
}
export const monthTitle = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
/** The half-hour times of the day, as the website's time lists offer them. */
export const SLOTS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
