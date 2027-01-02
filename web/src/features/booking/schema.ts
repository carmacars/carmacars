import { z } from '@/lib/zod';
import { email, phone } from '@/features/forms/schemas';

// The booking request: one schema for the browser and the server action (docs/blueprint/08-forms.md
// section 2). The database checks everything again in public.submit_booking_request; this schema
// gives the person a clear message first. Policy numbers come from the database (site_facts).
export interface RequestRules { minAge: number; maxDays: number; maxAdditional: number; maxSeats: number; noteMax: number; licenceClasses: string[]; otherLicence: boolean; noticeMinutes: number; nonRefMinDays?: number }

// session: the address field's Google session token (0113), so the Place Details lookup at submit closes the same
// billing session as the suggestions that found the place
export const place = z.object({ label: z.string().trim().max(300).default(''), placeId: z.string().trim().max(300).default(''), session: z.string().trim().max(64).optional() });
const dobFields = { dobY: z.string().trim().default(''), dobM: z.string().trim().default(''), dobD: z.string().trim().default('') };
export const driverSchema = z.object({ first: z.string().trim().default(''), last: z.string().trim().default(''), email: z.string().trim().default(''), licClass: z.string().default(''), ...dobFields });

export const requestShape = z.object({
  car: z.string().trim().default(''),
  // REQ-1515: booked by type ("economy_sedan"): the car above is the one we picked; '' when the person chose the car
  category: z.string().regex(/^[a-z0-9_]{0,20}$/).catch('').default(''),
  from: z.string().default(''), to: z.string().default(''), tf: z.string().default('10:00'), tt: z.string().default('10:00'),
  pickupAt: z.enum(['ours', 'owner', 'delivery', 'airport']).default('ours'), pickupAddress: place.default({ label: '', placeId: '' }), pickupAirport: z.string().default(''),
  returnAt: z.enum(['ours', 'owner', 'delivery', 'airport']).default('ours'), returnAddress: place.default({ label: '', placeId: '' }), returnAirport: z.string().default(''),
  first: z.string().trim().default(''), last: z.string().trim().default(''), email: z.string().trim().default(''), phone: z.string().trim().default(''), ...dobFields,
  drivers: z.array(driverSchema).default([]), referrer: z.string().trim().max(100).default(''),
  /** 5132: the team member or partner chosen in "Who referred you?" ('s:' and a staff id, 'p:' and a partner code); empty: typed only */
  referrerKey: z.string().max(60).regex(/^$|^s:[0-9a-f-]{36}$|^p:[A-Z0-9]{4,12}$/).default(''),
  // 0410: "How did you hear about us?" (optional), kept on the booking for the bookings-by-channel report
  heardAbout: z.enum(['', 'fb_marketplace', 'instagram', 'tiktok', 'facebook', 'google', 'kijiji', 'word_of_mouth', 'repeat', 'other']).catch('').default(''),
  licClass: z.string().default(''), licIssuer: z.string().trim().max(100).default(''),
  coverage: z.string().default(''),
  // 2541: card coverage only with a card from our list that covers the car and the promise to pay with it; OPCF 27 only
  // with the promise to upload the policy; otherwise the Protection Plan
  coverageCard: z.string().max(40).default(''), coverageCardAck: z.boolean().default(false), opcfAck: z.boolean().default(false),
  // REQ-1171: coverage '5' is an insurance replacement (the renter had an accident): what they know of the claim; no price
  insInsurer: z.string().trim().max(120).default(''), insClaim: z.string().trim().max(60).default(''), insAdjuster: z.string().trim().max(120).default(''),
  insAdjPhone: z.string().trim().max(40).default(''), insAdjEmail: z.string().trim().max(200).default(''),
  insAtFault: z.enum(['', 'yes', 'no', 'unknown']).catch('').default(''), insDrivable: z.enum(['', 'yes', 'no']).catch('').default(''),
  bookingType: z.enum(['standard', 'non_refundable']).default('standard'),
  // 0066: add-ons replace the winter tire and baby seat fields (kept so an older saved draft still loads; it is converted)
  winter: z.boolean().default(false), babySeats: z.number().int().min(0).default(0), notes: z.string().default(''),
  addons: z.array(z.object({ code: z.string().trim().regex(/^[a-z0-9_]{2,40}$/), quantity: z.number().int().min(0).max(20), hours: z.number().min(0).max(24).nullable().optional() })).max(30).default([]),
  agree: z.boolean().default(false), marketing: z.boolean().default(false),
  // 0096: how we reach the renter about this request (empty: the default, Both with a verified phone, otherwise Email)
  notifyChannel: z.enum(['', 'email', 'text', 'both']).default(''),
  // a promo code (a discount game's prize, a come-back code): checked by the quote and again when the request is sent
  promo: z.string().trim().max(40).regex(/^[A-Za-z0-9-]*$/, 'A promo code has letters, numbers and dashes only.').default('')
});
export type RequestData = z.infer<typeof requestShape>;
export const emptyRequest = (): RequestData => requestShape.parse({});

