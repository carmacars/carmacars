// The words of a hub page (migration 0095), written from the hub's data only: the place, its distance to us, the
// delivery price within our reach, the nearest airport, the landmarks the sources list, the live cars and the term.
// Nothing is invented: a fact the data does not have is left out. A place far from Toronto is told plainly that we
// serve the Toronto area and has no local branch. Relative imports only (the unit test runs it in Node).
import { money } from '../../lib/format.ts';
import type { Hub } from './data.ts';

export interface HubCopy { title: string; description: string; h1: string; lead: string[]; faq: Array<{ question: string; answer: string }> }
const T = (s: string) => s.replace(/\s+/g, ' ').trim();
const BRAND = 'CarmaCars';

/** "Port Credit, Mississauga", "Buffalo, NY", "Guadalajara, Jalisco", "Ontario". */
export function placeLabel(h: Pick<Hub, 'place' | 'ancestors'>): string {
  const p = h.place;
  if (p.kind === 'country' || p.kind === 'province' || p.kind === 'area') return p.name;
  const parent = [...h.ancestors].reverse().find((a) => a.kind === 'city');
  const region = p.region ? p.region.split('-')[1]! : '';
  if (p.kind === 'neighbourhood' && parent) return `${p.name}, ${parent.name}`;
  if (p.country === 'CA' && region === 'ON') return p.name;
  if (p.country === 'MX') return `${p.name}, ${p.region_name ?? region}`;
  return region ? `${p.name}, ${region}` : p.name;
}

/** 0121: a term for mechanical work CarmaCars does not do, only arranges (a request of the auto_service kind). */
export const isAutoService = (t: { lead_kind?: string | null }) => t.lead_kind === 'auto_service';
const clip = (description: string, usd: string) => { const d = T(description + usd); return d.length <= 170 ? d : T(description).slice(0, 170); };
const isWide = (h: Pick<Hub, 'place'>) => ['country', 'province', 'area', 'region'].includes(h.place.kind);
const kmText = (n: number | null | undefined) => (n === null || n === undefined ? '' : `${Math.round(n).toLocaleString('en-CA')} km`);

// release 28 (B7, "indexing stuck at 172k"): each place page says what is particular to it, from the same data
/** A drive's minutes from a straight-line distance: roads about a third longer, city, suburban or highway speed; to 5. */
export function driveMinutes(km: number): number {
  const road = km * 1.35;
  const speed = km < 12 ? 32 : km < 35 ? 48 : 70;
  return Math.max(10, Math.round(((road / speed) * 60) / 5) * 5);
}
/** A stable choice among phrasings for a page (the same page always reads the same; neighbours read differently). */
export function variant(key: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) % n;
}
const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** Up to three real cars of the page with their daily price, cheapest first ("the 2024 Toyota Corolla from $49 a day"). */
function carLine(h: Hub): string[] {
  return [...h.cars].filter((c) => !c.is_sample && c.daily_rate_cents > 0).sort((a, b) => a.daily_rate_cents - b.daily_rate_cents).slice(0, 3)
    .map((c) => `the ${[c.year, c.make, c.model].filter(Boolean).join(' ')} from ${money(c.daily_rate_cents)} a day`);
}

