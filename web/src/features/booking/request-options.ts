// The request form's pure rules, once for the website's RequestWizard and the app's request screen (REQ-844). No imports:
// the app reads this file as it is. Field checks and their messages stay in schema.ts (the app asks the server for them).

/** Which step each field belongs to, so the wizard can check one step at a time. */
export const STEP_OF: Record<string, number> = {
  car: 1, category: 1, dates: 1, from: 1, to: 1, tf: 1, tt: 1, pickupAt: 1, pickupAddress: 1, pickupAirport: 1, returnAt: 1, returnAddress: 1, returnAirport: 1,
  first: 2, last: 2, email: 2, phone: 2, dob: 2, drivers: 2, referrer: 2, referrerKey: 2, heardAbout: 2, notifyChannel: 2,
  licClass: 3, licIssuer: 3, coverage: 3, coverageCard: 3, coverageCardAck: 3, opcfAck: 3, insInsurer: 3, insClaim: 3, insAdjuster: 3, insAdjPhone: 3, insAdjEmail: 3, insAtFault: 3, insDrivable: 3, bookingType: 3, notes: 3, addons: 4, winter: 4, babySeats: 4, agree: 5, marketing: 5, promo: 5
};
export const stepOfKey = (k: string) => STEP_OF[k.split('.')[0]!] ?? 5;

/** Age on a day from a date of birth in three fields; null when the date is not a real one. */
export function ageOn(y: string, m: string, d: string, onIso: string): number | null {
  const Y = Number(y); const M = Number(m); const D = Number(d);
  if (!Y || !M || !D || Y < 1900 || M > 12 || D > 31) return null;
  const date = new Date(Date.UTC(Y, M - 1, D));
  if (date.getUTCMonth() !== M - 1) return null;
  const [ry, rm, rd] = onIso.split('-').map(Number);
  let a = ry! - Y; if (rm! < M || (rm === M && rd! < D)) a--;
  return a;
}
export const dobIso = (y: string, m: string, d: string) => `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
// REQ-1310: a driver's name and "is this the same person", the same rules as the database (app.person_names_match, 7606).
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const sameWord = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** The whole name typed in both boxes ("Ana Diaz" and "Ana Diaz") is split once. Anything less is left as typed: a word in
 *  both boxes can be the legal name ("Juan Carlos" + "Carlos", "Singh" + "Singh Gill"). */
export function cleanName<T extends { first: string; last: string }>(d: T): T {
  const f = words(d.first); const l = words(d.last);
  const twice = f.length > 1 && f.length === l.length && f.every((w, i) => sameWord(w, l[i]!));
  return { ...d, first: (twice ? f.slice(0, -1) : f).join(' '), last: (twice ? l.slice(-1) : l).join(' ') };
}
export const fullName = (d: { first: string; last: string }) => { const c = cleanName(d); return `${c.first} ${c.last}`.trim(); };
const nameTokens = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'`\u2019\u2018]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Case, accents, punctuation, middle names and the order of the names do not matter; an initial matches a first name. */
export function sameName(a: string, b: string): boolean {
  const x = nameTokens(a); const y = nameTokens(b);
  if (!x.length || !y.length) return false;
  const covers = (p: string[], q: string[]) => p.length > 1 && q.length > 1 && (q.includes(p[0]!) || (p[0]!.length === 1 && q.some((w) => w[0] === p[0]))) && q.includes(p[p.length - 1]!);
  return x.join('') === y.join('') || covers(x, y) || covers(y, x);
}

/** The young driver band the quote prices. */
export const band = (age: number | null) => (age === null ? '26_plus' : age < 21 ? '18_to_20' : age < 26 ? '21_to_25' : '26_plus');

// REQ-1563: the Protection Plan covers drivers aged 19 to 75, every driver of the booking (app.plan_age_ok, 8019)
export const PLAN_AGE = 'The Protection Plan covers drivers aged 19 to 75: choose your own policy with OPCF 27, or credit card coverage.';
type Born = { dobY: string; dobM: string; dobD: string };
/** False once a typed date of birth is outside the plan's ages on the pickup day; a date not typed yet stops nothing. */
export const planAges = (d: Born & { drivers: Born[] }, onIso: string) =>
  [d, ...d.drivers].map((x) => ageOn(x.dobY, x.dobM, x.dobD, onIso)).every((a) => a === null || (a >= 19 && a <= 75));

