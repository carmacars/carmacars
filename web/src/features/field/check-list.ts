// REQ-1390: the rows of the Check-in page. The database sends them late first; a search keeps those that match the renter,
// the plate or the booking number, however it is spaced or cased.
export interface CheckRow { id: string; kind: 'pickup' | 'return'; at: string; due: boolean; late: boolean; place: string | null; car: string; plate: string | null; booking_number: string; renter: string | null;
  /** BR-506 (7779): a check-out whose check-in was never recorded: that is recorded first, at the booked time */ unrecorded?: boolean }

const flat = (s: string | null) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function checkRows(rows: CheckRow[], q: string): CheckRow[] {
  const want = flat(q);
  return want ? rows.filter((r) => [r.renter, r.plate, r.booking_number].some((v) => flat(v).includes(want))) : rows;
}
