import 'server-only';
import { getBusinessFacts } from './business-data';
import { getArticles, getSeoLinks, type SeoPage } from './data';
import { buildDepth } from './depth';
import { depthCar, getDepthFacts, getPois } from './depth-data';
import { hubAnswerLead } from './landing-ld';
import type { PriceCard } from './kit/Kit';
import type { Trail } from './meta';
import { localFirst } from '@/features/places/copy';
import { getHub, getTerms, hubPath, placesKnown } from '@/features/places/data';
import { fit } from '@/features/vehicles/content';
import { money } from '@/lib/format';
import { fill, getClasses, getFleet, getSettings, getTokens } from '@/lib/site';

// A landing page's data and words (/car-rental/<slug>, migration 0061), for the website's page and the app's native page
// (REQ-844, web/src/server/mobile/content-seo-a.ts): the place links, the depth sections, the questions, the price cards and
// the sentences around them.

/** 1100: a page whose copy is not written yet still renders (every active page is indexed), from its name. */
export function withCopy(p: SeoPage): SeoPage {
  const c = (p.copy ?? {}) as Partial<SeoPage['copy']>;
  const h1 = c.h1 || (p.kind === 'location' ? `Car rental in ${p.name}` : p.name);
  return { ...p, copy: { seo_title: c.seo_title || `${h1} | {{brand}}`, meta_description: c.meta_description || `${h1} with {{brand}}: live cars and prices, delivery or pickup in Toronto. Request with no payment up front.`,
    h1, intro: c.intro ?? '', sections: c.sections ?? [], faq: c.faq ?? [] } };
}
/** REQ-1045 (Dec 25): the title of a place or a kind of car names its lowest live daily rate, when it fits.
 *  Pages about a fee, a rule or a longer rental keep theirs: a bare day rate would mislead there (under 25 adds a daily fee). */
