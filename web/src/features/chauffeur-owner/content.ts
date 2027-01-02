// REQ-701 (owner, Dec 1): the chauffeur service and the owner program each get a page family, one page per search
// intent and one per GTA city, like the tracker's and the accident help pages. Pure, relative imports only (the unit
// test runs it in Node).
//
// Every fact here is one the live pages /chauffeur and /list-your-car already state (app/chauffeur/page.tsx,
// app/list-your-car/page.tsx). Money, the minimum hours, the payout day, the notice and the referral share are never
// written here: a copy line holds a {{token}} that the page fills from the live settings (lib/site fill()), and the
// short answer's rows get the live rates from the database. A line with a fact the pages do not state is not written.
import { ACCIDENT_CITIES } from '../accident-help/content.ts';

export const CHAUFFEUR_HUB = '/chauffeur';
export const OWNER_HUB = '/list-your-car';
/** The cities of both families: the Greater Toronto Area list the accident help pages use. */
export const FAMILY_CITIES = ACCIDENT_CITIES;

export interface Faq { question: string; answer: string }
export interface Intent {
  slug: string; title: string; h1: string; kicker: string; lead: string;
  /** one or two sections of copy, after the short answer */
  sections: Array<{ h: string; p: string }>;
  faq: Faq[];
}

const sub = (s: string) => `in-${s}`;
/** The address of a city page: /chauffeur/in-toronto, /list-your-car/in-toronto. */
export const chauffeurCityPath = (city: string) => `${CHAUFFEUR_HUB}/${sub(city)}`;
export const ownerCityPath = (city: string) => `${OWNER_HUB}/${sub(city)}`;
export const chauffeurPath = (slug: string) => `${CHAUFFEUR_HUB}/${slug}`;
export const ownerPath = (slug: string) => `${OWNER_HUB}/${slug}`;

const HOW_CHAUFFEUR = 'Send a request with the vehicle, the date and start time, the hours, and where we pick you up and drop you off. You pay nothing to ask. We check the vehicle and the driver for your time and send the quote by email, and we confirm the vehicle and the price before you pay.';
const HOW_RATES = 'Rates are by the hour and before HST. Two hours are charged at the 2 hour rate, and three hours or more at the 3 hour rate for every hour. They are guideline rates, and the final price is confirmed after review.';

