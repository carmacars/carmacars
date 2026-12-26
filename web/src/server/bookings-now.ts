import 'server-only';
import type { CarPic } from '@/features/phone/Phone';
import { carPics } from './car-pics';
import { withCovers } from './car-photos';
import { door } from '@/server/door';
import type { Board, Car } from '@/features/bookings-now/model';
import type { OverdueRow, Today } from '@/features/bookings-now/today';
import type { BookingsTab } from '@/features/bookings-now/BookingsTabs';
import type { Cards } from '@/features/bookings-now/cards';

// Bookings > Now (migration 0330): one read through the door. ops_read for Admins and office staff (the database lets
// fleet and customer service in, with the money), field_read for field staff (the cars without the money). Never kept:
// every load and every 30-second refresh reads afresh.
export async function bookingsNow(userId: string, opts: { field?: boolean; va?: string | null; aal?: 'aal1' | 'aal2' | null } = {}): Promise<Board> {
  return withCovers(door<Board>(userId, opts.field ? 'field_read' : 'ops_read', 'bookings_now', opts.va ? { _va: opts.va } : {}, opts.aal));
}

type Opts = { field?: boolean; va?: string | null; aal?: 'aal1' | 'aal2' | null };
/** Every car leaving today, booked or still on an offer (7559, REQ-1361). */
export async function goingOutToday(userId: string, opts: Opts = {}): Promise<Today> {
  return withCovers(door<Today>(userId, opts.field ? 'field_read' : 'ops_read', 'going_out_today', opts.va ? { _va: opts.va } : {}, opts.aal));
}
/** Every rental with a payment past its date, the oldest first (7559, REQ-1362). */
export async function overduePayments(userId: string, opts: Opts = {}): Promise<OverdueRow[]> {
  return (await withCovers(door<{ rows: OverdueRow[] }>(userId, 'ops_read', 'overdue_payments', opts.va ? { _va: opts.va } : {}, opts.aal))).rows;
}
/** How many each of the Bookings tabs holds, for the tabs the person has. A count that cannot be read is left out. */
export async function bookingsCounts(userId: string, tabs: readonly BookingsTab[], opts: Opts = {}): Promise<Partial<Record<BookingsTab, number>>> {
  const read: Partial<Record<BookingsTab, () => Promise<number>>> = {
    today: async () => (await goingOutToday(userId, opts)).rows.filter((r) => !r.gone).length,
    returns: async () => (await door<{ rows: unknown[] }>(userId, 'ops_read', 'ended_trips', {}, opts.aal)).rows.length,
    overdue: async () => (await overduePayments(userId, opts)).length };
  return Object.fromEntries((await Promise.all(tabs.map(async (t) => [t, await read[t]?.().catch(() => 0)] as const))).filter(([, n]) => n));
}

/** The rows' car photos, renter mobiles, licences and money (0332), for bookings the caller's list already shows. */
export async function bookingCards(userId: string, ids: string[], opts: { va?: string | null; aal?: 'aal1' | 'aal2' | null } = {}): Promise<Cards> {
  if (!ids.length) return {};
  return withCovers(door<Cards>(userId, 'ops_read', 'booking_cards', { ids: ids.slice(0, 300), ...(opts.va ? { _va: opts.va } : {}) }, opts.aal)).catch(() => ({} as Cards));
}

/** Each car's photo, code and plate for the Calendar's rows (0332). */
export async function carThumbs(userId: string, ids: string[], opts: { va?: string | null; aal?: 'aal1' | 'aal2' | null } = {}): Promise<Record<string, Car>> {
  if (!ids.length) return {};
  return withCovers(door<Record<string, Car>>(userId, 'ops_read', 'car_thumbs', { ids: ids.slice(0, 500), ...(opts.va ? { _va: opts.va } : {}) }, opts.aal)).catch(() => ({}));
}

/** The app's pictures of the cars on Now (out, going out, owed and free; REQ-1323). */
export const boardPics = async (b: Board | null): Promise<Record<string, CarPic>> => (b ? carPics([...b.out, ...b.going, ...(b.stale ?? []), ...(b.money ?? [])].map((r) => r.car).concat(b.cars), 'id') : {});
