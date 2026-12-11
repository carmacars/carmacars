// The chauffeur price (migration 0093): one copy for the request form on the site (ChauffeurForm.tsx) and in the app
// (src/ui/pagesb/form.tsx, REQ-844). Pure, no imports: the money format is passed in.

/** The renter's price for a booking: 2 hours at the 2-hour rate, 3 or more at the 3+ hour rate, a hour (before HST). */
export const chauffeurPrice = (v: { rate_2h_cents: number; rate_3plus_cents: number }, hours: number) =>
  hours * (hours === 2 ? v.rate_2h_cents : v.rate_3plus_cents);

/** The estimate under the form: the hours line, the HST and the estimated total. */
export function estimateRows(v: { name: string; rate_2h_cents: number; rate_3plus_cents: number }, hours: number, hstBps: number, money: (c: number) => string): Array<[string, string]> {
  const price = chauffeurPrice(v, hours);
  const hst = Math.round((price * hstBps) / 10000);
  return [[`${v.name}, ${hours} hours at ${money(hours === 2 ? v.rate_2h_cents : v.rate_3plus_cents)} an hour`, money(price)], ['HST', money(hst)], ['Estimated total', money(price + hst)]];
}
export const ESTIMATE_NOTE = 'Guideline rates; final price confirmed after review. No payment to send a request.';