export { ageOn, dobIso, STEP_OF, stepOfKey } from './request-options';
import { ageOn, dobIso, fullName, PLAN_AGE, planAges, sameName } from './request-options';
const isEmail = (v: string) => email.safeParse(v).success;

export const DRIVER_IS_YOU = 'This is the main driver, who is already included. Remove them here: there is no additional driver fee for the main driver.';

/** Checks the whole request; `issues` maps a field key (or dates, dob, drivers.N.x) to a message. */
export function checkRequest(v: RequestData, r: RequestRules, ctx: { todayIso: string; nowMinutes: number; knownCar: boolean; emailOptional?: boolean; insuranceIncluded?: boolean }): Record<string, string> {
  const e: Record<string, string> = {};
  const set = (k: string, m: string) => { if (!(k in e)) e[k] = m; };
  // step 1
  if (!v.car || !ctx.knownCar) set('car', 'Choose a car.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.from) || !/^\d{4}-\d{2}-\d{2}$/.test(v.to)) set('dates', !v.from ? 'Pick a pickup date and a return date.' : 'Pick a return date.');
  else {
    const mins = (iso: string, t: string) => Date.parse(iso + 'T00:00:00Z') / 6e4 + Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const a = mins(v.from, v.tf); const z = mins(v.to, v.tt);
    if (z <= a) set('dates', 'The return time is before the pickup time.');
    else if (Math.ceil((z - a) / 1440) > r.maxDays) set('dates', `One booking covers up to ${r.maxDays} days. Shorten the dates.`);
    else if (a < mins(ctx.todayIso, '00:00') + ctx.nowMinutes + r.noticeMinutes) set('dates', `Pickup needs at least ${r.noticeMinutes / 60} hours’ notice. Choose a later time.`);
  }
  if (v.pickupAt === 'delivery' && v.pickupAddress.label.trim().length < 5) set('pickupAddress', 'Add the delivery address so we can price the trip.');
  if (v.pickupAt === 'airport' && !v.pickupAirport) set('pickupAirport', 'Choose an airport.');
  if (v.returnAt === 'delivery' && v.pickupAt !== 'delivery' && v.returnAddress.label.trim().length < 5) set('returnAddress', 'Add the address where we pick the car up.');
  if (v.returnAt === 'airport' && !v.returnAirport) set('returnAirport', 'Choose an airport.');
  // step 2
  if (v.first.length < 1 || v.first.length > 60) set('first', 'Enter your first name as it appears on your licence.');
  if (v.last.length < 1 || v.last.length > 60) set('last', 'Enter your last name as it appears on your licence.');
  // signed in by phone without an email yet (0091): the email may wait until the pay page asks for it
  if (!(ctx.emailOptional && !v.email) && !isEmail(v.email)) set('email', v.email ? 'Enter an email address like name@example.com.' : 'Enter your email so we can send the price.');
  if (!phone.safeParse(v.phone).success) set('phone', v.phone ? 'Enter a phone number with area code.' : 'Enter a mobile number we can reach you on.');
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(v.from) ? v.from : ctx.todayIso;
  const age = ageOn(v.dobY, v.dobM, v.dobD, ref);
  if (age === null) set('dob', 'Enter your full date of birth.');
  else if (age < r.minAge) set('dob', `Drivers must be ${r.minAge} or older at pickup.`);
  else if (age > 110) set('dob', 'Check the year.');
  if (v.drivers.length > r.maxAdditional) set('drivers', `A booking may name up to ${r.maxAdditional} additional drivers.`);
  v.drivers.forEach((d, i) => {
    if (!d.first || !d.last) set(`drivers.${i}.name`, 'Enter this driver’s first and last name.');
    if (!isEmail(d.email)) set(`drivers.${i}.email`, 'Enter this driver’s email. We send them the agreement to sign.');
    const a = ageOn(d.dobY, d.dobM, d.dobD, ref);
    if (a === null) set(`drivers.${i}.dob`, 'Enter this driver’s full date of birth.');
    else if (a < r.minAge) set(`drivers.${i}.dob`, `Drivers must be ${r.minAge} or older at pickup.`);
    // REQ-1310: the main driver is never charged again as an additional driver, and nobody is named twice
    const same = (o: { first: string; last: string; dobY: string; dobM: string; dobD: string }) => a !== null && dobIso(d.dobY, d.dobM, d.dobD) === dobIso(o.dobY, o.dobM, o.dobD) && sameName(fullName(d), fullName(o));
    if (same(v)) set(`drivers.${i}.name`, DRIVER_IS_YOU);
    else if (v.drivers.slice(0, i).some(same)) set(`drivers.${i}.name`, 'This driver is already on your list. Remove this copy.');
    else if (v.email && d.email.toLowerCase() === v.email.toLowerCase()) set(`drivers.${i}.email`, 'This is the main driver’s email. Enter this driver’s own email: they sign the agreement with it.');
  });
  if (v.referrer.length > 100) set('referrer', 'Keep it under 100 characters.');
  // step 3
  const classes = [...r.licenceClasses, ...(r.otherLicence ? ['other'] : [])];
  if (!classes.includes(v.licClass)) set('licClass', 'Choose your licence class.');
  if (v.licClass === 'other' && v.licIssuer.length < 2) set('licIssuer', 'Tell us which province, state or country issued it.');
  // 0093: a car with insurance included needs no choice (the database sets option 4)
  if (!ctx.insuranceIncluded && !['1', '2', '3', '5'].includes(v.coverage)) set('coverage', 'Choose how the car will be covered. You can change it before pickup.');
  if (!ctx.insuranceIncluded && v.coverage === '3' && !planAges(v, ref)) set('coverage', PLAN_AGE);
  // REQ-1171: an insurance replacement needs the insurer's name; the rest is optional (we call the insurer)
  if (v.coverage === '5' && v.insInsurer.length < 2) set('insInsurer', 'Tell us which insurance company handles your claim.');
  if (v.coverage === '5' && v.insAdjEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.insAdjEmail)) set('insAdjEmail', 'Check the adjuster\'s email, or leave it empty.');
  // 2541: the coverage order (the database checks the card against the list again when the request is sent)
  if (!ctx.insuranceIncluded && v.coverage === '2' && !v.coverageCard) set('coverageCard', 'Pick your credit card from the list to check its rental car coverage.');
  if (!ctx.insuranceIncluded && v.coverage === '2' && !v.coverageCardAck) set('coverageCardAck', 'Tick that you will pay for the rental with this card.');
  if (!ctx.insuranceIncluded && v.coverage === '1' && !v.opcfAck) set('opcfAck', 'Tick that you will upload your auto policy with the OPCF 27 endorsement.');
  if (v.notes.length > r.noteMax) set('notes', `Keep the note under ${r.noteMax} characters.`);
  // step 4: add-ons are checked by the database (notice, stock, the car)
  // step 5
  if (!v.agree) set('agree', 'Tick this box to send your request.');
  return e;
}


