// REQ-293 (Nov 29): the car swap's price choice. Pure: the CarChange form and its unit test read it.
// "When swapping a car, u should be able to keep the same price or adjust the price."
export type PriceChoice = 'keep' | 'adjust';
export interface CarOption { vehicle_id: string; name: string; plate: string | null; total_cents: number; difference_cents: number }
export interface CarOptions { refusal: string | null; total_cents: number; rental_cents?: number; cars: CarOption[] }
export interface CarPreview { old_total_cents: number; total_cents: number; difference_cents: number; refund_cents: number; open_cents: number }

const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (c: number) => (c === 0 ? 'same price' : `${c > 0 ? '+' : '-'}${dollars(Math.abs(c))}`);

/** A car in the list: its name, and the total on its own rate sheet (what "Adjust the price" gives without a typed price). */
export const carLabel = (v: CarOption) => `${v.name}${v.plate ? `, ${v.plate}` : ''}: its rate sheet ${dollars(v.total_cents)} (${signed(v.difference_cents)})`;

/** The typed rental charge for the whole trip, in cents; null when empty; NaN when it is not an amount. */
export function typedRental(s: string): number | null {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : Number.NaN;
}

/** What goes to the database (app.car_change): keep sends no price at all. */
export function carChangePayload(f: { booking: string; vehicle: string; price: PriceChoice; rental: string; reason: string }): Record<string, unknown> {
  const p: Record<string, unknown> = { booking: f.booking, vehicle: f.vehicle, price: f.price, reason: f.reason.trim() };
  const r = f.price === 'adjust' ? typedRental(f.rental) : null;
  if (r !== null && !Number.isNaN(r)) p.rental_charge_cents = r;
  return p;
}

/** The preview line under the form. */
export function previewLine(x: CarPreview, price: PriceChoice): string {
  if (price === 'keep') return `Same price: the total stays ${dollars(x.old_total_cents)}.`;
  const base = `New total ${dollars(x.total_cents)} (${signed(x.difference_cents)}, was ${dollars(x.old_total_cents)}).`;
  if (x.refund_cents > 0) return `${base} ${dollars(x.refund_cents)} back to the renter goes to To do for approval; nothing is refunded by itself.`;
  if (x.difference_cents > 0) return `${base} ${dollars(x.difference_cents)} more is left open for the renter to pay.`;
  return base;
}
