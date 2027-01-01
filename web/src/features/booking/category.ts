// REQ-1515: book by type ("Economy sedan"): we pick the car. The words and the small rules, once for the website's request
// form, the Cars and home pages and the app (no imports: the app reads this file as it is). The picking itself and its price
// are the database's (public.car_type_prices, 7920).

/** One type as public.car_type_prices gives it. free: has a car (for the dates, when given); taken: not on these dates; none: no car of the type now. */
export interface TypePrice { code: string; label: string; state: 'free' | 'taken' | 'none'; from_cents?: number; total_cents?: number; days?: number; vehicle_id?: string; slug?: string; car?: string; seats?: number; photo?: string }

export const TYPE = {
  h: 'Pick a type. We pick the car.', lead: 'Tell us the kind of car and your dates. You see the price before you send anything.',
  group: 'We pick the car for you', cars: 'Choose the car yourself', none: 'None right now',
  orSimilar: (car: string) => `${car} or similar`,
  promise: (car: string) => `${car ? `${car} or similar.` : 'We pick the car.'} If it has to change, you get a similar one at the same price.`,
  datesHint: (maxDays: string) => `Tap the pickup date, then the return date. One booking covers up to ${maxDays} days.`,
  finding: 'Finding a car for your dates.', failed: 'We could not check the cars just now. Tap Try again.', again: 'Try again'
} as const;
/** "Economy sedan" inside a sentence: "economy sedan"; "SUV" stays "SUV" */
const low = (label: string) => (/^[A-Z][a-z]/.test(label) ? label.slice(0, 1).toLowerCase() + label.slice(1) : label);
export const TYPE_CODE = /^[a-z0-9_]{2,20}$/;
const perDay = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} a day`;
/** A type's line in the list: "Economy sedan, from $60 a day" (no price on an insurance replacement, REQ-1442) */
export const typeLine = (t: TypePrice, noPrice = false) => (t.state === 'none' ? `${t.label} (${TYPE.none.toLowerCase()})` : noPrice || !t.from_cents ? t.label : `${t.label}, from ${perDay(t.from_cents)}`);
export const fromLine = (t: TypePrice) => (t.state === 'none' || !t.from_cents ? TYPE.none : `From ${perDay(t.from_cents)}`);
/** The "From $X a day" of the summary before dates are chosen: the type's own price, as its line says, never the lower month rate of the car picked for it */
export const fromCentsOf = (type: TypePrice | null, car: { from: number } | null | undefined) => (type ? type.from_cents ?? 0 : car?.from ?? 0);
/** What is wrong with the type chosen, in words; '' when a car is picked */
export const typeProblem = (t: TypePrice | null) => (!t || t.state === 'free' ? '' : t.state === 'taken'
  ? `No ${low(t.label)} is available for these dates. Change the dates or choose another type.` : `We have no ${low(t.label)} right now. Choose another type or a car.`);
/** What the pick depends on: a change of any of these asks for the car again. A promo code or the plan's quote never changes the car. */
export const pickAsk = (x: { category: string; from: string; to: string; tf: string; tt: string; options: object }) => {
  const o: Record<string, unknown> = { ...x.options, promo_code: undefined, rentalcover_quote_id: undefined };
  return { type: x.category, dates: x.from && x.to ? [x.from, x.to, x.tf, x.tt] : null, options: o };
};
/** The link to the form for a type; the dates in the page's address come along */
export const typeHref = (code: string, search = '') => {
  const was = new URLSearchParams(search); const q = new URLSearchParams({ type: code });
  for (const k of ['from', 'to', 'tf', 'tt']) { const v = was.get(k); if (v) q.set(k, v); }
  return `/book?${q}`;
};
