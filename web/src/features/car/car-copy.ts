// The words of a car's page (/cars/[slug]), once for the website's page and the app's car screen (REQ-844: the mobile
// API's book.car sends them). Each part takes the car and the page's token filler; nothing here prices a trip.
import { money, FUEL_LABEL } from '@/lib/format';
import { deliveryFrom } from '@/lib/delivery';
import type { CarPage } from '@/lib/types';

type F = (s: string) => string;
export type Row = [string, string];
/** A row whose value has a test id on the website. */
export type TRow = [string, string, string?];

export const name = (c: Pick<CarPage, 'make' | 'model'>) => `${c.make} ${c.model}`;
/** 0093: the lowest price a day (a car priced in tiers is cheapest at 7 days or more) */
export const fromDay = (c: Pick<CarPage, 'daily_rate_cents' | 'long_term_rate_cents'>) => Math.min(c.daily_rate_cents, c.long_term_rate_cents ?? c.daily_rate_cents);
// the VIN decoder's words ("FWD/Front-Wheel Drive") read as the sample cars' ("Front-wheel drive"); the database stores them so since 0073
export const driveOf = (d: string | null) => (!d ? null : /all.?wheel|awd/i.test(d) ? 'All-wheel drive' : /four.?wheel|4wd|4x4/i.test(d) ? 'Four-wheel drive'
  : /front.?wheel|fwd/i.test(d) ? 'Front-wheel drive' : /rear.?wheel|rwd/i.test(d) ? 'Rear-wheel drive' : d);

/** The heading: the make, then the model with a partner car's trim and a twin's mark (0104). */
export const heading = (c: CarPage) => ({ make: c.make, rest: `${c.model}${c.guideline_rates && c.trim ? ` ${c.trim}` : ''}${c.seo_mark ? ` (${c.seo_mark})` : ''}` });
export function lead(c: CarPage, city: string): string {
  return `${[c.year, c.trim].filter(Boolean).join(' ')}${c.colour ? `${c.year || c.trim ? ', ' : ''}${c.colour}` : ''}${c.year || c.trim || c.colour ? '. ' : ''}For rent in ${city}.${c.year_approximate ? ' Year confirmed when you book.' : ''}`;
}
export const PERKS = { insurance: 'Insurance included: no personal auto policy needed', noCard: 'No credit card needed: debit accepted' } as const;
export function keySpecs(c: CarPage): Row[] {
  const ev = c.fuel === 'electric';
  return [
    ...(c.seats ? [['Seats', String(c.seats)] as Row] : []),
    ['Gearbox', /^automatic/i.test(c.transmission ?? '') ? 'Automatic' : c.transmission ?? ''],
    [ev ? 'Power' : 'Fuel', ev ? 'Electric' : FUEL_LABEL[c.fuel] ?? c.fuel],
    ['Km a day', String(c.km_allowance_per_day)]
  ];
}
export const GUIDELINE_NOTE = 'Guideline rates; final price confirmed after review.';
export const carCodeNote = (code: string) => `Car code ${code}: quote it when you call or chat with us.`;
/** r48 conversion: the whole price at a glance (the car's own rates and deposit). */
export function priceClarity(c: CarPage, t: { monthDays: string; hst: string }): string[] {
  return [
    ...(c.weekly_rate_cents > 0 ? [`${money(c.weekly_rate_cents)} a week`] : []),
    ...(c.monthly_rate_cents > 0 ? [`${money(c.monthly_rate_cents)} for ${t.monthDays} days`] : []),
    ...(c.deposit_cents > 0 ? [`${money(c.deposit_cents)} deposit before pickup, never when you book`] : []),
    `Before ${t.hst} HST. Your offer shows the full total before you pay.`
  ];
}
export const CTA = { check: 'Check dates and price', direct: 'Request this car', bookedUp: 'Booked up for now.', similarReady: 'Similar cars are ready to book' } as const;
export const TRUST: Array<[string, string]> = [['shield', 'No payment to request'], ['clock', 'A person confirms the car and the price'], ['card', 'Pay only after you approve the offer'], ['star', 'Every fee shown before you pay']];
export const POPULAR = { lead: 'Popular:', body: 'this car is in high demand.', link: 'See similar cars', after: 'ready for your dates.' } as const;
export const EXAMPLE_NOTE = 'This is an example of the cars we rent. Send your dates and we suggest a similar real car with its price. Nothing is booked or charged.';
export const REQUEST_NOTE = 'Request to book: no payment until we confirm and you approve. Signed in with a complete profile and a verified licence, you can book instantly and pay now.';
export const NAV: Array<[string, string]> = [['rates', 'Rates'], ['dates', 'Dates and price'], ['specs', 'Specs'], ['need', 'Requirements'], ['coverage', 'Coverage'], ['delivery', 'Delivery'], ['cancel', 'Cancelling'], ['questions', 'Questions']];

