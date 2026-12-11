import 'server-only';
import type { BField, BForm, BFormDone } from '@/features/mobile-api/routes-pages';
import { OCCASIONS, type ChauffeurServices } from '@/features/chauffeur/schema';
import { ESTIMATE_NOTE } from '@/features/chauffeur/price';
import { CA_REGIONS, SYSTEMS, US_REGIONS } from '@/features/partner-pages/regions';
import { COUNTRIES, FIX_MESSAGE, OUTCOME_WORDS, type RolePublic } from '@/features/careers/model';
import type { TrackerFacts } from '@/features/trackers/pages';
import { sentWords } from '@/features/trackers/quote';
import { money } from '@/lib/format';
import { LEAD_BUTTON, LEAD_LABELS as L, LEAD_SENT, leadMoney, leadTimeline, type LeadKind } from '@/features/vehicles/lead-words';

// REQ-844 slice 1, pages B: the forms of the public pages as the app draws them (src/ui/pagesb/form.tsx), with the fields,
// words and order of the web form each mirrors (named on each function), and the words each shows once sent. The handler
// (handlers-pages.ts, pagesb.form) posts them to the same server action as the web form.

const f = (name: string, label: string, kind: BField['kind'] = 'text', o: Partial<BField> = {}): BField => ({ name, label, kind, ...o });

/** features/places/PlaceLeadForm.tsx */
export type PlaceKind = 'buyer' | 'finance' | 'place_request' | 'detailing' | 'bodyshop' | 'auto_service';
const PLACE_TITLE: Record<PlaceKind, string> = { buyer: 'Find me this car', finance: 'Ask about financing or lease options', place_request: 'Request a car', detailing: 'Request detailing', bodyshop: 'Request body work', auto_service: 'Request the work' };
export function placeForm(kind: PlaceKind, o: { place?: string; term?: string; services?: string[]; heading?: string } = {}): BForm {
  const services = o.services ?? [];
  const car = kind === 'buyer' || kind === 'detailing' || kind === 'bodyshop' || kind === 'finance' || kind === 'auto_service';
  return { id: 'place', title: o.heading ?? PLACE_TITLE[kind], submit: 'Send the request',
    ...(kind === 'auto_service' ? { note: 'CarmaCars arranges this work with a trusted shop or connects you with one, and can deliver a rental car while yours is in.' } : {}),
    hidden: { kind, ...(o.term ? { term: o.term } : {}), ...(kind === 'auto_service' && services[0] ? { service: services[0] } : {}) },
    fields: [f('name', 'Your name', 'text', { auto: 'name' }), f('email', 'Email', 'email', { auto: 'email' }), f('phone', 'Phone', 'tel', { optional: true, auto: 'tel' }),
      ...(car ? [f('vehicle', kind === 'buyer' ? 'The car you are looking for' : 'Your car (year, make and model)', 'text', { optional: true })] : []),
      ...((kind === 'detailing' || kind === 'bodyshop') && services.length ? [f('service', 'Service', 'select', { options: services.map((x): [string, string] => [x, x]), value: services[0] })] : []),
      ...(kind === 'bodyshop' ? [f('damage', 'The damage, in a few words', 'text', { optional: true }), f('insurance_claim', 'Is it an insurance claim?', 'radio', { optional: true, options: [['yes', 'Yes'], ['no', 'No']] })] : []),
      ...(kind === 'detailing' ? [f('where', 'Where', 'radio', { options: [['mobile', 'At my place (mobile)'], ['drop_off', 'I drop the car off']], value: 'mobile' })] : []),
      f('place', 'Where you are (city or neighbourhood)', 'text', { optional: true, value: o.place ?? '' }),
      ...(kind === 'detailing' || kind === 'bodyshop' || kind === 'place_request' || kind === 'auto_service' ? [f('date', 'The date you have in mind', 'date', { optional: true })] : []),
      f('message', 'Anything else', 'para', { optional: true })] };
}
export const placeDone = (reply: string): BFormDone => ({ title: 'Request sent.', body: [`A person reads every request and replies by email or phone${reply ? `, ${reply.replace(/^We reply /, '')}` : ''}.`],
  links: [{ label: 'See the cars for rent', to: '/cars' }] });