export const CHAUFFEUR_INTENTS: ReadonlyArray<Intent> = [
  { slug: 'airport-chauffeur', kicker: 'Airport chauffeur', title: 'Airport chauffeur in {{city}}: a driver and a luxury car | {{brand}}', h1: 'Airport chauffeur in {{city}}',
    lead: '{{brand}} offers a professional driver with a luxury car or van for airport transfers in {{city}} and the area, booked by the hour with {{chMin}} hours minimum.',
    sections: [
      { h: 'Book an airport transfer', p: 'Airport transfer is one of the reasons you can choose on the request form. Give us the pickup and drop off addresses, the date and the time, and the number of passengers, and we confirm the vehicle and the price before you pay.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Can I book a chauffeur for an airport transfer?', answer: 'Yes. Send a request with the date, the start time, the pickup and drop off addresses and the number of passengers. We confirm the vehicle and the price before you pay.' },
      { question: 'Is there a minimum booking?', answer: 'Yes. A chauffeur booking is {{chMin}} hours minimum, charged by the hour. Extra time is added by the hour.' },
      { question: 'Do I pay when I send the request?', answer: 'No. You send the request with no payment. We check the vehicle and the driver for your time and send the quote by email.' }] },
  { slug: 'hourly-chauffeur', kicker: 'Chauffeur by the hour', title: 'Hire a chauffeur by the hour in {{city}} | {{brand}}', h1: 'Hire a chauffeur by the hour in {{city}}',
    lead: 'A professional driver and a luxury car or van by the hour in {{city}} and the area, with {{chMin}} hours minimum. Rates are before HST and shown for every vehicle.',
    sections: [
      { h: 'How the hourly rate works', p: HOW_RATES },
      { h: 'How to book', p: HOW_CHAUFFEUR }],
    faq: [
      { question: 'How much does a chauffeur cost by the hour?', answer: 'The rate depends on the vehicle, and every vehicle with its 2 hour and 3 hour rate is listed on the chauffeur page. Rates are before HST.' },
      { question: 'What is the minimum number of hours?', answer: 'The minimum is {{chMin}} hours.' },
      { question: 'Can I add time during the booking?', answer: 'Yes. Extra time is added by the hour.' }] },
  { slug: 'wedding-chauffeur', kicker: 'Wedding chauffeur', title: 'Wedding car rental with a chauffeur in {{city}} | {{brand}}', h1: 'Wedding car rental with a chauffeur in {{city}}',
    lead: '{{brand}} provides a professional chauffeur and a luxury car or van for weddings in {{city}} and the area, by the hour with {{chMin}} hours minimum.',
    sections: [
      { h: 'Your wedding day, with a driver', p: 'Weddings are one of the occasions we drive for. Tell us the date, the start time, the hours you need and each address you want us to stop at, and we confirm the vehicle and the price before you pay.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Can I book a chauffeur for my wedding?', answer: 'Yes. Wedding is one of the reasons on the request form. Send the date, the time, the hours and the addresses.' },
      { question: 'How many passengers can the vehicles take?', answer: 'Each vehicle on the chauffeur page shows how many passengers it takes. Choose the one that fits your party.' },
      { question: 'When do I pay?', answer: 'You request with no payment. We confirm the vehicle and the price before you pay.' }] },
  { slug: 'event-chauffeur', kicker: 'Event chauffeur', title: 'Chauffeur for special events in {{city}} | {{brand}}', h1: 'Chauffeur for special events in {{city}}',
    lead: 'A professional driver and a luxury car or van for special events, nights out and celebrations in {{city}}, by the hour with {{chMin}} hours minimum.',
    sections: [
      { h: 'Book the hours you need', p: 'Night out and special event are reasons you can choose on the request form. Give us the date, the start time, the hours and the route, and we confirm the vehicle and the price before you pay.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Can I book a chauffeur for a night out?', answer: 'Yes. Night out and special event are reasons you can choose when you send the request.' },
      { question: 'Can we make several stops?', answer: 'Give us the route in your request, with every address. We confirm the vehicle and the price before you pay.' },
      { question: 'Is there a minimum?', answer: 'Yes, {{chMin}} hours.' }] },
  { slug: 'corporate-chauffeur', kicker: 'Corporate chauffeur', title: 'Corporate chauffeur service in {{city}} | {{brand}}', h1: 'Corporate chauffeur service in {{city}}',
    lead: '{{brand}} provides a professional chauffeur and a luxury car or van for business in {{city}} and the area: meetings, clients and travel, by the hour with {{chMin}} hours minimum.',
    sections: [
      { h: 'A driver for business', p: 'Business is one of the reasons you can choose on the request form. Send the date, the start time, the hours and the addresses, and we send the quote by email before you pay.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Can I book a chauffeur for business?', answer: 'Yes. Business is one of the reasons on the request form. We send the quote by email.' },
      { question: 'Do I pay when I ask?', answer: 'No. You pay after we confirm the vehicle and the price.' },
      { question: 'Are the rates before tax?', answer: 'Yes. Rates are before HST.' }] },
  { slug: 'prom-chauffeur', kicker: 'Prom and graduation chauffeur', title: 'Prom and graduation chauffeur in {{city}} | {{brand}}', h1: 'Prom and graduation chauffeur in {{city}}',
    lead: 'A professional driver and a luxury car or van for prom and graduation in {{city}}, by the hour with {{chMin}} hours minimum.',
    sections: [
      { h: 'Book the evening', p: 'Prom or graduation is one of the reasons you can choose on the request form. Send the date, the start time, the hours, the number of passengers and the addresses, and we confirm the vehicle and the price before you pay.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Can I book a chauffeur for prom?', answer: 'Yes. Prom or graduation is one of the reasons on the request form.' },
      { question: 'How many can ride together?', answer: 'Each vehicle on the chauffeur page shows how many passengers it takes. Choose the one that fits the group.' },
      { question: 'Is there a minimum?', answer: 'Yes, {{chMin}} hours, charged by the hour.' }] },
  { slug: 'luxury-chauffeur', kicker: 'Luxury chauffeur', title: 'Luxury car with a chauffeur in {{city}} | {{brand}}', h1: 'Luxury car with a chauffeur in {{city}}',
    lead: 'Hire a luxury car or van with a professional driver in {{city}} by the hour, with {{chMin}} hours minimum. Every vehicle, its passengers and its hourly rates are on the chauffeur page.',
    sections: [
      { h: 'Choose the vehicle', p: 'Each vehicle shows the number of passengers it takes and its 2 hour and 3 hour rates. Some vehicles can also be rented to drive yourself, and the page links to them.' },
      { h: 'How the price works', p: HOW_RATES }],
    faq: [
      { question: 'Which vehicles can I hire with a chauffeur?', answer: 'The chauffeur page lists every vehicle with its passengers and its rates.' },
      { question: 'Can I rent the same vehicle without a driver?', answer: 'Some vehicles are also rentals. Where they are, the chauffeur page links to the rental.' },
      { question: 'How do I book?', answer: HOW_CHAUFFEUR }] }
];