export function hubCopy(h: Hub, t: { fill: (s: string) => string }): HubCopy {
  const where = placeLabel(h);
  const term = h.term;
  const near = h.delivery.in_reach && !isWide(h);
  const from = h.origin.label === 'our location' ? 'our location in Toronto' : 'central Toronto';
  const fee = h.delivery.fee_from_cents ? money(h.delivery.fee_from_cents) : null;
  const cars = h.counts.car_count ?? h.cars.length;
  const cheapest = h.counts.min_daily_cents ? money(h.counts.min_daily_cents) : null;
  const usd = h.place.country !== 'CA' ? ' Prices are in Canadian dollars.' : '';
  const note = term.intent_note ? t.fill(term.intent_note) : '';

  // the title: the term and the place first, the brand when it fits in 70 characters
  const head = `${term.title} in ${where}`;
  const title = (`${head} | ${BRAND}`.length <= 70 ? `${head} | ${BRAND}` : head).slice(0, 70);
  const h1 = `${term.title} in ${where}`;

  let description: string;
  const lead: string[] = [];
  if (term.vertical === 'rental') {
    const stock = cars > 0 ? `${cheapest ? `from ${cheapest} a day` : 'live prices'}` : 'cars listed as they join the fleet';
    if (term.served === 'request') {
      description = `${term.title} in ${where}: ${note || 'arranged on request.'} Send the details and a person replies.`;
      lead.push(note, `Tell us the date, the trip and how many people, and we will reply with what we can arrange in ${where}.`);
    } else if (near || isWide(h)) {
      description = `${term.title} in ${where}, ${stock}. ${fee ? `Delivered from ${fee}` : 'Delivered to your door'} or picked up in Toronto. Request with no payment up front.`;
      if (isWide(h)) lead.push(`${BRAND} rents cars from our location in Toronto and delivers across the Toronto area. Pick a place below, or see the cars.`);
      else {
        const km = kmText(h.delivery.km);
        const mins = h.delivery.km !== null ? driveMinutes(h.delivery.km) : null;
        const feeLine = fee ? `Delivery starts at ${fee} each way, priced in your offer.` : 'Each car shows its delivery fee on its page.';
        const intro = [
          `${BRAND} brings rental cars to ${where}, about ${km} from ${from}. ${feeLine} You can also pick the car up from us at no charge.`,
          `Need a car in ${where}? We drive it to you: ${where} is about ${km} from ${from}${mins ? `, roughly ${mins} minutes by road` : ''}. ${feeLine} Picking it up from us costs nothing.`,
          `From ${from} to ${where} is about ${km}${mins ? ` (around ${mins} minutes' drive)` : ''}, well inside the area ${BRAND} delivers to. ${feeLine} Or collect the car from us, free.`
        ];
        lead.push(intro[variant(`${h.place.slug}|${term.slug}`, intro.length)]!);
        const marks = h.landmarks.slice(0, 3).map((l) => l.name);
        const close = h.nearby.slice(0, 3).map((x) => x.name);
        if (marks.length || close.length) lead.push(`${marks.length ? `We deliver near ${listWords(marks)}` : `We deliver across ${where}`}${close.length ? `, and to ${listWords(close)} close by` : ''}: give the address in your request, a hotel, a home or an office.`);
        const cars = carLine(h);
        if (cars.length) lead.push(`On the site now: ${listWords(cars)}. Every car shows its own calendar, deposit and delivery fee.`);
      }
      if (note) lead.push(note);
    } else {
      description = `${term.title} for ${where}: ${BRAND} serves the Toronto area, about ${kmText(h.delivery.km)} away. Tell us what you need in ${where} and a person replies.`;
      lead.push(`${BRAND} rents cars from Toronto, about ${kmText(h.delivery.km)} from ${where}, and delivers within ${kmText(h.delivery.reach_km)} of ${from}.`,
        `Travelling from Toronto? Rent with us before you leave and drive to ${where}. Need the car in ${where} itself? Send a request with your dates and a person replies with what we can arrange.`);
    }
  } else if (term.vertical === 'sale') {
    description = `${term.title} in ${where}? Rent the model from ${BRAND} first, a real test drive for a day or a week, and tell us what you need: we help you find it.`;
    lead.push(note, `${/\brent/i.test(note) ? '' : 'Renting the car you are thinking of buying, for a day or a week, is a real test drive on your own roads.'}${near ? ` We deliver rental cars to ${where}.` : ''}`);
  } else if (isAutoService(term)) {
    // 0121: mechanical work we arrange, never ours: a request, a trusted shop, and a rental while the car is in
    if (near || isWide(h)) {
      description = `${term.title} in ${where}: request it and we arrange it with a trusted shop or connect you with one, and keep you moving with a rental car while yours is in.`;
      lead.push(note, `${BRAND} arranges this work with a trusted shop or connects you with one. Send a request and a person replies, and we can deliver a rental car to you while yours is in.`);
    } else {
      description = `${term.title} for ${where}: ${BRAND} arranges it with a trusted shop from the Toronto area, about ${kmText(h.delivery.km)} away. Send a request and a person replies.`;
      lead.push(`${BRAND} works from Toronto, about ${kmText(h.delivery.km)} from ${where}, and arranges this work with trusted shops.`,
        `${note} Need it in ${where}? Send a request and a person replies with the shops we know there.`);
    }
  } else {
    const what = h.service ? h.service.name.toLowerCase() : term.phrase;
    const price = h.service?.from_price_cents ? `from ${money(h.service.from_price_cents)}` : 'price on request';
    const label = term.vertical === 'bodyshop' ? 'body shop' : 'detailing';
    if (near || isWide(h)) {
      description = `${term.title} in ${where} by ${BRAND}: ${what}, ${price}. Need a car while yours is with us? Rent one, delivered.`;
      lead.push(`${note} ${BRAND} does ${what} for cars in ${where}${h.delivery.km !== null && !isWide(h) ? `, about ${kmText(h.delivery.km)} from ${from}` : ''}. Send a request and a person replies with a price and a time.`);
    } else {
      description = `${term.title} for ${where}: ${BRAND}'s ${label} work is in the Toronto area, about ${kmText(h.delivery.km)} away. Send a request and a person replies.`;
      lead.push(`${BRAND}'s ${label} work is done in Toronto, about ${kmText(h.delivery.km)} from ${where}.`, `${note} Bring the car to Toronto, or send a request and a person replies with the options.`);
    }
  }

  // questions answered from the data (none on the mechanical work we arrange: those pages carry no questions)
  const faq: Array<{ question: string; answer: string }> = [];
  if (isAutoService(term)) return { title: T(title), description: clip(description, usd), h1: T(h1), lead: lead.map(T).filter(Boolean), faq };
  if (!isWide(h)) {
    faq.push({ question: `Where is ${BRAND} located?`, answer: `${BRAND} is in Toronto${near ? `, and we deliver to ${where}` : `, about ${kmText(h.delivery.km)} from ${where}`}.` });
    if (h.delivery.km !== null) faq.push({ question: `How far is ${where} from ${BRAND}?`, answer: `About ${kmText(h.delivery.km)} in a straight line from ${from}, roughly ${driveMinutes(h.delivery.km)} minutes by car.` });
  }
  if (term.vertical === 'rental' && term.served === 'yes') {
    faq.push(near
      ? { question: `Can you deliver a rental car to ${where}?`, answer: fee ? `Yes, from ${fee} each way; your offer has the exact fee for your address.` : `Yes. Each car's page shows its delivery fee.` }
      : isWide(h) ? { question: `Where do you deliver?`, answer: `To addresses within about ${kmText(h.delivery.reach_km)} of ${from}, including Toronto Pearson and Billy Bishop airports.` }
      : { question: `How do I rent a car for ${where}?`, answer: `Pick the car up in Toronto and drive to ${where}, or send a request for delivery: we deliver within ${kmText(h.delivery.reach_km)} of ${from} and reply on anything further.` });
    faq.push({ question: `Do I pay when I send a request?`, answer: `No. The request is free and does not hold the car. You pay only after we confirm the car and the price and you approve the offer.` });
    if (h.landmarks.length && near) faq.push({ question: `Can you deliver near ${h.landmarks[0]!.name}?`, answer: `Yes. ${h.landmarks[0]!.name} is about ${h.landmarks[0]!.km} km from the centre of ${where}.` });
  }
  if (h.airport && !isWide(h)) faq.push({ question: `What is the nearest airport to ${where}?`, answer: `${h.airport.name}${h.airport.iata ? ` (${h.airport.iata})` : ''}, about ${kmText(h.airport.km)} away.` });
  if (term.vertical === 'sale') faq.push({ question: `What does ${BRAND} do?`, answer: `${BRAND} rents cars and does detailing and body work. Rent the model you are thinking of buying for a day or a week first, a real test drive on your own roads.` });
  if (term.vertical === 'detailing' || term.vertical === 'bodyshop') {
    faq.push({ question: `How much does ${term.phrase} cost?`, answer: h.service?.from_price_cents ? `From ${money(h.service.from_price_cents)}. Send a request for a price for your car.` : `It depends on the car and the work. Send a request and we reply with a price.` });
    faq.push({ question: `Can I have a car while mine is in the shop?`, answer: term.vertical === 'bodyshop' ? `Yes. Rent a car delivered to you; after a collision your insurer may pay for a replacement rental when your adjuster approves it.` : `Yes. Rent one of our cars, delivered to your door, for as long as the work takes.` });
  }
  for (const q of term.faq ?? []) faq.push({ question: t.fill(q.question), answer: t.fill(q.answer) });
  return { title: T(title), description: clip(description, usd), h1: T(h1), lead: lead.map(T).filter(Boolean), faq: faq.slice(0, 8) };
}

/** REQ-1045: a place page's questions, at most five. First those whose answer names something of the place itself (a
 *  landmark, a station, a hotel, a car park). Those the page's own figures answer (how far, what delivery costs, the nearest
 *  airport, the 407) come in only when the place has fewer than three (`least`), and one that every page could ask only when
 *  there are still fewer than three. Where we are is in the page's business block. */
const SHOWN = /^(how far is|what does delivery to|what is the nearest airport|can i drive a rental car on the 407)/i;
export function localFirst<T extends { question: string; answer: string }>(faq: T[], place: string, max = 5, least = 3): T[] {
  const own = faq.filter((q) => `${q.question} ${q.answer}`.includes(place) && !/^where is .+ located/i.test(q.question));
  const named = own.filter((q) => !SHOWN.test(q.question));
  const pick = [...named, ...own.filter((q) => SHOWN.test(q.question)).slice(0, Math.max(0, least - named.length))].slice(0, max);
  return pick.length >= least ? pick : [...pick, ...faq.filter((q) => !`${q.question} ${q.answer}`.includes(place)).slice(0, 1)];
}
