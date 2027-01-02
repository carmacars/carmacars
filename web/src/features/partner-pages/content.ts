// REQ-825 (the owner, Dec 6): "if anybody with a car rental company in the States or in any of the provinces in Canada is
// looking for a place to advertise their cars or to get leads for free for their car rentals, they sign up with us for our
// website as a partner." The partner page family: one page per search intent of a rental company, and one per intent and
// place (every Canadian province and its cities, every US state and its larger cities). Pure, relative imports only (the
// unit test runs it in Node).
//
// Every fact here is one the partner agreement states (features/partner/agreement.ts: commission only, a monthly statement,
// 14 days' notice to remove a car, 30 days' notice to end the agreement, the partner keeps its own insurance) or one the
// partner machinery does (a feed, a CRM link, a rate sheet: migrations 0093, 0147, 5700). Money, reply times and
// volumes are never written: no number of leads or rentals is promised, and a copy line holds a {{token}} for the brand.
import type { DepthSection, DepthStat, DepthWhen } from '../seo/depth.ts';

export const PARTNER_HUB = '/partners/rental-companies';
export const PARTNER_APPLY = `${PARTNER_HUB}/apply`;
/** A place has a page when it is a country (Canada, the United States), a province or state, or a city this large. */
export const MIN_CITY_POP = { CA: 1000, US: 10000 } as const;

export interface Faq { question: string; answer: string }
export interface Intent {
  slug: string; kicker: string; title: string; h1: string; lead: string;
  /** two sections of copy, each with the icon of the picture card */
  sections: Array<{ h: string; p: string; icon: string }>;
  faq: Faq[];
}

const NOTE = 'Earnings depend on the bookings the cars get. No number of leads or rentals is promised.';
const HOW_PAID = 'CarmaCars lists your cars, takes the booking, deals with the renter and collects the money. It keeps a commission of each rental, set in your partner agreement, and sends you a statement every month with your payout. There is no listing fee.';
const HOW_START = 'Apply with a short form: your company, where your cars are, how big the fleet is and how you manage it. A person reads it and replies by email. If it fits, you sign the partner agreement online and send your cars.';

