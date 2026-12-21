// The Leads dashboard (migration 7344, REQ-1249 and REQ-1254): one read, app.lead_dashboard, for every way a person reaches
// us. Pure helpers here (ranges, labels, rates) so the page and the tests share them.
export type Range = 'today' | '7' | '30' | '90' | 'all';
export const RANGES: Array<[Range, string]> = [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All time']];
/** The range from the query string; anything else is 30 days (the database does the same). */
export const rangeOf = (v: string | undefined): Range => (RANGES.some(([r]) => r === v) ? (v as Range) : '30');
/** How many days of the game claim list the range shows (the list is capped at 730 days by the database). */
export const listDays = (r: Range): number => (r === 'today' ? 1 : r === 'all' ? 730 : Number(r));

export interface SourceRow { label: string; seen: number; captured: number; followed: number; requested: number; booked: number; revenue_cents: number; discount_cents: number }
export interface Totals { seen: number; captured: number; followed: number; requested: number; booked: number; revenue_cents: number; discount_cents: number }
export interface SeriesPoint { at: string; seen: number; captured: number; requested: number; booked: number }
export interface GameFigures { plays: number; revealed: number; claims: number; with_consent: number; on_requests: number; bookings: number;
  by_game: Array<{ game: string; plays: number; claims: number; bookings: number }>; by_prize: Array<{ prize: string; claims: number; bookings: number }> }
export interface LeadDashboardData { range: Range; unit: 'hour' | 'day' | 'month'; from: string | null; sources: SourceRow[]; totals: Totals; series: SeriesPoint[]; games: GameFigures }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A bucket's label from its start ("2026-12-03T14:00"): "2 pm" by the hour, "Dec 3" by the day, "Dec 2026" by the month. */
export function bucketLabel(at: string, unit: 'hour' | 'day' | 'month'): string {
  const [date = '', time = '00:00'] = at.split('T');
  const [y = '', m = '1', d = '1'] = date.split('-');
  const mon = MONTHS[Number(m) - 1] ?? m;
  if (unit === 'month') return `${mon} ${y}`;
  if (unit === 'day') return `${mon} ${Number(d)}`;
  const h = Number(time.slice(0, 2));
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
}
/** A share as "12%" (a dash when there is nothing to divide by). */
export const share = (n: number, of: number): string => (of > 0 ? `${Math.round((n * 100) / of)}%` : '-');
