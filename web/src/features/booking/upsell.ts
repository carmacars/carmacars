// REQ-UPSELL (Abbas Dec 12): a small nudge while a rental is requested: "add N more days and the weekly (or monthly) rate
// applies". Built only from the car's real rates and the quote's rental charge, with the rule public.calc_rental_charge
// uses (features/rates/rates.ts): 7 days cost the weekly rate, 30 days the monthly rate, and a shorter stay never costs
// more than the longer one. No imports: the website's Estimate and the app's book.quote read this file as it is. Pure.
export interface Upsell { addDays: number; toDays: number; kind: 'week' | 'month'; extraCents: number; perDayNowCents: number; perDayThenCents: number }

const fmt = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** days: billable days of the quote; rentalCents: the quote's rental charge line; weekly and monthly: the car's rates (cents, 0 or null when not set). */
export function upsell(p: { days: number; rentalCents: number; weekly: number | null; monthly: number | null; maxDays: number }): Upsell | null {
  const { days, rentalCents } = p;
  if (!(days > 0) || !(rentalCents > 0)) return null;
  const aim = (toDays: number, price: number | null, kind: 'week' | 'month', maxAdd: number): Upsell | null => {
    if (!price || price <= 0 || toDays > p.maxDays || toDays <= days || toDays - days > maxAdd) return null;
    const extra = price - rentalCents;
    const now = rentalCents / days; const then = price / toDays;
    // only when each day gets cheaper and the stay does not cost less than now (the rate's own rule)
    if (extra < 0 || then >= now) return null;
    return { addDays: toDays - days, toDays, kind, extraCents: extra, perDayNowCents: Math.round(now), perDayThenCents: Math.round(then) };
  };
  if (days < 7) return aim(7, p.weekly, 'week', 3);
  if (days < 30) return aim(30, p.monthly, 'month', 9);
  return null;
}

/** The nudge in the renter's words. */
export function upsellText(u: Upsell): { text: string; button: string } {
  const n = `${u.addDays} more day${u.addDays === 1 ? '' : 's'}`;
  const period = u.kind === 'week' ? 'weekly rate' : 'monthly rate';
  const more = u.extraCents > 0 ? `for ${fmt(u.extraCents)} more in total` : 'at no extra cost';
  return { text: `Add ${n} and the ${period} applies, ${more}. Each day costs ${fmt(u.perDayThenCents)} instead of ${fmt(u.perDayNowCents)}.`, button: `Add ${u.addDays} day${u.addDays === 1 ? '' : 's'}` };
}