export const PARTNER_INTENTS: ReadonlyArray<Intent> = [
  { slug: 'advertise-rental-cars', kicker: 'Advertise your rental cars', title: 'Advertise your rental cars in {{place}} | {{brand}}', h1: 'Advertise your rental cars in {{place}}',
    lead: 'A rental company can list its cars on {{brand}} and have them shown to people looking to rent. You keep your cars and your insurance, we take the booking and the payment, and there is no listing fee.',
    sections: [
      { h: 'Where your cars are shown', p: 'Your cars are listed on the {{brand}} website next to our own, with their photos, rates and calendar. Renters book on our pages, sign our rental agreement and pay us, so you do not chase a payment.', icon: 'car' },
      { h: 'What it costs', p: HOW_PAID, icon: 'dollar' }],
    faq: [
      { question: 'Can a rental company advertise its cars on {{brand}}?', answer: 'Yes. Apply as a partner. If the application fits, you sign the partner agreement and send your cars.' },
      { question: 'Is there a fee to list my cars?', answer: 'No. The partner agreement has no listing fee. {{brand}} keeps a commission of each rental it books.' },
      { question: 'Do I keep my own insurance?', answer: 'Yes. The partner keeps each car insured under a policy that allows rental to the public through {{brand}} as agent.' }] },
  { slug: 'free-rental-leads', kicker: 'Free rental leads', title: 'Free car rental leads for rental companies in {{place}} | {{brand}}', h1: 'Free car rental leads for rental companies in {{place}}',
    lead: 'There is no fee to receive requests: {{brand}} earns only when a rental of your car is booked and paid. Requests for your cars reach you through the partner link, and renters we introduce book through us.',
    sections: [
      { h: 'You pay only on a booked rental', p: 'A lead costs you nothing. When a renter books one of your cars through {{brand}}, we keep a commission set in your partner agreement and pay you the rest on a monthly statement.', icon: 'dollar' },
      { h: 'No promise of volume', p: NOTE + ' We tell you where renters can book your cars today before you sign anything.', icon: 'shield' }],
    faq: [
      { question: 'Are the leads really free?', answer: 'Yes. You pay no fee for a request. {{brand}} keeps a commission only of a rental that is booked and paid.' },
      { question: 'How many leads will I get?', answer: 'It depends on your cars, your rates and where they are, so we do not promise a number.' },
      { question: 'Who talks to the renter?', answer: '{{brand}} does. We take the booking, check the renter and collect the payment.' }] },
  { slug: 'list-your-fleet', kicker: 'List your fleet online', title: 'List your rental fleet online in {{place}} | {{brand}}', h1: 'List your rental fleet online in {{place}}',
    lead: 'Put your whole fleet, or only the cars you want rented, on {{brand}}. Send them as a sheet, a feed or a CRM link, and keep your calendar current so renters only see cars that are available.',
    sections: [
      { h: 'Three ways to send your cars', p: 'Share a feed address, connect your CRM, or send a sheet of cars with their rates. Your photos are copied for a car that has none of ours, and your booked dates become blocks on the calendar.', icon: 'fleet' },
      { h: 'You decide which cars', p: 'Either side can take a car out of the program with 14 days notice, but not while it has a confirmed booking. The partner agreement lists the cars it covers.', icon: 'check' }],
    faq: [
      { question: 'Can I list only some of my cars?', answer: 'Yes. The agreement covers the cars in its table, and more can be added in writing, an email is enough.' },
      { question: 'How do my cars reach {{brand}}?', answer: 'By a feed address, a CRM link or a sheet. We set it up with you after you are accepted.' },
      { question: 'What if a car is booked elsewhere?', answer: 'Keep your calendar current through the feed or CRM link, or tell us at once. A car that cannot be rented must be reported.' }] },
  { slug: 'rental-marketplace', kicker: 'Rental marketplace', title: 'A car rental marketplace for rental companies in {{place}} | {{brand}}', h1: 'A car rental marketplace for rental companies in {{place}}',
    lead: '{{brand}} is a car rental company with a website where renters search, compare and book. Partner companies add their cars to it, so renters find more cars in one place and you reach renters you did not have to find yourself.',
    sections: [
      { h: 'How it works for a partner', p: 'You send your cars. Renters search on {{brand}}, choose a car and book. We handle the booking, the agreement, the payment and the deposit, and you are paid on a monthly statement.', icon: 'route' },
      { h: 'What a renter sees', p: 'Each car has its photos, its rate, its calendar and the rental terms, in the same layout as our own cars.', icon: 'car' }],
    faq: [
      { question: 'Is {{brand}} a marketplace or a rental company?', answer: '{{brand}} is a rental company. Partners supply cars that {{brand}} rents out as their agent, under the partner agreement.' },
      { question: 'Who sets the renter price?', answer: '{{brand}} sets the renter price unless you agree otherwise in writing.' },
      { question: 'Can renters contact me directly?', answer: 'Renters deal with {{brand}}. A partner does not rent directly to a renter {{brand}} introduced, during the agreement and for 12 months after.' }] },
  { slug: 'get-more-rental-bookings', kicker: 'More rental bookings', title: 'Get more car rental bookings in {{place}} | {{brand}}', h1: 'Get more car rental bookings in {{place}}',
    lead: 'Cars that sit unbooked earn nothing. List them with {{brand}} as well as wherever you rent them now, and let one more place find you renters.',
    sections: [
      { h: 'One more place to be found', p: 'You keep renting your cars the way you do today. Listing with {{brand}} adds a second way for a renter to find them, with no fee until a rental is booked.', icon: 'sparkle' },
      { h: 'Honest about results', p: NOTE, icon: 'shield' }],
    faq: [
      { question: 'Can I keep renting my cars myself?', answer: 'Yes. Keep your calendar current so a car is never double booked, and tell us at once if a car cannot be rented.' },
      { question: 'What does it cost me?', answer: 'No listing fee. {{brand}} keeps a commission of each rental it books.' },
      { question: 'How fast can my cars go live?', answer: 'After you are accepted and sign the agreement, we add your cars. We tell you the steps and the time when we reply.' }] },
  { slug: 'rental-company-partner-program', kicker: 'Partner program', title: 'Car rental partner program for companies in {{place}} | {{brand}}', h1: 'The {{brand}} partner program for rental companies in {{place}}',
    lead: 'A partner is a rental company whose cars {{brand}} rents out on commission. One short agreement, a monthly statement and payout, and a portal where you see your cars, bookings and statements.',
    sections: [
      { h: 'What the agreement says', p: '{{brand}} lists the cars, takes the bookings, contracts with renters and collects payments and deposits. It keeps a commission, sends a statement each month and pays the partner on or about the middle of the next month. Either party can end the agreement with 30 days written notice.', icon: 'receipt' },
      { h: 'Your side', p: 'You keep each car safe, legal, clean, maintained and insured, and you tell us if a car cannot be rented. Insurance and plates are yours to keep valid.', icon: 'shield' }],
    faq: [
      { question: 'How long is the partner agreement?', answer: 'It is short and in plain language. You can read the terms before you apply and sign it online if you are accepted.' },
      { question: 'Can I leave?', answer: 'Yes. Either party can end it with 30 days written notice. Bookings already confirmed are completed and paid on the final statement.' },
      { question: 'Who pays for damage?', answer: '{{brand}} pursues the renter under its rental terms and passes on what it recovers. Claims are handled under your policy.' }] },
  { slug: 'independent-car-rental-company', kicker: 'Independent rental companies', title: 'For independent car rental companies in {{place}} | {{brand}}', h1: 'For independent car rental companies in {{place}}',
    lead: 'A small rental company often has the cars and the care but not the traffic. {{brand}} gives your fleet a place on a busy rental website, and takes on the booking and payment work.',
    sections: [
      { h: 'Bookings without the admin', p: 'Renters sign the agreement and pay on our site. We check the licence and handle the deposit, so your team spends its time on the cars.', icon: 'users' },
      { h: 'You stay independent', p: 'Your cars stay yours, in your name, on your insurance. Listing with {{brand}} is not an exclusive deal.', icon: 'key' }],
    faq: [
      { question: 'Do I give up exclusivity?', answer: 'The partner agreement covers the cars in its table. It does not stop you renting them elsewhere, so keep the calendar current.' },
      { question: 'Is a small fleet fine?', answer: 'Yes. Say how many cars you have on the form. A person reads every application.' },
      { question: 'Who checks the renter?', answer: '{{brand}} does, before it confirms a booking.' }] },
  { slug: 'luxury-exotic-rental-partner', kicker: 'Luxury and exotic fleets', title: 'List luxury and exotic rental cars in {{place}} | {{brand}}', h1: 'List luxury and exotic rental cars in {{place}}',
    lead: 'If your fleet is luxury, sport or exotic, the renters who search for those cars look for a listing with good photos and clear terms. {{brand}} lists them with both.',
    sections: [
      { h: 'Photos and terms', p: 'Each car gets a listing page with its photos, its rate, its deposit and its rules. Your rates are yours: send a rate sheet and we price from it.', icon: 'camera' },
      { h: 'Deposits and protection', p: '{{brand}} takes the renter deposit and handles damage under its rental terms, and you keep each car insured for rental through us as agent.', icon: 'shield' }],
    faq: [
      { question: 'Can I set my own rates?', answer: 'Yes. Send a rate sheet. {{brand}} sets the renter price from it unless you agree otherwise in writing.' },
      { question: 'Who holds the deposit?', answer: '{{brand}} collects and handles renter deposits.' },
      { question: 'Does the car need special insurance?', answer: 'It needs a policy that permits rental to the public through {{brand}} as agent. You send proof when asked and at renewal.' }] },
  { slug: 'ev-rental-partner', kicker: 'Electric vehicle fleets', title: 'List electric rental cars in {{place}} | {{brand}}', h1: 'List electric rental cars in {{place}}',
    lead: 'Renters searching for an electric or hybrid car want the range, the charging and the price in plain view. {{brand}} lists them with those details, and a partner can list electric cars next to petrol ones.',
    sections: [
      { h: 'Range and charging on the page', p: 'A car page shows what a renter needs to decide: the model, its figures and your rate. You tell us how the car is charged and returned.', icon: 'plug' },
      { h: 'Same terms as any car', p: HOW_PAID, icon: 'dollar' }],
    faq: [
      { question: 'Can I list only electric cars?', answer: 'Yes. The agreement covers the cars in its table, whichever they are.' },
      { question: 'Who handles charging rules?', answer: 'You and {{brand}} agree the return rules for each car, and renters see them before booking.' },
      { question: 'Is there an extra fee for electric cars?', answer: 'No. There is no listing fee for any car.' }] },
  { slug: 'monthly-rental-partner', kicker: 'Weekly and monthly rentals', title: 'List weekly and monthly rental cars in {{place}} | {{brand}}', h1: 'List weekly and monthly rental cars in {{place}}',
    lead: 'Longer rentals mean fewer handovers and steadier income. {{brand}} lists cars for a day, a week or a month, with your rates for each, so renters who need a car for longer can find yours.',
    sections: [
      { h: 'Rates for longer rentals', p: 'A rate sheet can hold a daily rate and lower rates for three days or more and for seven days or more. We price from the sheet.', icon: 'calendar' },
      { h: 'A statement every month', p: 'Your share of each rental is on the monthly statement, and the payout follows on or about the middle of the next month.', icon: 'receipt' }],
    faq: [
      { question: 'Can I list a car only for long rentals?', answer: 'Yes. Say so on the form and in your rate sheet.' },
      { question: 'How is a long rental paid out?', answer: 'Each completed rental is on a monthly statement, and the payout follows on the schedule in your agreement.' },
      { question: 'Who handles an extension?', answer: '{{brand}} does, under its rental terms, and tells you.' }] },
  { slug: 'suv-van-truck-rental-partner', kicker: 'SUVs, vans and trucks', title: 'List SUV, van and truck rentals in {{place}} | {{brand}}', h1: 'List SUV, van and truck rentals in {{place}}',
    lead: 'People who rent for a move, a trip or work look for room first. {{brand}} lists SUVs, minivans, cargo vans and pickups from partners, with seats and space shown on the page.',
    sections: [
      { h: 'Show the space', p: 'Each listing shows seats, the class of the vehicle and your rate, so a renter who needs room finds a fit.', icon: 'seat' },
      { h: 'Same simple terms', p: HOW_PAID, icon: 'dollar' }],
    faq: [
      { question: 'Can I list commercial vehicles?', answer: 'Tell us what you rent on the form. Each vehicle needs a policy that permits rental to the public through {{brand}} as agent.' },
      { question: 'Who checks the renter?', answer: '{{brand}} does, before it confirms a booking.' },
      { question: 'Is there a listing fee?', answer: 'No. {{brand}} keeps a commission of each rental it books.' }] },
  { slug: 'connect-crm-or-feed', kicker: 'Connect your system', title: 'Connect your rental CRM or inventory feed in {{place}} | {{brand}}', h1: 'Connect your rental CRM or inventory feed in {{place}}',
    lead: 'If your cars and bookings already live in a CRM or a feed, there is no need to type them again. A partner can link a GoHighLevel account or share a feed address, and requests for your cars can go back into your pipeline.',
    sections: [
      { h: 'What flows each way', p: 'Your cars, rates, availability and photos come to {{brand}}. A booking link on your own site tells us the renter came from you. Requests for your cars can become contacts and opportunities in your CRM once an Admin turns that on.', icon: 'route' },
      { h: 'No system yet', p: 'A sheet of cars with their rates is enough to start. We add the link later if you want it.', icon: 'check' }],
    faq: [
      { question: 'Which systems work today?', answer: 'A GoHighLevel link, a feed address, or a sheet. If you use something else, tell us on the form.' },
      { question: 'Do you copy my customers?', answer: '{{brand}} shares with the partner only the renter information needed for a car, and keeps your business information confidential.' },
      { question: 'Can I stop the link?', answer: 'Yes. Tell us and the link is disconnected.' }] },
  { slug: 'commission-only-rental-listing', kicker: 'Commission only, no listing fee', title: 'Commission only car rental listing in {{place}} | {{brand}}', h1: 'List your rental cars for commission only in {{place}}',
    lead: 'Some places charge to list, charge per lead or charge a monthly plan. The {{brand}} partner agreement has no listing fee. {{brand}} keeps a commission of each rental it books and nothing otherwise.',
    sections: [
      { h: 'What you pay and when', p: HOW_PAID, icon: 'dollar' },
      { h: 'What the statement shows', p: 'Each month you get a statement for every car: the rentals, the commission and your payout. Refunds, chargebacks, uncollected damage and deposit shortfalls on a car come off that car\'s next statements.', icon: 'receipt' }],
    faq: [
      { question: 'Do I pay if no one books?', answer: 'No. There is no listing fee and no fee per lead.' },
      { question: 'What is the commission?', answer: 'It is set in your partner agreement before you sign, and we confirm it when we reply.' },
      { question: 'Are there other charges?', answer: 'Fees {{brand}} charges renters for its own services are {{brand}}\'s own. Your agreement shows what applies to your cars.' }] },
  { slug: 'lead-generation-for-rental-companies', kicker: 'Lead generation', title: 'Lead generation for car rental companies in {{place}} | {{brand}}', h1: 'Lead generation for car rental companies in {{place}}',
    lead: 'Paying for ads or leads before a car is booked is a cost with no guarantee. With {{brand}} your cost is a commission on a rental that is booked and paid, so the cost follows the rental.',
    sections: [
      { h: 'The cost follows the booking', p: HOW_PAID, icon: 'dollar' },
      { h: 'No guarantee, said plainly', p: NOTE, icon: 'shield' }],
    faq: [
      { question: 'Is this lead generation or a booking service?', answer: 'It is a booking service. {{brand}} takes the whole booking, so you receive rentals, not contact forms to chase.' },
      { question: 'Do I have to answer the renter?', answer: 'Not for a booking made on {{brand}}. We deal with the renter and tell you about the booking.' },
      { question: 'Can I see what I earned?', answer: 'Yes. Each month has a statement, and the owner portal shows your cars, bookings and statements.' }] }
];

