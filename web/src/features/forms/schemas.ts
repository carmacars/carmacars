import { z } from '@/lib/zod';
import { normalEmail, plainEmail } from './email';

// One schema per form, used in the browser (field errors as you go) and again in the server action
// (docs/blueprint/08-forms.md section 2). Messages say how to fix the problem.
export const email = z.string().trim().min(1, 'Enter your email so we can reply.').max(200).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter an email address like name@example.com.');
export const phone = z.string().trim().refine((v) => v.replace(/\D/g, '').length >= 10, 'Enter a phone number with area code.').refine((v) => v.length <= 30, 'That number is too long.');
const optPhone = z.string().trim().max(30).refine((v) => !v || v.replace(/\D/g, '').length >= 10, 'Enter a phone number with area code.');
// a new password: the sign-in service hashes at most 72 bytes (bcrypt), so a longer one would be cut or refused there
// (r48 security audit, checklist item 2); signing in with an existing password keeps its own limit
export const password = z.string().min(8, 'Use at least 8 characters.').max(72, 'Use at most 72 characters.')
  .refine((v) => new TextEncoder().encode(v).length <= 72, 'Use at most 72 characters (accented letters and emoji count as more than one).');

// an email or a mobile number (0091): we reply by text to someone who gives only a phone
const optEmail = z.string().trim().max(200).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), 'Enter an email address like name@example.com.');
export const contactSchema = z.object({
  topic: z.enum(['car', 'booking', 'dates', 'owner', 'billing', 'other']),
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  email: optEmail.optional().default(''),
  phone: optPhone.optional().default(''),
  ref: z.string().trim().max(40).optional().default(''),
  message: z.string().trim().min(10, 'Write a short message so we know how to help.').max(2000, 'Keep it under 2,000 characters.')
}).superRefine((v, c) => { if (!v.email && !v.phone) c.addIssue({ code: 'custom', path: ['email'], message: 'Enter your email or a mobile number so we can reply.' }); });

export const ownerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  phone,
  email,
  carAddress: z.string().trim().min(5, 'Start typing the address where the car is kept.').max(300),
  year: z.coerce.number({ message: 'Enter the model year, for example 2021.' }).int().min(1990, 'Enter the model year, for example 2021.').max(new Date().getFullYear() + 1, 'Enter the model year, for example 2021.'),
  make: z.string().trim().min(2, 'Enter the make, for example Mercedes-Benz.').max(60),
  model: z.string().trim().min(1, 'Enter the model, for example C300.').max(60),
  own: z.enum(['Owned outright', 'Financed', 'Leased'], { message: 'Choose one.' }),
  who: z.enum(['Me, personally', 'My corporation'], { message: 'Choose one.' }),
  mode: z.enum(['managed', 'self', 'turo'])
});

// The email of an account (r48 security audit): one form everywhere, at sign-in, sign-up and reset (NFKC, then lower
// case), so two ways of writing an address are one account. A new account takes plain ASCII only, so no address can be
// made to look like another (a Cyrillic "a", a full-width letter).
export { normalEmail } from './email';
export const accountEmail = email.transform(normalEmail);
const newAccountEmail = accountEmail.refine(plainEmail, 'Use the email address with plain letters, numbers and symbols only.');
export const signInSchema = z.object({ email: accountEmail, password: z.string().min(1, 'Enter your password.') });
export const signUpSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(120),
  email: newAccountEmail, password,
  agree: z.literal(true, { message: 'Tick this box to create an account.' })
});
export const resetSchema = z.object({ email: accountEmail });
export const newPasswordSchema = z.object({ password, token: z.string().max(200).optional() });

export type FieldErrors = Record<string, string>;
export function fieldErrors(e: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const i of e.issues) { const k = i.path.join('.'); if (!(k in out)) out[k] = i.message; }
  return out;
}
export type ActionResult<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string; fieldErrors?: FieldErrors };

/** The vehicle pages' lead forms (0097): "Find me this car" (buyer), financing and leasing questions (finance), a
 *  detailing or body shop request. An email or a phone; the budget, the timeline or a note as the form asks. */
