// "In an accident? Call us first" (REQ-703, queue sections 33 and 202; Abbas Dec 2): the accident help pages. Pure, relative
// imports only (the unit test runs it in Node).
//
// What the pages may promise (owner, Dec 2 07:34, section 34): through the franchise agreement we have a body shop, a tow
// business and a yard, run by their staff and shown as CarmaCars. So: towing, storage at the yard, repairs at our body
// shop, help with the claim, and a replacement car billed to the insurer where possible. Anything sent to an insurer
// still names the rental franchise only (never here).
//
// The steps are Ontario rules and must stay accurate (a wrong rule loses the trust of Google and AI answers):
//  - police report: injuries, or combined damage over $5,000, to a Collision Reporting Centre (Toronto Police Service,
//    tps.ca/services/collision-reporting, read Dec 4 2026); outside Toronto, the local police; 400-series highways, the OPP.
//  - insurer: tell your broker, agent or insurer within 7 days, or as soon as possible after that (FSRA,
//    fsrao.ca/consumers/auto-insurance/protect-yourself/after-accident-understanding-claims-process, read Dec 4 2026).
import { INSURANCE_COMPANIES } from '../insurers/companies.ts';

export const ACCIDENT_HUB = '/accident-help';
export const HUB_TITLE = 'What to do after a car accident in Ontario';

