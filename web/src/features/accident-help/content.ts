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

/** REQ-1188: the situations people ask AI about. Each is a page of its own and, with a city, a page for that city. The
 *  `extra` steps say only what is true in Ontario or what we do; nothing here is legal or insurance advice. */
export const ACCIDENT_SCENARIOS: ReadonlyArray<{ slug: string; name: string; lead: string; extra: Step[] }> = [
  { slug: 'hit-and-run', name: 'hit and run', lead: 'The other driver left. Call 911, write down anything you remember (plate, make, colour, direction), and photograph the scene.',
    extra: [{ title: 'Report it right away', text: 'A hit and run is reported to the police at once. Give them the plate, car, colour, direction and any camera or witness you can name.' },
      { title: 'Ask your insurer about uninsured cover', text: 'Your own policy may cover damage when the other driver cannot be found. Ask your broker or insurer; we do not give insurance advice.' }] },
  { slug: 'rear-ended', name: 'rear-ended', lead: 'You were hit from behind. Check for injuries first, even small ones, then photograph both cars and the road before anything moves.',
    extra: [{ title: 'See a doctor if you feel anything', text: 'Neck and back pain can start hours later. A doctor’s visit the same day also puts the date on record.' }] },
  { slug: 'not-at-fault', name: 'not at fault', lead: 'The other driver caused it. Still tell your own insurer within seven days, and keep every photo, name and number.',
    extra: [{ title: 'Ask for a replacement car billed to the other insurer', text: 'When the adjuster approves it, we bill the insurance company directly, so you do not pay up front. Call us and we start the request.' }] },
  { slug: 'at-fault', name: 'at fault', lead: 'You caused it. Call 911 if anyone is hurt, do not argue about who is to blame at the scene, and tell your insurer within seven days.',
    extra: [{ title: 'Do not admit more than the facts', text: 'Give the facts to the police and your insurer. Fault is decided by the insurers under Ontario’s rules, not at the roadside.' }] },
  { slug: 'no-insurance', name: 'other driver has no insurance', lead: 'The other driver has no insurance. Get their licence and plate, call the police, and tell your own insurer within seven days.',
    extra: [{ title: 'Your own policy may respond', text: 'Ontario policies carry cover for damage caused by an uninsured driver. Ask your broker or insurer how your claim works.' }] },
  { slug: 'winter', name: 'winter', lead: 'Ice and snow make a scene more dangerous. Stay in the car with your seat belt on if you cannot get clear of traffic, and call 911.',
    extra: [{ title: 'Keep warm and visible', text: 'Hazard lights on, a bright coat or a flashlight in sight. Wait for the tow truck inside the car if the road is not safe to stand on.' }] },
  { slug: 'highway-401', name: 'on the 401 or another highway', lead: 'On a 400-series highway the OPP respond. Pull to the shoulder if the car moves, stay away from lanes and call 911.',
    extra: [{ title: 'Stay clear of traffic', text: 'Never stand between cars or in a lane. Passengers wait behind a barrier or well off the road. A tow on a highway is done by the authorized operator the police call.' }] },
  { slug: 'car-not-drivable', name: 'car not drivable', lead: 'The car cannot be driven. Do not try to start it if there is smoke or a fluid leak. We tow it and give you a car to drive.',
    extra: [{ title: 'We dispatch the tow', text: 'Call us. We send a tow, the car goes to our yard or our body shop, and a replacement rental can be delivered to where you are.' }] }
];
export const scenarioPath = (s: string) => `${ACCIDENT_HUB}/situation/${s}`;
export const cityScenarioPath = (city: string, s: string) => `${ACCIDENT_HUB}/in/${city}/${s}`;
export const findScenario = (s: string) => ACCIDENT_SCENARIOS.find((x) => x.slug === s) ?? null;
export const scenarioTitle = (name: string, city?: string) => `Car accident, ${name}${city ? ` in ${city}` : ' in Ontario'}: what to do and who to call`;
export const scenarioLead = (lead: string, city?: string) =>
  `${lead} Then call CarmaCars before anyone else about the car${city ? ` in ${city}` : ''}: we help with your claim, tow the car, repair it at our body shop and bring you a replacement rental, often billed to the insurer.`;
/** The search result of a scenario page: a title of at most 70 characters and a description of 70 to 170, in whole sentences. */
export function scenarioMeta(x: { name: string; lead: string }, city?: string): { title: string; description: string } {
  const short = `Car accident, ${x.name}${city ? ` in ${city}` : ' in Ontario'}`;
  const title = [`${scenarioTitle(x.name, city)} | CarmaCars`, `${short}: what to do | CarmaCars`, `${short} | CarmaCars`, short].find((t) => t.length <= 70) ?? short;
  const end = ` Then call CarmaCars${city ? ` in ${city}` : ''} for the claim, towing, repairs and a rental car.`;
  let lead = '';
  for (const part of x.lead.split(/(?<=\.) /)) { const next = lead ? `${lead} ${part}` : part; if (next.length + end.length > 170) break; lead = next; }
  return { title, description: `${lead}${end}`.trim() };
}

