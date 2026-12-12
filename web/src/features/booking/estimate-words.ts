// The words of each line of a price (PriceBreakdown, docs/blueprint/00-overview.md section 6): the line exactly as
// public.quote_booking returns it, with a label and a short note. No arithmetic on money here. Shared by the estimate on
// the website (Estimate.tsx) and the app's estimate (the mobile API's book.quote, REQ-844).
import { money } from '@/lib/format';
import { deliveryWords } from '@/features/delivery/words';

export interface QuoteLine { charge_type: string; label: string; description?: string; amount_cents: number; quantity: number; unit_amount_cents: number; detail: Record<string, unknown> }
export interface Quote {
  lines: QuoteLine[]; hst_cents: number; total_cents: number; deposit_cents: number; deposit_method: string; billable_days: number;
  km_allowance_total: number; overage_cents_per_km: number; available: boolean; problems: { code: string; message: string }[];
  coverage: { option: number | null; priced_in_offer: boolean; price_note: string | null };
  promo?: { code: string; applied: boolean; problem: string | null } | null;
}
export interface QuoteInput { vehicleId: string; from: string; to: string; tf: string; tt: string; options: Record<string, unknown> }

export interface LabelTokens { nonRef: string; addDrvPct: string }
export function describe(l: QuoteLine, t: LabelTokens): { k: string; note?: string } {
  const d = l.detail ?? {};
  const perDay = typeof d.per_day_cents === 'number' ? money(d.per_day_cents, { cents: true }) : '';
  const cap = typeof d.cap_cents === 'number' ? `, up to ${money(d.cap_cents)}` : ', no maximum';
  // 1403: the base includes the first km from our location, then a rate per km
  const distance = deliveryWords(d);
  const airport = d.kind === 'airport';
  // 0066: an add-on line (the old baby seat and winter tire codes included) names itself
  if (typeof d.pricing_unit === 'string' && typeof d.unit_price_cents === 'number') {
    const each = money(d.unit_price_cents, { cents: true });
    const upTo = typeof d.cap_cents === 'number' ? `, up to ${money(d.cap_cents)}` : '';
    const note = d.status === 'pending' ? 'We confirm it in your offer'
      : d.pricing_unit === 'per_day' ? `${each} a day${upTo}${l.quantity > 1 ? ' each' : ''}` : d.pricing_unit === 'per_hour' ? `${each} an hour${upTo}` : undefined;
    return { k: (l.description ?? l.label).replace(/ \(to be confirmed\)$/, ''), note };
  }
  switch (l.charge_type) {
    case 'rental_charge': return { k: 'Rental charge', note: `${String(d.rate_rule ?? '')}${d.capped ? ', capped' : ''}`.replace(/^./, (c) => c.toUpperCase()) };
    case 'non_refundable_discount': return { k: `Non-refundable booking, ${t.nonRef} off` };
    // 0360: one plain line, "Short-notice pricing +10%" or "Booked ahead −5%" (the database words it)
    case 'lead_time': return { k: l.description ?? l.label };
    // 1205: the car's daily minimum or maximum (the database words it)
    case 'price_limit': return { k: l.description ?? l.label };
    case 'delivery': return { k: airport ? `Delivery to ${String(d.airport_name ?? 'the airport')}` : 'Delivery to you', note: distance && (airport ? `${distance}. An airport surcharge may apply` : distance) };
    case 'pickup': return { k: airport ? `Pickup at ${String(d.airport_name ?? 'the airport')} at the end` : 'Pickup from you at the end', note: distance };
    case 'young_driver_18_20': return { k: 'Young driver fee, ages 18 to 20', note: perDay && `${perDay} a day${cap}` };
    case 'young_driver_21_25': return { k: 'Young driver fee, ages 21 to 25', note: perDay && `${perDay} a day${cap}` };
    case 'additional_driver': return { k: 'Additional driver', note: perDay && `${perDay} a day, ${t.addDrvPct} of the daily rate` };
    case 'winter_tire': return { k: 'Winter tires', note: perDay && `${perDay} a day${cap}` };
    case 'baby_seat': return { k: typeof d.seats === 'number' && d.seats > 1 ? `Baby seats (${d.seats})` : 'Baby seat', note: perDay && `${perDay} a day each${cap} each` };
    case 'coverage_sold': return { k: 'Protection Plan' };
    case 'promo_discount': return { k: 'Promo code', note: 'Off the rental charge' };
    default: return { k: l.label };
  }
}


/** The estimate's own sentences (the website's Estimate and the app's estimate). */
export const ESTIMATE_WORDS = {
  empty: 'Pick your pickup and return dates to see the price for this car.',
  checkTimes: 'Check the times',
  noPrice: 'We could not price these dates', noPriceBody: 'Send the request and we will confirm the price.',
  plan: 'Protection Plan', planNote: 'By car and driver age', planPriced: 'Priced in your offer',
  total: 'Estimated total', totalNote: 'An estimate, not final: it may go up or down in your offer. Nothing is due now.',
  deposit: 'Deposit before pickup', cardHold: 'card hold', refunded: 'charged, then refunded',
  km: 'Kilometres included', pickup: 'Pickup', return: 'Return'
} as const;
/** The car's rates while no dates are picked, as the estimate lists them. */
export function rateRows(r: { daily: number; weekend: number; weekly: number; monthly: number; multi?: number | null }): Array<[string, string]> {
  return [
    ...(r.multi
      ? [['1 to 2 days, a day', money(r.daily)], ['3 to 6 days, a day', money(r.multi)], ['7 days or more, a day', money(Math.round(r.weekly / 7))]] as Array<[string, string]>
      : [['Daily', money(r.daily)], ['Weekend day (Fri, Sat)', money(r.weekend)], ['Weekly', money(r.weekly)]] as Array<[string, string]>),
    ['Monthly (30 days)', money(r.monthly)]
  ];
}