/** features/vehicles/LeadForm.tsx: the vehicle pages' lead form, under the section's heading and line (title, note) */
export function vehicleForm(kind: LeadKind, o: { title: string; note: string; vehicle: string; service?: string; place?: string; disclaimer?: string }): BForm {
  const buy = leadMoney(kind);
  return { id: 'vehicle', title: o.title, note: o.note, submit: LEAD_BUTTON[kind], ...(o.disclaimer ? { fine: o.disclaimer } : {}),
    hidden: { kind, vehicle: o.vehicle, ...(o.service ? { service: o.service } : {}), ...(o.place ? { place: o.place } : {}) },
    fields: [f('name', L.name, 'text', { auto: 'name' }), f('email', L.email, 'email', { auto: 'email' }), f('phone', L.phone, 'tel', { optional: true, auto: 'tel' }),
      buy ? f('budget', L.budget, 'number', { optional: true }) : f('note', L.note, 'text', { optional: true }),
      f('timeline', buy ? L.whenBuy : L.when, 'select', { options: leadTimeline(buy), value: buy ? 'month' : 'week' })] };
}
export const vehicleDone: BFormDone = { title: LEAD_SENT.title, body: [LEAD_SENT.body], links: [] };

/** features/chauffeur/ChauffeurForm.tsx */
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h! < 12 ? 'am' : 'pm'}`; };
export function chauffeurForm(c: ChauffeurServices, initial: string | null): BForm {
  const first = c.vehicles.find((v) => v.slug === initial)?.id ?? c.vehicles[0]?.id ?? '';
  return { id: 'chauffeur', title: 'Request a chauffeur', submit: 'Send request', hidden: { request_key: crypto.randomUUID() },
    chauffeur: { rates: Object.fromEntries(c.vehicles.map((v) => [v.id, [v.rate_2h_cents, v.rate_3plus_cents, v.name]])), hstBps: c.hst_bps, note: ESTIMATE_NOTE },
    fields: [f('vehicle_id', 'Vehicle', 'select', { options: c.vehicles.map((v): [string, string] => [v.id, `${v.name}, up to ${v.passengers} passengers`]), value: first }),
      f('date', 'Date', 'date'), f('start_time', 'Start time', 'select', { options: TIMES.map((t): [string, string] => [t, clock(t)]), value: '18:00' }),
      f('hours', 'Hours', 'select', { options: Array.from({ length: 23 }, (_, i): [string, string] => [String(i + 2), `${i + 2} hours`]), value: '3' }),
      f('pickup_address', 'Pickup address', 'text', { auto: 'street-address' }), f('dropoff_address', 'Drop-off address', 'text', { optional: true }),
      f('passengers', 'Passengers', 'number', { value: '2' }), f('occasion', 'Occasion', 'select', { optional: true, options: [['', 'Choose one'], ...OCCASIONS.map((o): [string, string] => [o, o])], value: '' }),
      f('notes', 'Notes: stops, flight number, anything we should know', 'para', { optional: true }),
      f('name', 'Your name', 'text', { auto: 'name' }), f('email', 'Email', 'email', { auto: 'email' }), f('phone', 'Mobile', 'tel', { auto: 'tel' })] };
}
export const chauffeurDone = (ref: string): BFormDone => ({ title: `Request ${ref} sent.`,
  body: ['We check the vehicle and the driver for your time and send your quote by email, usually within the hour during opening hours. Nothing is charged until you confirm.'],
  links: [{ label: 'Back to the chauffeur service', to: '/chauffeur' }] });

/** features/partner-pages/ApplyForm.tsx */
export function partnerForm(from: string): BForm {
  return { id: 'partner', title: 'Apply to be a partner', submit: 'Send my application', hidden: { source_path: from },
    fine: 'No listing fee. CarmaCars keeps a commission of each rental it books. No number of leads or rentals is promised.',
    fields: [f('company', 'Company name', 'text', { auto: 'organization' }), f('contact_name', 'Your name', 'text', { auto: 'name' }), f('email', 'Email', 'email', { auto: 'email' }),
      f('phone', 'Phone', 'tel', { optional: true, auto: 'tel' }), f('website', 'Website', 'url', { optional: true, hint: 'Start with https://' }),
      f('country', 'Country', 'select', { options: [['CA', 'Canada'], ['US', 'United States']], value: 'CA' }),
      f('region', 'Province', 'select', { options: [['', 'Choose'], ...CA_REGIONS], value: '', when: ['country', ['CA']] }),
      f('region', 'State', 'select', { options: [['', 'Choose'], ...US_REGIONS], value: '', when: ['country', ['US']] }),
      f('city', 'City your cars are based in'), f('fleet_size', 'How many cars', 'number'),
      f('systems', 'How do you manage your fleet?', 'select', { options: SYSTEMS, value: 'none' }),
      f('wants', 'What are you looking for?', 'select', { options: [['both', 'Listing and rental requests'], ['listing', 'Listing my cars'], ['leads', 'Rental requests']], value: 'both' }),
      f('message', 'Anything else', 'para', { optional: true })] };
}
export const partnerDone: BFormDone = { title: 'Application sent.', body: ['A person reads every application and replies by email. Sending it commits you to nothing.'],
  links: [{ label: 'Back to the partner program', to: '/partners/rental-companies' }] };

/** features/referral/PartnerSignupForm.tsx (the address lookup of the web form is not in the app: the lines are typed) */
export function referralForm(kind: string, noun: string): BForm {
  return { id: 'referral', title: 'Join the program', submit: 'Send my sign-up', hidden: { kind },
    fine: 'Signing up is free. Nothing is earned until we approve your business, and a rental earns only once it is finished and paid in full.',
    fields: [f('business_name', `Your ${noun}'s name`, 'text', { auto: 'organization' }), f('contact_name', 'Who we talk to', 'text', { auto: 'name' }), f('phone', 'Phone', 'tel', { auto: 'tel' }),
      f('email', 'Email', 'email', { auto: 'email' }), f('address_line1', 'Street address', 'text', { optional: true, auto: 'street-address' }), f('city', 'City', 'text', { optional: true }),
      f('postal_code', 'Postal code', 'text', { optional: true, auto: 'postal-code' }), f('note', 'Anything we should know', 'para', { optional: true })] };
}
export const referralDone: BFormDone = { title: 'Thank you. We have your details.',
  body: ['A person at CarmaCars reads every sign-up and writes to you by email. Once we approve your business, you get your link, your code, a flyer with a QR code for your counter and a private page for your referrals.'], links: [] };