/** An older draft's winter tires and baby seats, as add-ons. */
export function migrateExtras(v: RequestData): RequestData {
  if (!v.winter && !v.babySeats) return v;
  const a = v.addons.filter((c) => c.code !== 'winter_tire' && c.code !== 'baby_seat');
  if (v.babySeats) a.push({ code: 'baby_seat', quantity: v.babySeats, hours: null });
  if (v.winter) a.push({ code: 'winter_tire', quantity: 1, hours: null });
  return { ...v, addons: a, winter: false, babySeats: 0 };
}

/** The zod schema the browser and the server both run: structure from requestShape, rules above. */
export function requestSchema(r: RequestRules, ctx: { todayIso: string; nowMinutes: number; knownCar: (slug: string) => boolean; emailOptional?: boolean; insuranceIncluded?: (slug: string) => boolean }) {
  return requestShape.superRefine((v, c) => {
    for (const [k, message] of Object.entries(checkRequest(v, r, { todayIso: ctx.todayIso, nowMinutes: ctx.nowMinutes, knownCar: ctx.knownCar(v.car), emailOptional: ctx.emailOptional, insuranceIncluded: ctx.insuranceIncluded?.(v.car) ?? false }))) c.addIssue({ code: 'custom', path: k.split('.'), message });
  });
}

export { nonRefAllowed } from './nonref';

/** The answers to "How did you hear about us?" (app.heard_about_options of 0410), in the order the form lists them. */
export const HEARD_ABOUT: Array<[RequestData['heardAbout'], string]> = [['fb_marketplace', 'Facebook Marketplace'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'],
  ['google', 'Google'], ['kijiji', 'Kijiji'], ['word_of_mouth', 'A friend or family'], ['repeat', 'I rented before'], ['other', 'Somewhere else']];