const PRICED = new Set(['convertible', 'economy', 'electric', 'exotic', 'luxury', 'minivan', 'suv']);
export function pricedTitle(p: Pick<SeoPage, 'kind' | 'slug' | 'min_daily_cents'>, title: string): string {
  if (p.min_daily_cents === null || (p.kind !== 'location' && !PRICED.has(p.slug)) || title.includes('$')) return title;
  const [name = '', ...brand] = title.split(' | ');
  // "Delivered" goes: beside the day rate it would read as delivery included (the description says delivery)
  const priced = `${name.replace(/, Delivered$/, '')} from ${money(p.min_daily_cents)} a day`;
  return fit([[priced, ...brand].join(' | '), priced, title], (x) => x, 65);
}
export async function landingData(p: SeoPage) {
  const [s, t, classes, articles, bf, terms] = await Promise.all([getSettings(), getTokens(), getClasses(), getArticles(), getBusinessFacts(), getTerms().catch(() => [])]);
  // the place pages of this landing page: the ways to rent here (a place), or this way of renting in the cities (a use)
  const rentTerms = terms.filter((x) => x.vertical === 'rental' && x.slug !== 'car-rental');
  const myTerm = p.kind === 'use' ? rentTerms.find((x) => x.landing_slug === p.slug) : undefined;
  const citySlugs = p.kind === 'location' ? [p.slug] : (await getSeoLinks().catch(() => [])).filter((l) => l.kind === 'location' && l.slug !== 'toronto' && !/airport|station/.test(l.slug)).map((l) => l.slug);
  const known = new Set(myTerm || p.kind === 'location' ? await placesKnown(citySlugs).catch(() => []) : []);
  const cityLinks = (await getSeoLinks().catch(() => [])).filter((l) => known.has(l.slug) && l.slug !== p.slug);
  const placeLinks = p.kind === 'location'
    ? !known.has(p.slug) ? [] : rentTerms.filter((x) => x.landing_slug && x.landing_slug !== 'toronto').slice(0, 10).map((x) => ({ href: hubPath('rental', x.slug, p.slug), label: `${x.title} in ${p.name.replace(/ \(.*\)$/, '')}` }))
    : myTerm ? cityLinks.slice(0, 10).map((c) => ({ href: hubPath('rental', myTerm.slug, c.slug), label: `${myTerm.title} in ${c.name}` })) : [];
  const F = (x: string) => fill(x, t);
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  const trail: Trail = [['Home', '/'], ['Car rental', '/car-rental'], [p.name]];
  const reading = articles.filter((a) => (p.kind === 'location' ? ['airports', 'driving', 'trips'] : ['pricing', 'drivers', 'insurance', 'driving']).includes(a.topic ?? '')).slice(0, 3);
  // release 35 (M): the depth sections, from this page's own data (src/features/seo/depth.ts)
  const [df, fleet] = await Promise.all([getDepthFacts(), p.cars.length ? Promise.resolve([]) : getFleet().catch(() => [])]);
  const town = p.name.replace(/ \(.*\)$/, '');
  // what is really there: the stops, parking and hotels near the town, its landmarks and its nearest airport (REQ-1045)
  const hub = p.kind === 'location' && known.has(p.slug) ? await getHub('rental', 'car-rental', p.slug).catch(() => null) : null;
  const pois = hub?.place ? await getPois(hub.place.lat, hub.place.lng) : [];
  const depth = buildDepth({ path: p.path, facts: df, cars: p.cars.map(depthCar), lows: p, fallbackCars: fleet.map(depthCar).sort((a, b) => a.dailyCents - b.dailyCents),
    place: p.kind === 'location' ? { name: town, label: town, kind: 'city', region: 'CA-ON', km: p.distance_km, originLabel: 'our location', inReach: true, reachKm: 0,
      deliveryFromCents: p.min_delivery_cents, airport: hub?.airport ?? null, nearby: p.nearby.map((n) => ({ name: n.name, path: n.path })) } : null,
    brief: true, pois,
    related: { places: [...placeLinks, ...cityLinks.slice(0, 6).map((c) => ({ href: c.path, label: c.kind === 'location' ? `Car rental in ${c.name}` : c.name }))].slice(0, 12),
      cars: (p.cars.length ? p.cars : fleet).slice(0, 6).map((x) => ({ href: x.path, label: `${[x.year, x.make, x.model].filter(Boolean).join(' ')} for rent` })),
      guides: reading.map((a) => ({ href: a.path, label: a.title })) } });
  const own = p.copy.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const seen = new Set(own.map((q) => q.question.toLowerCase()));
  const more = depth.faq.filter((q) => !seen.has(q.question.toLowerCase()));
  const faq = [...own, ...(p.kind === 'location' ? localFirst(more, town, 5, Math.max(0, 3 - own.length)) : more)];
  // r48: the price cards (the lowest live rate of the cars on the page, by length) and the add-ons this page is about
  const prices: PriceCard[] = [
    ...(p.min_daily_cents !== null ? [{ forWhom: 'By the day', amount: money(p.min_daily_cents), per: 'a day, from', points: [`Deposit ${t.depMin} to ${t.depMax}`] }] : []),
    ...(p.min_weekly_cents !== null ? [{ forWhom: `By the week (${t.weekFrom} days or more)`, amount: money(p.min_weekly_cents), per: 'a week, from', best: true, tag: 'Most booked', points: ['Applies by itself'] }] : []),
    ...(p.min_monthly_cents !== null ? [{ forWhom: `${t.monthDays} days`, amount: money(p.min_monthly_cents), per: 'from', points: ['Applies by itself'] }] : [])];
  const addonCodes = Array.isArray(p.facts?.addons) ? (p.facts.addons as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const where = p.name.replace(/ \(.*\)$/, '');
  const answerLead = hubAnswerLead({ h1: F(p.copy.h1), brand: s.brand_name, where: p.kind === 'location' ? where : null, carCount: p.car_count, minDailyCents: p.min_daily_cents,
    deliveryFromCents: p.min_delivery_cents, km: null });
  const answerRows: Array<[string, string]> = [];
  const carsH = p.kind === 'location' ? `Cars for ${where}` : 'Cars for this';
  const carsP = `Live prices before ${t.hst} HST. Each car has its own page, photos and calendar.${p.distance_km ? ` About ${p.distance_km} km from our location in a straight line.` : ''}`;
  const want = `a car for ${where.toLowerCase()}`;
  const sectionsH = p.kind === 'location' ? `Renting in ${town}` : 'How it works';
  const hereH = p.kind === 'location' ? `More ways to rent in ${where}` : `${myTerm?.title ?? p.name} near Toronto`;
  const moreH = p.kind === 'location' ? 'Nearby' : 'More ways to rent';
  const facts: Array<[string, string]> = [...(p.min_daily_cents !== null ? [['From', `${money(p.min_daily_cents)} a day`] as [string, string]] : []),
    ...(p.min_weekly_cents !== null ? [['Weekly from', money(p.min_weekly_cents)] as [string, string]] : []),
    ...(p.min_monthly_cents !== null ? [[F('{{monthDays}} days from'), money(p.min_monthly_cents)] as [string, string]] : []),
    ...(p.min_delivery_cents !== null ? [[p.airport ? 'Airport delivery from' : 'Delivery from', `${money(p.min_delivery_cents)}${p.delivery_per_km_cents > 0 ? ' plus distance' : ''}${p.airport?.surcharge_cents ? ` plus ${money(p.airport.surcharge_cents)}` : ''}`] as [string, string]] : [])];
  return { s, t, bf, myTerm, placeLinks, cityLinks, F, labels, trail, reading, fleet, town, depth, faq, prices, addonCodes, answerLead, answerRows, carsH, carsP, want, sectionsH, hereH, moreH, facts };
}