export const vehicleLeadSchema = z.object({
  kind: z.enum(['buyer', 'finance', 'detailing', 'bodyshop', 'auto_service']),
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  email: z.string().trim().max(200).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), 'Enter an email address like name@example.com.').optional().default(''),
  phone: optPhone.optional().default(''),
  budget: z.string().trim().max(60).optional().default(''),
  timeline: z.enum(['now', 'month', 'three', 'later', 'week']).default('month'),
  note: z.string().trim().max(1000).optional().default(''),
  vehicle: z.string().trim().min(2).max(160),
  service: z.string().trim().max(80).optional().default(''),
  place: z.string().trim().max(80).optional().default(''),
  marketing: z.string().optional()
}).refine((v) => !!(v.email || v.phone), { message: 'Give an email or a phone number so we can reply.', path: ['email'] });
// r50 hotfix 2: a rental company asking about the white-label software (/rental-software): a lead for the team.
export const softwareLeadSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  email,
  phone: optPhone.optional().default(''),
  company: z.string().trim().min(2, 'Enter your company name.').max(120),
  fleet: z.enum(['', '1-10', '11-50', '51-200', '200+']).optional().default(''),
  website: z.string().trim().max(200).optional().default(''),
  message: z.string().trim().max(2000, 'Keep it under 2,000 characters.').optional().default('')
});

// A request from a place page, /detailing or /body-shop (migration 0095): a car to buy, financing or leasing, a car in a
// place we do not serve yet, detailing or body work. The details depend on the kind; a way to reply is required.
export const placeLeadSchema = z.object({
  kind: z.enum(['buyer', 'finance', 'place_request', 'detailing', 'bodyshop', 'auto_service']),
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  email,
  phone: optPhone.optional().default(''),
  vehicle: z.string().trim().max(120).optional().default(''),
  service: z.string().trim().max(120).optional().default(''),
  damage: z.string().trim().max(500).optional().default(''),
  place: z.string().trim().max(120).optional().default(''),
  date: z.string().trim().max(40).optional().default(''),
  where: z.enum(['', 'mobile', 'drop_off']).optional().default(''),
  insurance_claim: z.enum(['', 'yes', 'no']).optional().default(''),
  term: z.string().trim().max(80).optional().default(''),
  message: z.string().trim().max(2000, 'Keep it under 2,000 characters.').optional().default('')
});

// A body shop, tow truck company (or other business) joining the referral program (migration 0164): /partners/body-shops and
// /partners/tow-trucks. A pending partner for an Admin to approve, never an active one.
export const partnerSignupSchema = z.object({
  kind: z.enum(['body_shop', 'tow_truck', 'dealership', 'insurance_broker']),
  business_name: z.string().trim().min(2, 'Enter the business name.').max(120),
  contact_name: z.string().trim().min(2, 'Enter the name of the person we talk to.').max(120),
  phone,
  email,
  address_line1: z.string().trim().max(200).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  postal_code: z.string().trim().max(12).optional().default(''),
  note: z.string().trim().max(1000, 'Keep it under 1,000 characters.').optional().default('')
});

// The GPS tracker waitlist and pre-order (release 48, migration 3231): an email and the number of cars are enough.
export const trackerWaitlistSchema = z.object({
  email,
  cars: z.string().trim().regex(/^\d{1,3}$/, 'Enter how many cars, as a number.').refine((v) => Number(v) >= 1 && Number(v) <= 500, 'Enter a number from 1 to 500.'),
  want: z.enum(['waitlist', 'preorder']).optional().default('waitlist'),
  owner: z.enum(['yes', 'no']).optional().default('no'),
  name: z.string().trim().max(100).optional().default(''),
  phone: optPhone.optional().default(''),
  vehicle: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().max(120).optional().default('')
});

// REQ-825 (6190): a rental company applying to be a partner (/partners/rental-companies/apply).
// REQ-989 (6433): registering a partner with its one-use invite link
export const partnerInviteSchema = z.object({
  business_name: z.string().trim().max(200).optional().default(''),
  contact_name: z.string().trim().min(2, 'Enter your name.').max(100),
  email,
  phone
});

export const rentalPartnerSignupSchema = z.object({
  company: z.string().trim().min(2, 'Enter your company name.').max(200),
  contact_name: z.string().trim().min(2, 'Enter the name of a person we can write to.').max(100),
  email,
  phone: optPhone.optional().default(''),
  website: z.string().trim().max(200).optional().default('').refine((v) => !v || /^https?:\/\/\S{3,190}$/i.test(v), 'Enter the full address, starting with https://'),
  country: z.enum(['CA', 'US'], { message: 'Choose Canada or the United States.' }),
  region: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Choose the province or state.'),
  city: z.string().trim().min(2, 'Enter the city your cars are based in.').max(120),
  fleet_size: z.coerce.number({ message: 'Enter how many cars you have.' }).int('Enter a whole number.').min(1, 'Enter how many cars you have.').max(100000),
  systems: z.enum(['none', 'sheet', 'feed', 'crm', 'software', 'other']).optional().default('none'),
  wants: z.enum(['both', 'listing', 'leads']).optional().default('both'),
  message: z.string().trim().max(2000, 'Keep it under 2,000 characters.').optional().default(''),
  source_path: z.string().trim().max(200).optional().default('')
});