const slug = (s: string) => s.toLowerCase().replace(/^the\s+/, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The cities we tow, repair and rent in: the Greater Toronto Area and its neighbours. The page says to call to confirm
 *  a place outside the delivery area, so a city here is never a promise of a tow truck in minutes. */
export const ACCIDENT_CITIES: ReadonlyArray<{ slug: string; name: string }> = [
  'Toronto', 'Scarborough', 'North York', 'Etobicoke', 'Mississauga', 'Brampton', 'Vaughan', 'Markham', 'Richmond Hill', 'Oakville', 'Burlington', 'Milton',
  'Hamilton', 'Ajax', 'Pickering', 'Whitby', 'Oshawa', 'Newmarket', 'Aurora'
].map((name) => ({ slug: slug(name), name }));

/** Insurers' own names, as the site's list spells them, with the address slug. */
export const ACCIDENT_INSURERS: ReadonlyArray<{ slug: string; name: string }> = INSURANCE_COMPANIES.map((name) => ({ slug: slug(name), name }));

export const cityPath = (s: string) => `${ACCIDENT_HUB}/in/${s}`;
export const insurerPath = (s: string) => `${ACCIDENT_HUB}/insurer/${s}`;

/** Every address of the family, for the pages sitemap file (static: no database read can fail it). */
export const ACCIDENT_PATHS: string[] = [ACCIDENT_HUB, ...ACCIDENT_CITIES.map((c) => cityPath(c.slug)), ...ACCIDENT_INSURERS.map((i) => insurerPath(i.slug))];

export interface Step { title: string; text: string }

/** The steps, in the order to do them. */
export const STEPS: ReadonlyArray<Step> = [
  { title: 'Make sure everyone is safe', text: 'Stop, turn on your hazard lights and check yourself and your passengers. Call 911 right away if anyone is hurt or if there is a fire or a danger on the road. If the cars can be moved safely and nobody is hurt, move them out of traffic.' },
  { title: 'Call CarmaCars first', text: 'Call us before you call anyone else about the car. We help with your claim, tow the car, repair it at our body shop and put you in a replacement car, often billed to the insurer. One call, and we start the work.' },
  { title: 'Report it to the police when the law says so', text: 'In Ontario you must report a collision if anyone is injured or if the combined damage to vehicles and property is over $5,000. In Toronto you report to a Collision Reporting Centre; elsewhere, call the local police, and on a 400-series highway the OPP. A car that was towed from the scene goes to the centre too.' },
  { title: 'Exchange information', text: 'Get the other driver’s name, address, phone number, licence number, plate number, and the insurance company and policy number. Give them yours. Write down the names and numbers of any witnesses, and the officer’s name and badge number if police attend.' },
  { title: 'Take photos', text: 'Photograph all the cars from every side, the plates, the damage, the road, the signs and the weather. Photos taken at the scene settle most disputes about who did what.' },
  { title: 'Tell your insurer', text: 'Tell your broker, agent or insurance company within seven days, or as quickly as possible after that, even if you were not at fault. Waiting too long can put your claim at risk. We can speak to the adjuster with you.' },
  { title: 'Get the car repaired and get a car to drive', text: 'You choose where your car is repaired. We repair it at our body shop and keep it safe at our yard while it waits. While it is off the road you can have a replacement rental, billed to the insurer where the adjuster approves it.' }
];

export interface Faq { question: string; answer: string }

export const FAQ: ReadonlyArray<Faq> = [
  { question: 'Do I have to call the police after a car accident in Ontario?', answer: 'Call 911 if anyone is hurt or there is a danger on the road. You must also report a collision to the police if anyone is injured or if the combined damage to the vehicles and property is over $5,000. In Toronto you report to a Collision Reporting Centre; outside Toronto, contact the local police, and on a 400-series highway, the OPP.' },
  { question: 'How long do I have to tell my insurance company?', answer: 'Tell your broker, agent or insurer within seven days, or as quickly as possible after that. Waiting too long can put your claim at risk, so call as soon as you are safe.' },
  { question: 'Who do I call first after an accident?', answer: 'Call 911 first if anyone is hurt. For the car, call CarmaCars before anyone else: we help with the claim, tow and repair the car, and arrange a replacement rental.' },
  { question: 'Can CarmaCars tow my car?', answer: 'Yes. We tow the car, store it at our yard and repair it at our body shop. Call us and we confirm the time and the place.' },
  { question: 'Who pays for the replacement car?', answer: 'Where your adjuster approves it, we bill the insurance company directly, so you do not pay up front. If the claim is not approved, we tell you the price before you rent.' },
  { question: 'Does my insurance rate go up if I was not at fault?', answer: 'It depends on your policy and the claim. Ask your broker or insurer. We do not give legal or insurance advice, but we can help you with the paperwork and the repair.' },
  { question: 'Can I choose where my car is repaired?', answer: 'Yes. You may use any shop. You can also have us repair it at our body shop and we deal with the adjuster for you.' }
];
/** The band on every public page's footer (site and app). */
export const ACCIDENT_BAND = { title: 'In an accident? Call us first.', link: 'What to do after an accident' } as const;
export const CALL_SUB = 'We help with your claim, tow and repair your car, and get you a replacement rental, often billed to the insurer.';

/** A page's meta for a city and an insurer. */
export const cityTitle = (name: string) => `Car accident in ${name}: what to do and who to call`;
export const insurerTitle = (name: string) => `${name} car accident claim in Ontario: what to do`;

export const cityLead = (name: string) =>
  `Had a car accident in ${name}? Call 911 if anyone is hurt, then call CarmaCars before anyone else about the car. We help with your claim, tow the car, repair it at our body shop and arrange a replacement rental, often billed to the insurer. Call us to confirm timing in ${name}.`;
export const insurerLead = (name: string) =>
  `Insured with ${name} and in an accident? Call 911 if anyone is hurt, report it to ${name} within seven days, and call CarmaCars first about the car. We help with the claim, tow and repair the car, and arrange a replacement rental, billed to the insurer where your adjuster approves it. You may choose your own repair shop.`;

export function findCity(s: string) { return ACCIDENT_CITIES.find((c) => c.slug === s) ?? null; }
export function findInsurer(s: string) { return ACCIDENT_INSURERS.find((c) => c.slug === s) ?? null; }

/** The short answer's rows on every accident help page (brand: the business name). */
export const answerRows = (brand: string): Array<[string, string]> => [['Hurt or in danger', 'Call 911'], ['Then', `Call ${brand} before anyone else about the car`], ['Police report', 'Required if anyone is injured or the damage is over $5,000'],
  ['Your insurer', 'Tell them within seven days'], ['We help with', 'The claim, towing, storage, repairs and a replacement rental']];
export const ACCIDENT_WORDS = { short: 'The short answer', steps: `${HUB_TITLE}: step by step`, faq: 'Questions people ask', where: 'Accident help near you and by insurer',
  city: (name: string) => `Car accident in ${name}`, insurer: (name: string) => `${name} accident claim`, call: (phone: string | null) => `Call ${phone || 'us'} now`,
  back: 'Back to ', or: ', or see ', replacement: 'insurance replacement rentals', and: ' and ', bodyShop: 'our body shop' } as const;