export const OWNER_INTENTS: ReadonlyArray<Intent> = [
  { slug: 'list-my-car-for-rent', kicker: 'List your car', title: 'List my car for rent in {{city}} | {{brand}}', h1: 'List your car for rent in {{city}}',
    lead: 'List your car with {{brand}}. We find the renters, check their licences, hand over the keys and collect the money. You get a statement and a payout every month, and there is no minimum term.',
    sections: [
      { h: 'Five steps from your driveway to the first rental', p: 'Tell us about the car, sign the agreements online, make one registry visit that we attend with you, have the tracker installed and the car added to our fleet policy, then we photograph and list the car.' },
      { h: 'Applying commits you to nothing', p: 'Apply with a short form. We reply within {{ownerReply}} and arrange a call to confirm your fees and registration options before you sign anything.' }],
    faq: [
      { question: 'How do I list my car for rent with {{brand}}?', answer: 'Apply with a short form. We reply, set up a call to confirm the fees for your car, and take you through the agreements, one registry visit, the tracker and the photos.' },
      { question: 'Is there a minimum term?', answer: 'No. You give {{exitNotice}} notice to leave.' },
      { question: 'Is there a security deposit?', answer: 'No.' }] },
  { slug: 'earn-money-renting-my-car', kicker: 'Earn with your car', title: 'Earn money renting out your car in {{city}} | {{brand}}', h1: 'Earn money renting out your car in {{city}}',
    lead: 'Put your car to work with {{brand}}. You earn the rental charge and mileage overage fees on your car, less our revenue share, and you are paid on the {{payoutDay}} of each month.',
    sections: [
      { h: 'The money, plainly', p: 'You earn the rental charge and the mileage overage fees on your car, less our revenue share. {{brand}} keeps its revenue share, plus the delivery, fuel, cleaning, late return and young driver fees. You pay a monthly insurance fee for each car, and a tracker fee from the day its tracker is installed.' },
      { h: 'Earnings are not promised', p: 'Earnings depend on bookings. Fees and our revenue share depend on how many cars you have with us, and we confirm them on a call before you sign anything.' }],
    faq: [
      { question: 'How much can I earn renting out my car?', answer: 'It depends on the car and its bookings, so we do not promise an amount. The owner page has an earnings calculator.' },
      { question: 'When am I paid?', answer: 'On the {{payoutDay}} of each month, for the month before, with a statement per car.' },
      { question: 'Can I use my car myself?', answer: 'Yes, your own use is free when the car is not booked.' }] },
  { slug: 'turo-host-alternative', kicker: 'Host alternatives', title: 'A Turo host alternative in {{city}}: list with {{brand}}', h1: 'A Turo host alternative in {{city}}',
    lead: 'Hosting on a peer to peer app means finding renters and handling the handovers yourself. With {{brand}} you can have us run the rentals, run them yourself and let us collect the money, or keep your car on Turo under our account.',
    sections: [
      { h: 'Three ways to enrol', p: 'Managed: we run the rentals for a share of owner revenue. Self-managed: you find renters and set the price, we collect the money, and you keep 100% of owner revenue. Turo only: we run your car on Turo under our account for a share of the Turo payout, and the car stays in your name.' },
      { h: 'What differs', p: 'Managed and self-managed cars are on our fleet insurance, with monthly insurance and tracker fees and one registry visit. On Turo only, you keep your own comprehensive policy and there is no tracker.' }],
    faq: [
      { question: 'Can I keep my car on Turo?', answer: 'Yes. In the Turo only route we run your car on Turo under our account. The car stays in your name and you keep your own comprehensive policy.' },
      { question: 'Do I pay a revenue share if I run the rentals myself?', answer: 'No. Self-managed owners keep 100% of owner revenue. We collect the money.' },
      { question: 'Is {{brand}} affiliated with Turo?', answer: 'No. {{brand}} is not affiliated with or endorsed by Turo.' }] },
  { slug: 'owner-statements-and-payouts', kicker: 'Statements and payouts', title: 'Owner statements and payouts: how owners are paid | {{brand}}', h1: 'Owner statements and payouts',
    lead: '{{brand}} pays owners on the {{payoutDay}} of each month, for the month before, with a statement per car.',
    sections: [
      { h: 'What the statement shows', p: 'Each car has its own statement for the month. You earn the rental charge and the mileage overage fees on your car, less our revenue share. The monthly insurance fee and the tracker fee are billed to you separately.' },
      { h: 'What is billed and when', p: 'The insurance fee for each car is billed on the {{billDay}}, rented or not. You pay first and last month insurance fee once. The tracker install fee is a separate invoice, sent once the tracker is installed.' }],
    faq: [
      { question: 'When are owners paid?', answer: 'On the {{payoutDay}} of each month, for the month before.' },
      { question: 'Do I get a statement?', answer: 'Yes, one for each car, every month.' },
      { question: 'What do I pay each month?', answer: 'An insurance fee for each car, billed on the {{billDay}}, and a tracker fee from the day its tracker is installed.' }] },
  { slug: 'rent-out-financed-or-leased-car', kicker: 'Financed or leased cars', title: 'Rent out a financed or leased car in {{city}} | {{brand}}', h1: 'Rent out a financed or leased car in {{city}}',
    lead: 'You can apply to list a car that is owned outright, financed or leased. When you apply, tell us which it is, and we confirm what the registration will cost you on a call.',
    sections: [
      { h: 'Tell us about the car', p: 'The form asks for the year, make, model, kilometres, and whether the car is owned outright, financed or leased. We reply within {{ownerReply}} and set up a call to confirm the fees for your car.' },
      { h: 'One registry visit', p: 'The route you take decides which safety certificate and appraisal you need. We fill in the forms, book the visit and attend with you. You pay ServiceOntario directly.' }],
    faq: [
      { question: 'Can I list a car I am still paying for?', answer: 'You can apply with a financed or a leased car. Tell us on the form, and we confirm your options on the call.' },
      { question: 'Who pays for the registry visit?', answer: 'You pay ServiceOntario directly. We prepare the forms and attend with you.' },
      { question: 'Is there a charge to apply?', answer: 'Applying commits you to nothing.' }] },
  { slug: 'fleet-supplier', kicker: 'Fleet suppliers', title: 'Lease your fleet to {{brand}}: fleet supplier program | {{brand}}', h1: 'Lease your fleet to {{brand}}',
    lead: 'A corporation with a fleet can lease its cars to {{brand}} as a fleet supplier. Apply on the owner form and choose the fleet route.',
    sections: [
      { h: 'How to apply', p: 'Use the fleet route on the apply page. One agreement covers all your cars, and each car is added with its own schedule.' },
      { h: 'Terms', p: "Each owner's terms are agreed individually and written into the agreement, car by car. We confirm them on a call before you sign anything." }],
    faq: [
      { question: 'Can a company lease its cars to {{brand}}?', answer: 'Yes. A corporation with a fleet can apply as a fleet supplier on the owner apply page.' },
      { question: 'Do I sign one agreement for all cars?', answer: 'Yes. One agreement covers all your cars, and each car is added with its own schedule.' },
      { question: 'Who confirms the terms?', answer: 'We do, on a call, before you sign anything.' }] },
  { slug: 'car-sharing-insurance-for-owners', kicker: 'Insurance and tracker', title: 'Insurance and GPS tracker for owners who rent out a car | {{brand}}', h1: 'Insurance and a GPS tracker for your rental car',
    lead: 'Owners who enrol a car as Managed or Self-managed have it added to our fleet policy and fitted with a GPS tracker. Once we confirm the policy in writing, you can cancel your own insurance on that car.',
    sections: [
      { h: 'Tracker and insurance', p: 'We install a GPS tracker and add the car to our fleet policy. A monthly insurance fee and a tracker fee apply, and the tracker install fee is a separate invoice.' },
      { h: 'Turo only is different', p: 'In the Turo only route the car stays on your own comprehensive policy, with no tracker and no fleet insurance from us.' }],
    faq: [
      { question: 'Do I keep my own insurance?', answer: 'Not for Managed or Self-managed cars, once we confirm in writing that the car is on our fleet policy. For Turo only, you keep your own comprehensive policy.' },
      { question: 'Is a tracker fitted?', answer: 'Yes, for Managed and Self-managed cars. Every handover is also photographed.' },
      { question: 'What does insurance cost me?', answer: 'An insurance fee for each car, billed monthly on the {{billDay}}, rented or not.' }] }
];