/** Rates: the rows (label, price, note) and the line under them. */
export function rates(c: CarPage, F: F): { tiers: boolean; rows: Array<[string, string, string]>; note: string; guideline: string | null } {
  const tiers = !!c.multi_day_rate_cents;
  const rows: Array<[string, string, string]> = tiers
    ? [['1 to 2 days', money(c.daily_rate_cents), 'a day, any day of the week'], ['3 to 6 days', money(c.multi_day_rate_cents), 'a day'],
      ['7 days or more', money(c.long_term_rate_cents ?? Math.round(c.weekly_rate_cents / 7)), F(`a day; ${money(c.weekly_rate_cents)} a week`)],
      ['Monthly', money(c.monthly_rate_cents), F('{{monthDays}} days; a longer rental pays it for each {{monthDays}} days')]]
    : [['Daily', money(c.daily_rate_cents), 'Monday to Thursday, and Sunday'], ['Weekend day', money(c.weekend_rate_cents), 'Days starting Friday or Saturday'],
      ['Weekly', money(c.weekly_rate_cents), F(`${money(Math.round(c.weekly_rate_cents / 7))} a day for {{weekFrom}} to {{maxDaysLess1}} days`)],
      ['Monthly', money(c.monthly_rate_cents), F('{{monthDays}} days; a longer rental pays it for each {{monthDays}} days')]];
  const note = tiers
    ? F('A day is 24 hours from your pickup time, and a part day counts as a day. A trip is never charged more than the weekly rate for 6 days or less. Rates are before {{hst}} HST.')
    : F('A day is 24 hours from your pickup time, and a part day counts as a day. Trips of 1 to {{weekFromLess1}} days are capped at the weekly rate, and {{weekFrom}} to {{maxDaysLess1}} days at the monthly rate. Rates are before {{hst}} HST.');
  return { tiers, rows, note, guideline: c.guideline_rates ? 'Guideline rates; final price confirmed after review. We check the driver, the car and how it will be used, and your offer shows the price before you pay anything.' : null };
}

/** Specs: the vehicle table and the driving table. */
export function specs(c: CarPage, classText: string): { vehicle: Row[]; driving: Row[]; featuresTitle: string; photosNote: string } {
  const ev = c.fuel === 'electric';
  const drive = driveOf(c.drivetrain);
  const consumption = typeof c.specs.consumption === 'string' ? c.specs.consumption : null;
  const bags = typeof c.specs.luggage_bags === 'number' ? c.specs.luggage_bags : c.luggage ? Number(c.luggage) : null;
  const vehicle: Row[] = [['Model year', c.year ? String(c.year) : 'Confirmed when you book'], ...(c.trim ? [['Trim', c.trim] as Row] : []), ...(c.body_style ? [['Body', c.body_style] as Row] : []),
    ...(c.colour ? [['Colour', c.colour] as Row] : []), ...(c.seats ? [['Seats', String(c.seats)] as Row] : []), ...(c.doors ? [['Doors', String(c.doors)] as Row] : [])];
  const driving: Row[] = [['Transmission', c.transmission ?? ''], ...(drive ? [['Drive', drive] as Row] : []), [ev ? 'Power' : 'Fuel', FUEL_LABEL[c.fuel] ?? ''],
    ...(consumption ? [[ev ? 'Range' : 'Consumption', consumption] as Row] : []), ...(bags ? [['Luggage', `${bags} large ${bags === 1 ? 'bag' : 'bags'}`] as Row] : []), ['Classes', classText]];
  return { vehicle, driving, featuresTitle: 'In this car', photosNote: 'Photos are representative. Colour, trim and features may differ.' };
}