/** features/software/SoftwareLeadForm.tsx */
export const softwareForm: BForm = { id: 'software', title: 'Ask for pricing and a walkthrough', submit: 'Send the request', fine: 'Nothing is charged to ask. We reply with pricing for your fleet.',
  fields: [f('name', 'Your name', 'text', { auto: 'name' }), f('email', 'Work email', 'email', { auto: 'email' }), f('company', 'Company', 'text', { auto: 'organization' }), f('phone', 'Phone', 'tel', { optional: true }),
    f('fleet', 'Fleet size', 'select', { optional: true, options: [['', 'Choose'], ['1-10', '1 to 10 cars'], ['11-50', '11 to 50 cars'], ['51-200', '51 to 200 cars'], ['200+', 'More than 200 cars']], value: '' }),
    f('website', 'Your website', 'url', { optional: true }), f('message', 'What you want the software to do', 'para', { optional: true })] };
export const softwareDone: BFormDone = { title: 'Thank you. We have your request.', body: ['A person replies by email within one business day with pricing for your fleet and a time for a walkthrough.'], links: [] };

/** features/trackers/WaitlistForm.tsx */
export function trackerForm(x: TrackerFacts, note: string, city = ''): BForm {
  return { id: 'tracker', title: x.available ? 'Order a tracker' : 'Pre-order or join the waitlist', note, hidden: { ...(x.available ? { want: 'preorder' } : {}), ...(city ? { city } : {}) },
    submit: x.available ? 'Send my order request' : 'Pre-order', ...(x.available ? {} : { submitBy: { field: 'want', labels: { preorder: 'Pre-order', waitlist: 'Join the waitlist' } } }),
    tracker: { prices: x.prices, tiers: x.tiers, brand: x.brand, installCents: x.installCents, available: x.available },
    fields: [...(x.available ? [] : [f('want', 'What would you like?', 'radio', { options: [['preorder', 'Pre-order for my cars'], ['waitlist', 'Tell me when it ships']], value: 'preorder' })]),
      f('email', 'Email', 'email', { auto: 'email' }), f('cars', 'How many cars', 'number', { value: '1' }),
      f('owner', `My car is listed with ${x.brand} (vehicle owner)`, 'check'),
      f('name', 'Your name', 'text', { optional: true, auto: 'name' }), f('phone', 'Phone', 'tel', { optional: true, auto: 'tel' }),
      f('vehicle', 'Your car (year, make, model)', 'text', { optional: true }), ...(city ? [] : [f('city', 'Where the car is (city)', 'text', { optional: true })])] };
}
export function trackerDone(tier: string | undefined, x: Pick<TrackerFacts, 'prices' | 'installCents' | 'available'>): BFormDone {
  const w = sentWords(tier, x, money);
  return { title: w.title, body: [`${w.tier}${w.install}`, w.body], links: [] };
}