export const INTENT_SLUGS = PARTNER_INTENTS.map((i) => i.slug);
export const findIntent = (slug: string) => PARTNER_INTENTS.find((i) => i.slug === slug) ?? null;
export const partnerPath = (intent: string, place?: string) => (place ? `${PARTNER_HUB}/${intent}/${place}` : `${PARTNER_HUB}/${intent}`);

// ---------------------------------------------------------------- places
/** What a partner page needs of a place (the database's public.server_partner_place). */
export interface PartnerPlace {
  slug: string; name: string; kind: 'country' | 'province' | 'city'; country: 'CA' | 'US';
  region: string | null; regionCode: string | null; population: number | null;
  /** inside the area CarmaCars rents in today (the GTA flag of the place table) */
  served: boolean;
  parent: { slug: string; name: string } | null;
  /** larger cities of the same province or state, by population */
  nearby: Array<{ slug: string; name: string }>;
  airports: string[]; cities: number;
}
export const COUNTRY_NAME = { CA: 'Canada', US: 'the United States' } as const;
/** "Austin, TX", "Texas", "Canada": the place as a reader writes it. */
export function placeLabel(p: PartnerPlace): string {
  if (p.kind === 'country') return COUNTRY_NAME[p.country];
  if (p.kind === 'province') return p.name;
  return p.regionCode ? `${p.name}, ${p.regionCode}` : p.name;
}
const nf = (n: number) => n.toLocaleString('en-CA');
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The sections about the place: where it is, who is near, and whether renters can book there today. Every sentence comes
 *  from the place's own row; a fact that is not there is left out with its sentence. */