export type Place = 'ours' | 'owner' | 'delivery' | 'airport';
export interface AddonChoice { code: string; quantity: number; hours?: number | null }
/** add-ons carried from the car page: ?addons=baby_seat:2,chauffeur:1:4 */
export const addonsFromQuery = (q: string | null | undefined): AddonChoice[] => (q ?? '').split(',').map((x) => x.split(':')).filter(([c]) => /^[a-z0-9_]{2,40}$/.test(c ?? ''))
  .map(([c, n, h]) => ({ code: c!, quantity: Math.min(Math.max(Number(n) || 1, 1), 20), hours: h ? Number(h) || null : null })).slice(0, 30);
/** A car's line in the list without its price: "2021 Volkswagen Jetta, black, from $60 a day" (REQ-1442). */
export const unpricedLabel = (label: string) => label.replace(/, from \$[\d,.]+ a day$/, '');
/** The add-ons as the quote and the request take them. */
export const addonsPayload = (list: AddonChoice[]) =>
  list.filter((c) => c.quantity > 0).map((c) => ({ code: c.code, quantity: c.quantity, ...(c.hours ? { hours: c.hours } : {}) }));
/** a car without an owner's location: a choice of "at the car owner's location" moves to ours */
export const noOwnerPlace = <T extends { pickupAt: Place; returnAt: Place }>(x: T): T => ({ ...x, pickupAt: x.pickupAt === 'owner' ? 'ours' : x.pickupAt, returnAt: x.returnAt === 'owner' ? 'ours' : x.returnAt });

export interface OptionsInput {
  pickupAt: Place; returnAt: Place; pickupAirport: string; returnAirport: string; coverage: string; from: string; promo: string;
  dobY: string; dobM: string; dobD: string; drivers: Array<{ dobY: string; dobM: string; dobD: string }>; addons: AddonChoice[];
}
/** What public.quote_booking prices for the form as it stands (the estimate beside the form). */
export function quoteOptions(d: OptionsInput, ctx: { todayIso: string; bookingType: 'standard' | 'non_refundable'; coverQuote?: string | null }) {
  const far = (k: Place) => k === 'delivery' || k === 'airport';
  const on = d.from || ctx.todayIso;
  return {
    booking_type: ctx.bookingType, // REQ-1171: '5' (insurance replacement) has no coverage price; REQ-1563: nor has a plan these drivers cannot have
    coverage_option: d.coverage && d.coverage !== '5' && !(d.coverage === '3' && !planAges(d, on)) ? Number(d.coverage) : undefined,
    pickup_method: far(d.pickupAt) ? 'delivered' : 'collected', return_method: far(d.returnAt) ? 'picked_up' : 'returned',
    pickup_location: d.pickupAt === 'airport' ? { kind: 'airport', airport_code: d.pickupAirport } : d.pickupAt === 'delivery' ? { kind: 'delivery' } : undefined,
    return_location: d.returnAt === 'airport' ? { kind: 'airport', airport_code: d.returnAirport } : d.returnAt === 'delivery' ? { kind: 'delivery' } : undefined,
    drivers: [{ role: 'renter', age_band: band(ageOn(d.dobY, d.dobM, d.dobD, on)) }, ...d.drivers.map((x) => ({ role: 'additional', age_band: band(ageOn(x.dobY, x.dobM, x.dobD, on)) }))],
    addons: addonsPayload(d.addons),
    promo_code: /^[A-Za-z0-9-]{3,40}$/.test(d.promo) ? d.promo.toUpperCase() : undefined,
    rentalcover_quote_id: d.coverage === '3' && ctx.coverQuote ? ctx.coverQuote : undefined
  };
}
/** REQ-1311: what public.search_available is asked for the form's drivers and options: a driver of 18 to 20 is offered only the
 *  cars that take one, and each total has the form's fees. A RentalCover quote is for one car, so it is left out. */
export const freeCarFilters = (options: { drivers: Array<{ age_band: string }>; [k: string]: unknown }) => ({
  young: options.drivers.some((x) => x.age_band === '18_to_20'), options: { ...options, rentalcover_quote_id: undefined }
});
