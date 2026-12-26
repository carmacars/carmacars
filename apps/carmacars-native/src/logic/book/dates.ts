// Dates as the website writes them (web/src/lib/dates.ts: "Fri, Nov 20", "Friday, November 20, 2026", "10:00 a.m."), and
// the month grid of the date picker. No imports.
import { MONTHS } from '../../../../../web/src/lib/dates.ts';
export { DAYS, diffDays, shortDate, longDate, clock } from '../../../../../web/src/lib/dates.ts';
export { MONTHS };
const parse = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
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