/** Kilometres and deposit: two figures, each with its line. */
export function included(c: CarPage, F: F) {
  return {
    title: 'Kilometres and deposit',
    km: { n: `${c.km_allowance_per_day} km`, h: 'included each day', body: `Your allowance is ${c.km_allowance_per_day} km times the days you book, used however you like across the trip. Past that it is ${money(c.overage_cents_per_km, { cents: true })} a kilometre.` },
    deposit: { n: money(c.deposit_cents), h: 'deposit before pickup', body: F('Taken about {{depLead}} before pickup, never when you book. A hold on your card, not a charge, renewed on your card on a long rental. We release the balance within {{releaseDays}} after return.') }
  };
}

/** What you need: the rows (the third is a test id on the website). */
export function need(c: CarPage, F: F, fees: { ydA: number | null; ydB: number | null; addPerDay: number | null }): TRow[] {
  return [
    ['Age', F('{{minAge}} or older at pickup')],
    ['Licence', F('Ontario {{licence}}, valid for the whole rental')],
    ['Card', c.no_credit_card ? 'No credit card needed: a credit or debit card in your name' : 'A credit card in your name', 'need-card'],
    ...(c.insurance_included ? [['Insurance', 'Included: no personal auto policy needed', 'need-insurance'] as TRow] : []),
    ['Young driver fee', F(`${c.allows_18_to_20 && fees.ydA !== null ? `${money(fees.ydA)} a day for ages {{youngA}}, ` : ''}${fees.ydB !== null ? `${money(fees.ydB)} a day for ages {{youngB}}. ` : ''}No maximum.`)],
    ...(fees.addPerDay !== null ? [['Additional drivers', F(`${money(fees.addPerDay)} a day each ({{addDrvPct}} of the daily rate), no maximum. Each one meets the same rules and signs the agreement.`)] as TRow] : []),
    ['At pickup', 'Your original licence and the card you paid with']
  ];
}
export const NEED_LINK = 'Requirements in full';

/** Coverage: the sentence, the options (none when insurance is included) and the damage line. */
export function coverage(c: CarPage, F: F, options: Array<{ title: string; body: string }>) {
  return {
    included: c.insurance_included ? 'Insurance is included with this car: you do not need a personal auto policy, the OPCF 27 endorsement or credit card coverage. We confirm the coverage and any deductible in your offer.' : null,
    intro: `Third-party liability coverage is included in the rate. For damage to the ${c.model} itself, have one of these in place before pickup.`,
    options: c.insurance_included ? [] : options.map((o, i) => ({ n: `Option ${i + 1}`, title: o.title, body: F(o.body) })),
    damage: F('If the car is damaged: under {{deductible}} you are billed the repair at cost. At {{deductible}} or more we claim on our fleet policy and you pay the {{deductible}} deductible.'),
    more: 'More on coverage'
  };
}

/** Pickup and delivery: the rows and the line under them. */
export function delivery(c: CarPage, F: F, o: { deliveryMinCents?: number | null; ownerLocation: boolean }) {
  const from = deliveryFrom(c.delivery_fee_cents, o.deliveryMinCents);
  const rows: Row[] = [
    ['Delivered to an address', from > 0 ? `${money(from)} plus distance from our location` : 'Quoted with your offer'],
    ['Picked up from you at the end', `${money(c.pickup_fee_cents)} plus distance`],
    [F('At {{airports}}'), 'The same, plus distance. An airport surcharge may apply'],
    ['Collect it yourself', `No charge, at our location${o.ownerLocation ? ' or at the car owner’s location' : ''}`]
  ];
  return { title: 'Pickup and delivery', rows, note: 'Delivery goes anywhere. We price the distance in your offer. Whichever you choose, we hand the car to you in person, check your licence and card, and walk around the car together.', more: 'How delivery works' };
}

