// REQ-1244: the shapes of the booking_cars read (7351) and the words under the timeline. No imports, so the unit tests run it as is.
export interface CarSegment { seq: number; vehicle_id: string; car: string; plate?: string; from: string; to: string; days: number; is_last: boolean; current: boolean; rental_cents: number; owner?: string; mode?: string; reason?: string }
export interface BookingCarsData { booking: string; status: string; cars: number; segments: CarSegment[]; deposit_cents: number; deposit: string; billable_days: number; rental_cents: number }

const DEPOSIT: Record<string, string> = { none: 'No deposit', waived: 'Deposit waived', held: 'Deposit held', collected: 'Deposit collected', failed: 'Deposit failed', released: 'Deposit released', not_taken: 'Deposit not taken yet' };
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The line under the timeline: the one deposit, whatever the number of cars. */
export function depositLine(d: Pick<BookingCarsData, 'deposit' | 'deposit_cents' | 'cars'>): string {
  if (d.deposit === 'none') return 'No deposit on this booking.';
  return `${DEPOSIT[d.deposit] ?? 'Deposit'}: ${dollars(d.deposit_cents)}${d.cars > 1 ? `, the same deposit for all ${d.cars} cars` : ''}.`;
}