export function placeSections(p: PartnerPlace, base: string, intent: string): DepthSection[] {
  const label = placeLabel(p), out: DepthSection[] = [];
  const stats: DepthStat[] = [];
  if (p.population && p.kind !== 'country') stats.push({ value: nf(p.population), label: `people in ${p.name}`, icon: 'users', key: true });
  if (p.kind === 'province' && p.cities > 0) stats.push({ value: nf(p.cities), label: `cities and towns in ${p.name} with a page`, icon: 'pin' });
  if (p.kind === 'city' && p.region) stats.push({ value: p.region, label: p.country === 'CA' ? 'province' : 'state', icon: 'pin' });
  if (p.airports.length) stats.push({ value: String(p.airports.length), label: p.airports.length === 1 ? 'airport nearby' : 'airports nearby', icon: 'plane' });
  const paras: string[] = [];
  if (p.kind === 'country') paras.push(`Rental companies in ${label} can apply to be a ${base} partner. Applications are read one at a time, and the reply says where your cars can be listed first.`);
  else if (p.kind === 'province') paras.push(`${p.name} has ${p.cities ? `${nf(p.cities)} cities and towns` : 'cities and towns'} on our pages, and rental companies anywhere in ${p.name} can apply to be a ${base} partner.`);
  else paras.push(`A rental company based in ${label}${p.parent && p.parent.name !== p.name ? `, near ${p.parent.name},` : ''} can apply to be a ${base} partner. Tell us where your cars are kept and where they can be picked up.`);
  if (p.airports.length) paras.push(`Airport pickups matter to renters: ${list(p.airports.slice(0, 3))} ${p.airports.length === 1 ? 'is' : 'are'} close to this area.`);
  out.push({ id: 'places', heading: `Rental companies in ${label}`, icon: 'pin', paras, stats });
  if (p.nearby.length) out.push({ id: 'related', heading: p.kind === 'province' ? `Larger cities in ${p.name}` : `Other cities in ${p.region ?? p.name}`, icon: 'route',
    paras: [`Partner pages for ${list(p.nearby.slice(0, 5).map((n) => n.name))} and other places in ${p.region ?? p.name} are linked below.`],
    links: p.nearby.map((n) => ({ href: partnerPath(intent, n.slug), label: n.name })) });
  return out;
}

