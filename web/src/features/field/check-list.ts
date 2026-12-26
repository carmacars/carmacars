// REQ-1390: the rows of the Check-in page. A search keeps those that match the renter,
// the plate or the booking number, however it is spaced or cased.
export interface CheckRow { id: string; kind: 'pickup' | 'return'; at: string; due: boolean; late: boolean; place: string | null; car: string; plate: string | null; booking_number: string; renter: string | null;
  /** BR-506 (7779): a check-out whose check-in was never recorded: that is recorded first, at the booked time */ unrecorded?: boolean;
  /** 7873: the job page opens from 36 hours before to 24 hours after it is done; a row that does not open is no link */ opens: boolean }

const flat = (s: string | null) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function checkRows(rows: CheckRow[], q: string): CheckRow[] {
  const want = flat(q);
  return want ? rows.filter((r) => [r.renter, r.plate, r.booking_number].some((v) => flat(v).includes(want))) : rows;
}

/** BR-507: today's first, by time; then the late ones, the newest first; then what is coming up. Oldest first put today's cars far down the page. */
export function checkGroups(rows: CheckRow[]): { title: string; rows: CheckRow[] }[] {
  const by = (a: CheckRow, b: CheckRow) => Date.parse(a.at) - Date.parse(b.at);
  return [
    { title: 'Today', rows: rows.filter((r) => r.due && !r.late).sort(by) },
    { title: 'Late', rows: rows.filter((r) => r.late).sort((a, b) => by(b, a)) },
    { title: 'Coming up', rows: rows.filter((r) => !r.due).sort(by) }
  ].filter((g) => g.rows.length > 0);
}