/** features/careers/ApplyForm.tsx (the draft kept on the device and the pay note are web only) */
export function careersForm(r: RolePublic, src: string | null): BForm {
  return { id: 'careers', title: 'Your application', submit: 'Send my application', hidden: { role: r.slug, ...(src ? { src } : {}) },
    fine: 'We use your answers only to assess your application; see our Privacy policy.',
    fields: [f('full_name', 'Full name', 'text', { auto: 'name' }), f('email', 'Email', 'email', { auto: 'email' }),
      f('phone', 'Mobile number', 'tel', { auto: 'tel', hint: 'We call or text this number about your application.' }),
      ...(r.remote ? [] : [f('city', 'City or town', 'text', { hint: 'Where you live (this role is in person in the Toronto area)' }), f('region', 'Province or state', 'text', { optional: true }),
        f('country', 'Country', 'select', { options: COUNTRIES, value: 'CA' })]),
      f('profile_name', src === 'onlinejobs' ? 'Name on your OnlineJobs.ph profile, if different' : 'Name on your Indeed profile, if different', 'text', { optional: true }),
      ...r.questions.map((q, n) => f(`q:${q.key}`, `${n + 1}. ${q.label}`, q.type === 'single' ? 'radio' : q.type === 'multi' ? 'checks' : q.type === 'para' ? 'para' : q.type === 'date' ? 'date' : 'text',
        { optional: !q.required, ...(q.hint ? { hint: q.hint } : {}), ...(q.choices ? { options: q.choices.map((c): [string, string] => [c, c]) } : {}) }))] };
}
type Apply = Awaited<ReturnType<typeof import('@/server/actions/careers').submitApplication>>;
export function careersDone(r: Extract<Apply, { ok: true }>, email: string): BFormDone {
  const w = (r.outcome === 'invited' && r.ai_interview ? OUTCOME_WORDS.interview : OUTCOME_WORDS[r.outcome]) ?? OUTCOME_WORDS.received!;
  const links: BFormDone['links'] = [];
  if (r.outcome === 'invited' && r.token) links.push(r.ai_interview ? { label: 'Start my interview', to: `/careers/interview/${r.token}`, primary: true } : { label: 'Book my interview call', to: `/careers/book/${r.token}`, primary: true });
  if (r.outcome === 'referred' && r.other_role) links.push({ label: `Apply for ${r.other_title ?? 'the other role'}`, to: `/careers/${r.other_role}/apply?src=referral${r.token ? `&ref=${r.token}` : ''}`, primary: true });
  links.push({ label: 'See all open roles', to: '/careers' });
  const failed = r.failed ?? [];
  return { title: w.h, body: [w.p, `We also sent this to ${email}. Not there? Check your spam folder.`], links,
    ...(failed.length ? { fix: Object.fromEntries(failed.map((k) => [`q:${k}`, FIX_MESSAGE])),
      message: `${failed.length === 1 ? 'One answer does' : `${failed.length} answers do`} not meet what this role needs. If an answer was a mistake, change it and press Send again.` } : {}) };
}
export function careersAway(slug: string | null, title: string | null, name: string, email: string): BFormDone {
  const q = new URLSearchParams({ src: 'referral', name, email });
  return { title: 'This role is in person in the Toronto area',
    body: [`You live outside the area we work in, so we cannot take this in-person application. ${slug ? `${title ?? 'Remote Sales'} is open from anywhere, and your details carry over.` : 'Please look at our remote roles.'}`],
    links: [...(slug ? [{ label: `Apply for ${title ?? 'Remote Sales'}`, to: `/careers/${slug}/apply?${q.toString()}`, primary: true }] : []), { label: 'See all open roles', to: '/careers' }] };
}