/** The questions of a city page: the same for each city, with the city's name. */
export const chauffeurCityFaq = (name: string): Faq[] => [
  { question: `Can I hire a chauffeur in ${name}?`, answer: `Send a request with the pickup address in ${name}, the date, the start time and the hours. We check the vehicle and the driver for your time, and we confirm the vehicle and the price before you pay.` },
  { question: 'What is the minimum booking?', answer: 'The minimum is {{chMin}} hours, charged by the hour, before HST.' },
  { question: `What can I book a chauffeur for in ${name}?`, answer: 'Airport transfers, weddings, nights out, business, prom or graduation and special events.' }];
export const ownerCityFaq = (name: string): Faq[] => [
  { question: `Can I list my car for rent from ${name}?`, answer: `Apply with a short form and tell us where the car is based. We reply within {{ownerReply}} and set up a call to confirm the fees for your car and whether we can enrol it.` },
  { question: 'When are owners paid?', answer: 'On the {{payoutDay}} of each month, for the month before, with a statement per car.' },
  { question: 'Is there a minimum term?', answer: 'No. You give {{exitNotice}} notice to leave.' }];

export const chauffeurCityTitle = (name: string) => `Hire a chauffeur in ${name}: driver and luxury car | {{brand}}`;
export const ownerCityTitle = (name: string) => `List your car for rent in ${name} | {{brand}}`;
export const chauffeurCityLead = (name: string) => `A professional driver and a luxury car or van by the hour for ${name}: airport runs, weddings, nights out and business. {{chMin}} hours minimum. We confirm the vehicle and the price before you pay.`;
export const ownerCityLead = (name: string) => `Own a car in ${name}? List it with {{brand}}. We find the renters, check their licences, hand over the keys and collect the money, and you are paid on the {{payoutDay}} of each month.`;

