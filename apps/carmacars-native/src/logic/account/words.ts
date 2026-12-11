// Money, numbers and dates as the account pages write them (the site's money(c, { cents: true }) and its short dates).
// No imports.
/** 12345 -> "$123.45", 2500 -> "$25.00" (the site's money with cents). */
export function cents(c: number | null | undefined): string {
  if (typeof c !== 'number' || !Number.isFinite(c)) return '';
  const neg = c < 0; const v = Math.abs(Math.round(c));
  return `${neg ? '-' : ''}$${Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(v % 100).padStart(2, '0')}`;
}
/** 12345 -> "12,345" */
export const num = (n: number | null | undefined) => { const v = Math.round(Number(n ?? 0)); return `${v < 0 ? '-' : ''}${Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`; };
const fmt = (tz: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz });
/** "Nov 20, 2026" in Toronto. */
export const day = (iso: string | null | undefined) => (iso ? fmt('America/Toronto').format(new Date(iso)) : '');
/** "Nov 20, 2026" for a calendar date ("2026-11-20"), read in UTC as the site does. */
export const dateOnly = (iso: string | null | undefined) => (iso ? fmt('UTC').format(new Date(iso)) : '');
/** "November 20, 2026" in Toronto. */
export const longDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' });
