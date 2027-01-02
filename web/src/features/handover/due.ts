// REQ-714: the staff "Check-ins and check-outs" tab. The database lists what is due (ops_read handovers_due, 5522); this
// groups it (overdue, today, tomorrow, then each day) and filters it by kind. Pure: the page and the unit test share it.
export interface DueRow { booking_number: string; kind: 'pickup' | 'return'; at: string; vehicle: string; plate: string | null; renter: string | null; late: boolean; minutes_late: number;
  /** REQ-1466 (7863): the renter is keeping the car and owes payment until then: not late */ keeping_until?: string | null;
  /** REQ-1300 (7452): the booking's return time passed too, with no check-in recorded */ ended?: boolean;
  /** REQ-1300 (7452): what it still needs (app.pickup_needs) */ needs?: string[] }
export type Show = 'all' | 'pickup' | 'return';

export const showOf = (v: string | undefined): Show => (v === 'pickup' || v === 'return' ? v : 'all');

/** The group a row belongs to: Overdue (a late pickup or return), Today, Tomorrow, or its date. `day` is Toronto's date of `at`. */
export const KEEPING = 'Extending, waiting for payment';
export function dueGroup(r: Pick<DueRow, 'late' | 'keeping_until'>, day: string, today: string, tomorrow: string): string {
  if (r.late) return 'Late';
  if (r.keeping_until && day <= today) return KEEPING;
  if (day <= today) return 'Today';
  if (day === tomorrow) return 'Tomorrow';
  return day;
}

/** The rows of one kind (or all), grouped in order: Late first, then Today, Tomorrow and the later days. */
export function groupDue(rows: readonly DueRow[], show: Show, dayOf: (iso: string) => string, today: string, tomorrow: string): Array<[string, DueRow[]]> {
  const out = new Map<string, DueRow[]>();
  const sorted = rows.filter((r) => show === 'all' || r.kind === show).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const r of sorted) {
    const g = dueGroup(r, dayOf(r.at), today, tomorrow);
    out.set(g, [...(out.get(g) ?? []), r]);
  }
  const rank = (g: string) => (g === 'Late' ? 0 : g === KEEPING ? 1 : g === 'Today' ? 2 : g === 'Tomorrow' ? 3 : 4);
  return [...out.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

// REQ-1300: what a check-in or check-out still needs, in the words of the list; the ones that stop the car first
const NEEDS: Record<string, string> = { car_out: 'Car is still out', service: 'Car needs service', signature: 'Agreement not signed', id: 'ID not verified', deposit: 'No deposit',
  nobody: 'Nobody assigned', next_soon: 'Next renter within a day' };
export const needWords = (r: Pick<DueRow, 'needs'>): string[] => (r.needs ?? []).map((n) => NEEDS[n] ?? n.replace(/_/g, ' '));

/** Cars going out and coming back on a day, and how many of them need something (a late one counts on today). */
export function dayGlance(rows: readonly DueRow[], dayOf: (iso: string) => string, day: string, isToday: boolean): { out: number; back: number; need: number } {
  const on = rows.filter((r) => !r.ended && (r.late ? isToday : dayOf(r.at) === day));
  return { out: on.filter((r) => r.kind === 'pickup').length, back: on.filter((r) => r.kind === 'return').length, need: on.filter((r) => r.late || (r.needs ?? []).length > 0).length };
}

/** The counts on the filter chips. */
export const dueCounts = (rows: readonly DueRow[]) => ({ all: rows.length, pickup: rows.filter((r) => r.kind === 'pickup').length, return: rows.filter((r) => r.kind === 'return').length });
