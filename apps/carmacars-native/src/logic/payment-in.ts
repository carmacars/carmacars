// A payment received (REQ-976): the checks and the fields of web/src/features/finance/QuickPayment.tsx, sent to the same action.
export interface Paid { amount: string; received_on: string; method: string; reference: string; payer: string; received_by: string; note: string }
export interface Part { booking: string; covers: string; amount: string }

export const cents = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };

const used = (f: Paid, parts: Part[]) => parts.filter((x) => x.booking.trim())
  .map((x) => ({ booking: x.booking.trim().toUpperCase(), covers: x.covers, amount_cents: cents(x.amount) || (parts.length === 1 ? cents(f.amount) : 0) }));

/** Why the payment cannot be recorded yet; null when it can. */
export function paymentWhy(f: Paid, parts: Part[]): string | null {
  const total = cents(f.amount); const u = used(f, parts);
  if (f.method === 'card') return 'A card or Airwallex payment records itself';
  if (total <= 0) return 'Enter the amount received';
  if (u.some((x) => x.amount_cents <= 0)) return 'Enter the amount for each booking';
  return u.reduce((t, x) => t + x.amount_cents, 0) > total ? 'The bookings add up to more than the payment' : null;
}

export const payload = (f: Paid, parts: Part[], confirm: boolean) => ({ amount_cents: cents(f.amount), received_on: f.received_on, method: f.method, reference: f.reference.trim(),
  payer_name: f.payer.trim(), received_by: f.received_by, note: f.note.trim(), parts: used(f, parts), confirm });
