// What a change of a fee did, in one line for staff (7525, REQ-1335), on the site and in the app.
export interface PriceChange { total_cents: number; total_before_cents?: number; open_cents: number; offer_version?: number; credit_cents?: number; told?: boolean }
const fmt = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function priceChangeWords(r: PriceChange): string {
  const total = r.total_before_cents !== undefined ? `Total ${fmt(r.total_before_cents)} to ${fmt(r.total_cents)}` : `Total ${fmt(r.total_cents)}`;
  if (r.offer_version) return `${total}; the renter has the updated offer (version ${r.offer_version}).`;
  const money = r.open_cents > 0 ? `${fmt(r.open_cents)} to collect` : (r.credit_cents ?? 0) > 0 ? `a credit of ${fmt(r.credit_cents!)} waits in Finance for approval` : 'nothing more to collect';
  return `${total}; ${money}.${r.told ? ' The renter was emailed.' : ''}`;
}