/** Cancelling: the tiers (the first that fits applies) and the line under them. */
export function cancelling(F: F) {
  const rows: Row[] = [
    [F('Within {{cGrace}} hours of booking, and {{cEarly}} hours or more before pickup'), F('{{c1}} back')],
    [F('{{cEarly}} hours or more before pickup'), F('{{c2}} back')],
    [F('{{cLate}} to {{cEarly}} hours before pickup'), F('{{c3}} back')],
    [F('Less than {{cLate}} hours, or a no-show'), 'No refund']
  ];
  return { title: 'Cancelling', rows, note: F('The first row that fits applies. A non-refundable booking takes {{nonRef}} off the rental charge and is not refunded if you cancel. If we cancel, you get everything back.'), more: 'Cancellation policy' };
}

/** Reviews: the heading and the line under it. */
export function reviewsHead(s: { count: number; average: number | null; rentals?: number | null }, own: boolean) {
  return {
    title: own ? 'Reviews of this car' : 'What renters say about CarmaCars',
    line: `${s.count} ${s.count === 1 ? 'review' : 'reviews'} ${own ? 'from renters of this car' : 'from our renters'}${s.average !== null ? `, ${s.average} out of 5 on average` : ''}. Each shows where we received it.${own && s.rentals ? ` This car has completed ${s.rentals} rentals with us.` : ''}`
  };
}
export const questionsTitle = (c: Pick<CarPage, 'model'>) => `Questions about the ${c.model}`;
export const similarTitle = (c: Pick<CarPage, 'popular'>) => (c.popular ? 'Popular: see similar cars' : 'Similar cars');

/** The Dates and price box (CarBooking) and its sticky bar. */
export const BOOKING = {
  title: 'Dates and price',
  anyCar: 'Any car, any time',
  anyCarBody: (h: number) => `Your tier lets you request this car on any dates, even ones it shows as taken. We will open it up for you and answer within ${h} ${h === 1 ? 'hour' : 'hours'}.`,
  anyCarTaken: ' These dates are taken now: your request goes to our Fleet team first.',
  taken: 'Those dates are taken',
  clash: (from: string, to: string) => `This car is booked for part of ${from} to ${to}. Pick other dates below, or look at similar cars.`,
  noLive: 'Live availability is not loading', noLiveBody: 'You can still send a request and we will confirm.',
  crossed: 'Days already booked are crossed out.', seeFull: 'See full availability',
  pickupTime: 'Pickup time', returnTime: 'Return time',
  deliver: 'Deliver it to me', collect: 'Pick it up from me at the end', plusDistance: (fee: string) => `+${fee} plus distance`,
  age: 'Driver’s age at pickup', ageOlder: (a: string) => `${a} or older`,
  addons: 'Add-ons', optional: 'optional', chosen: (n: number) => ` (${n} chosen)`,
  notice: (notice: string) => `Pickup and return any time, day or night, with at least ${notice}’ notice. You choose the place in your request.`,
  estimate: 'Your estimate', request: 'Request to book', instant: 'Book instantly',
  instantAssure: (cardsOn: boolean) => ['You pay now.', ` You fill in your details, then sign and pay${cardsOn ? '' : ' by Interac e-Transfer'}; the car is confirmed at this price. If it was taken a moment ago, it goes to us as a request with no charge.`] as const,
  requestAssure: (offerHours: string) => ['No payment now.', ` A salesperson sends the final price as an offer, open for ${offerHours} hours. The car is booked only when you accept it, sign and pay. If someone else pays for it first, we offer another car or other dates.`] as const,
  barFrom: (daily: string) => `From ${daily}`, barPick: 'a day. Pick dates for a total', changeDates: 'Change dates'
} as const;