export const findCity = (s: string) => FAMILY_CITIES.find((c) => c.slug === s) ?? null;
/** The address's last part to what it is: an intent, a city, or nothing. */
export function resolve(kind: 'chauffeur' | 'owner', slug: string): { intent: Intent } | { city: { slug: string; name: string } } | null {
  const intent = (kind === 'chauffeur' ? CHAUFFEUR_INTENTS : OWNER_INTENTS).find((i) => i.slug === slug);
  if (intent) return { intent };
  const city = slug.startsWith('in-') ? findCity(slug.slice(3)) : null;
  return city ? { city } : null;
}

/** Every address of each family, for the pages sitemap file (static: no database read can fail it). The hub pages are
 *  already in the fixed list, so they are not here. */
export const CHAUFFEUR_PATHS: string[] = [...CHAUFFEUR_INTENTS.map((i) => chauffeurPath(i.slug)), ...FAMILY_CITIES.map((c) => chauffeurCityPath(c.slug))];
export const OWNER_PATHS: string[] = [...OWNER_INTENTS.map((i) => ownerPath(i.slug)), ...FAMILY_CITIES.map((c) => ownerCityPath(c.slug))];

/** Entries for the AI facts list (features/seo/facts.ts). */
export const CHAUFFEUR_OWNER_FACTS: Array<{ name: string; path: string; note: string }> = [
  { name: 'Airport chauffeur', path: chauffeurPath('airport-chauffeur'), note: 'A driver and a luxury car or van by the hour for airport transfers' },
  { name: 'Hire a chauffeur by the hour', path: chauffeurPath('hourly-chauffeur'), note: 'Hourly rates before HST for every vehicle, with a minimum number of hours' },
  { name: 'Wedding chauffeur', path: chauffeurPath('wedding-chauffeur'), note: 'A professional chauffeur and a luxury car or van for weddings' },
  { name: 'Corporate chauffeur service', path: chauffeurPath('corporate-chauffeur'), note: 'A chauffeur for business, by the hour' },
  { name: 'List my car for rent', path: ownerPath('list-my-car-for-rent'), note: 'We find and check the renters, take the payments and pay owners monthly' },
  { name: 'Earn money renting out your car', path: ownerPath('earn-money-renting-my-car'), note: 'What owners earn and pay, plainly, with no promise of earnings' },
  { name: 'A Turo host alternative', path: ownerPath('turo-host-alternative'), note: 'Managed, self-managed or Turo only; not affiliated with Turo' },
  { name: 'Owner statements and payouts', path: ownerPath('owner-statements-and-payouts'), note: 'A statement per car every month' }
];