// ---------------------------------------------------------------- the page
export const GET_STARTED: DepthWhen[] = [
  { when: 'Step 1', title: 'Apply', sub: 'A short form about your company and your cars.' },
  { when: 'Step 2', title: 'We read it', sub: 'A person reads every application and replies by email.' },
  { when: 'Step 3', title: 'Sign the agreement', sub: 'Plain language, signed online, no listing fee.' },
  { when: 'Step 4', title: 'Send your cars', sub: 'A feed, a CRM link or a sheet of cars and rates.' },
  { when: 'Step 5', title: 'Cars go live', sub: 'Renters book, we collect, you are paid monthly.' }
];

export interface PartnerPageData { intent: Intent; place: PartnerPlace | null; base: string; served: string }

/** The glance row every partner page shares: the terms of the agreement as figures. */
export const TERM_STATS: DepthStat[] = [
  { value: 'None', label: 'listing fee', icon: 'dollar', key: true },
  { value: 'Commission', label: 'only on a booked rental', icon: 'receipt', key: true },
  { value: '14', unit: 'days', label: 'notice to take a car out', icon: 'calendar', key: true },
  { value: '30', unit: 'days', label: 'notice to end the agreement', icon: 'clock', key: true }
];

/** The page's sections: the intent's two cards, the place, the terms and the steps. Tokens ({{brand}}, {{place}}) are
 *  filled by the caller. */