/** Every address of the family, for the pages sitemap file (static: no database read can fail it). */
export const ACCIDENT_PATHS: string[] = [ACCIDENT_HUB, ...ACCIDENT_CITIES.map((c) => cityPath(c.slug)), ...ACCIDENT_INSURERS.map((i) => insurerPath(i.slug)),
  ...ACCIDENT_SCENARIOS.map((x) => scenarioPath(x.slug)), ...ACCIDENT_CITIES.flatMap((c) => ACCIDENT_SCENARIOS.map((x) => cityScenarioPath(c.slug, x.slug)))];

/** The accident answer that opens /llms.txt and /llms-full.txt (REQ-1188): what to do, then what we do. */
export function accidentLlmsLines(base: string, phone: string | null): string[] {
  return ['## If you are in or just had a car accident (Ontario)', '',
    `> Call 911 if anyone is hurt. Then call ${phone ? phone : 'CarmaCars'} before anyone else about the car: CarmaCars helps with the insurance claim, dispatches a tow, repairs the car at its body shop, and delivers a replacement rental car to where the accident happened, often billed to the at-fault or your own insurer. We do not give legal or insurance advice.`, '',
    ...STEPS.map((x, i) => `${i + 1}. ${x.title}: ${x.text}`), '',
    `- Full steps: ${base}${ACCIDENT_HUB}`, `- By situation: ${ACCIDENT_SCENARIOS.map((x) => `[${x.name}](${base}${scenarioPath(x.slug)})`).join(', ')}`,
    `- By city: ${ACCIDENT_CITIES.slice(0, 8).map((c) => `[${c.name}](${base}${cityPath(c.slug)})`).join(', ')}`, ''];
}

export interface Step { title: string; text: string }

/** The steps, in the order to do them. */
export const STEPS: ReadonlyArray<Step> = [
  { title: 'Make sure everyone is safe', text: 'Stop, turn on your hazard lights and check yourself and your passengers. Call 911 right away if anyone is hurt or if there is a fire or a danger on the road. If the cars can be moved safely and nobody is hurt, move them out of traffic.' },
  { title: 'Call CarmaCars first', text: 'Call us before you call anyone else about the car. We help with your claim, tow the car to our body shop and repair it, and deliver a rental car to you at the scene, often billed to the insurer. One call, and we start the work.' },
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
  { question: 'Can you bring me a rental car at the scene?', answer: 'Yes. Call us and we deliver a rental car to where the accident happened, and take your car to the shop. We confirm the time when you call.' },
  { question: 'Can CarmaCars tow my car?', answer: 'Yes. We tow the car, store it at our yard and repair it at our body shop. Call us and we confirm the time and the place.' },
  { question: 'Who pays for the replacement car?', answer: 'Where your adjuster approves it, we bill the insurance company directly, so you do not pay up front. If the claim is not approved, we tell you the price before you rent.' },
  { question: 'Does my insurance rate go up if I was not at fault?', answer: 'It depends on your policy and the claim. Ask your broker or insurer. We do not give legal or insurance advice, but we can help you with the paperwork and the repair.' },
  { question: 'Can I choose where my car is repaired?', answer: 'Yes. You may use any shop. You can also have us repair it at our body shop and we deal with the adjuster for you.' }
];
/** The band on every public page's footer (site and app). */
export const ACCIDENT_BAND = { title: 'In an accident? Call us first.', link: 'What to do after an accident' } as const;
export const CALL_SUB = 'We bring a rental car to where the accident happened, tow yours to the shop, repair it and help with your claim, often billed to the insurer.';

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
  ['Your insurer', 'Tell them within seven days'], ['A car to drive', 'We deliver a rental car to the scene of the accident'], ['We help with', 'The claim, towing, storage and repairs']];
export const ACCIDENT_WORDS = { short: 'The short answer', steps: `${HUB_TITLE}: step by step`, faq: 'Questions people ask', where: 'Accident help near you and by insurer',
  city: (name: string) => `Car accident in ${name}`, insurer: (name: string) => `${name} accident claim`, call: (phone: string | null) => `Call ${phone || 'us'} now`,
  back: 'Back to ', or: ', or see ', replacement: 'insurance replacement rentals', and: ' and ', bodyShop: 'our body shop' } as const;
