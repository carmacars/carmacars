// REQ-714: the staff "Check-ins and check-outs" tab. The database lists what is due (ops_read handovers_due, 5522); this
// groups it (overdue, today, tomorrow, then each day) and filters it by kind. Pure: the page and the unit test share it.
export interface DueRow { booking_number: string; kind: 'pickup' | 'return'; at: string; vehicle: string; plate: string | null; renter: string | null; late: boolean; minutes_late: number }
export type Show = 'all' | 'pickup' | 'return';

export const showOf = (v: string | undefined): Show => (v === 'pickup' || v === 'return' ? v : 'all');

/** The group a row belongs to: Overdue (a late pickup or return), Today, Tomorrow, or its date. `day` is Toronto's date of `at`. */
export function dueGroup(r: Pick<DueRow, 'late'>, day: string, today: string, tomorrow: string): string {
  if (r.late) return 'Late';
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
  const rank = (g: string) => (g === 'Late' ? 0 : g === 'Today' ? 1 : g === 'Tomorrow' ? 2 : 3);
  return [...out.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The counts on the filter chips. */
export const dueCounts = (rows: readonly DueRow[]) => ({ all: rows.length, pickup: rows.filter((r) => r.kind === 'pickup').length, return: rows.filter((r) => r.kind === 'return').length });