export function pageSections(d: PartnerPageData): DepthSection[] {
  const { intent: i, place: p } = d;
  const out: DepthSection[] = [];
  out.push({ id: 'services', heading: i.sections[0]!.h, icon: i.sections[0]!.icon, paras: [i.sections[0]!.p], stats: TERM_STATS, glanceOnly: true });
  out.push({ id: 'cars', heading: i.sections[1]!.h, icon: i.sections[1]!.icon, paras: [i.sections[1]!.p] });
  if (p) out.push(...placeSections(p, d.base, i.slug));
  out.push({ id: 'requirements', heading: 'How to become a partner', icon: 'check', paras: [HOW_START], timeline: GET_STARTED });
  out.push({ id: 'renters', heading: 'Where renters can book your cars', icon: 'users',
    paras: [p && p.served
      ? `${placeLabel(p)} is inside the area ${d.base} rents in today, so renters here can book your cars.`
      : `${d.base} rents cars today in ${d.served}. Your application tells us where your cars are, and our reply says where they can be listed first. We never promise a number of leads or rentals.`] });
  return out;
}

/** The questions of a page: the intent's three, then the same two about the place. */
export function pageFaq(d: PartnerPageData): Faq[] {
  const base = [...d.intent.faq];
  if (!d.place) return base;
  const label = placeLabel(d.place);
  return [...base,
    { question: `Can a rental company in ${label} apply?`, answer: `Yes. Use the apply form and say where your cars are kept. A person reads every application and replies by email.` },
    { question: `Will renters find my cars in ${label}?`, answer: `We tell you where your cars can be listed before you sign. ${NOTE}` }];
}

/** Every address of the intent pages (the place pages come from the database): for the pages sitemap file. */
export const PARTNER_PATHS: string[] = PARTNER_INTENTS.map((i) => partnerPath(i.slug));

/** The sitemap files of the place pages: PARTNER_FILE_URLS addresses at most per file (the intents x as many places). */
export const PARTNER_FILE_URLS = 10_000;
export const PARTNER_PLACES_PER_FILE = Math.floor(PARTNER_FILE_URLS / PARTNER_INTENTS.length);
export const partnerFileCount = (places: number) => Math.ceil(Math.max(0, places) / PARTNER_PLACES_PER_FILE);
/** Every address of one file: each place of the page with each intent. */
export const partnerFileUrls = (places: Array<{ slug: string; lastmod?: string | null }>) =>
  places.flatMap((x) => PARTNER_INTENTS.map((i) => ({ path: partnerPath(i.slug, x.slug), lastmod: x.lastmod ?? null })));
