import 'server-only';
import { fill, getClasses, getFleet, getSettings, getTokensLite as getTokens } from '@/lib/site';
import { chooseText, mergeFaq, writeKit } from '@/features/kit';
import { hubKit } from '@/features/kit/pages';
import { genericPhoto } from '@/features/vehicles/photo';
import { buildDepth } from '@/features/seo/depth';
import { depthCar, getDepthFacts, getPois } from '@/features/seo/depth-data';
import { getArticles } from '@/features/seo/data';
import type { Trail } from '@/features/seo/meta';
import { getServiceFacts } from '@/features/services/data';
import { hubCopy, isAutoService, localFirst, placeLabel } from './copy';
import { getPlaceAltNames, getTerms, hubPath, VERTICAL_ROOT, type Hub } from './data';
import type { Kind } from './PlaceLeadForm';

// One hub page (migration 0095): a place and a term, from real data only. Rentals come first on every page: the
// detailing, body shop and buying pages lead with a rental offer for the same place.
export const ROOT_LABEL = { rental: 'Car rental', sale: 'Buying help', detailing: 'Detailing', bodyshop: 'Body shop' } as const;
// 0121: the mechanical work we arrange (body shop family, lead kind auto_service): its own label, and the rentals for a car in the shop
export const AUTO_LABEL = 'Auto services we arrange';
export const AUTO_RENTALS = ['rental-car-while-car-is-in-the-shop', 'loaner-car', 'car-rental-delivery', 'car-rental'];

export function hubTrail(h: Hub): Trail {
  const root: [string, string] = [isAutoService(h.term) ? AUTO_LABEL : ROOT_LABEL[h.term.vertical], VERTICAL_ROOT[h.term.vertical]];
  const anc = h.ancestors.filter((a) => a.kind !== 'region').slice(-3).map((a) => [a.name, hubPath(h.term.vertical, h.term.slug, a.slug)] as [string, string]);
  return [['Home', '/'], root, ...anc, [placeLabel(h)]];
}

/** A hub page's data and words (the website's HubPage and the app's native page, REQ-844). */
export async function hubData(h: Hub) {
  // 0149: a licensed photo of the kind of page (a road for renting, a car being detailed, a body shop, cars for sale)
  const [t, classes, s, allTerms, photo, svc, altNames] = await Promise.all([getTokens(), getClasses(), getSettings(), getTerms(), genericPhoto(h.term.vertical, h.path), getServiceFacts().catch(() => null), getPlaceAltNames(h.place.slug)]);
  const F = (x: string) => fill(x, t);
  const c = hubCopy(h, { fill: F });
  const labels = Object.fromEntries(classes.map((x) => [x.code, x.label]));
  const where = placeLabel(h);
  const v = h.term.vertical;
  const trail = hubTrail(h);
  const wide = ['country', 'province', 'area', 'region'].includes(h.place.kind);
  const auto = isAutoService(h.term);
  const leadKind = (h.term.lead_kind ?? (v === 'rental' && !h.delivery.in_reach && !wide ? 'place_request' : null)) as Kind | null;
  const showForm = leadKind && (v !== 'rental' || h.term.served === 'request' || (!h.delivery.in_reach && !wide));
  const rentLinks = auto
    ? AUTO_RENTALS.flatMap((slug) => allTerms.filter((x) => x.vertical === 'rental' && x.slug === slug).map((x) => ({ slug: x.slug, title: x.title, path: hubPath('rental', x.slug, h.place.slug) })))
    : h.rental_terms ?? [];
  const related = auto
    ? allTerms.filter((x) => isAutoService(x) && x.slug !== h.term.slug).slice(0, 8).map((x) => ({ slug: x.slug, title: x.title, path: hubPath('bodyshop', x.slug, h.place.slug) }))
    : h.related_terms;
  // the writing kit (docs/changes/2026-10-24-writing-kit.md): text written for this page wins, else the kit's; the
  // template's questions first, then the kit's, none on the mechanical work we arrange (0121)
  const text = chooseText(h.written, writeKit(hubKit(h, where, t, F(h.term.intent_note ?? ''))));
  // release 35 (M): the depth sections, from this page's own data only (src/features/seo/depth.ts)
  const local = !wide && h.place.kind !== 'country';
  const [df, pois, fleet, articles] = await Promise.all([getDepthFacts(), local ? getPois(h.place.lat, h.place.lng) : Promise.resolve([]),
    h.cars.length ? Promise.resolve([]) : getFleet().catch(() => []), getArticles().catch(() => [])]);
  const parent = [...h.ancestors].reverse().find((a) => a.kind === 'city') ?? null;
  const cmp = /^(.+)-alternative$/.exec(h.term.slug) ? { company: h.term.title.replace(/ Alternative.*$/, ''), versus: false } : /-vs-/.test(h.term.slug) ? { company: h.term.title.replace(/^.* vs /, ''), versus: true } : null;
  const depth = buildDepth({ path: h.path, facts: df, cars: h.cars.map(depthCar), lows: h.counts, fallbackCars: fleet.map(depthCar).sort((a, b) => a.dailyCents - b.dailyCents),
    place: { name: h.place.name, label: where, kind: h.place.kind, region: h.place.region, parentCity: parent?.name ?? null, parentPath: parent ? hubPath(v, h.term.slug, parent.slug) : null, km: h.delivery.km, originLabel: h.origin.label, inReach: !!h.delivery.in_reach,
      reachKm: h.delivery.reach_km, deliveryFromCents: h.delivery.fee_from_cents ?? null, airport: wide ? null : h.airport, nearby: h.nearby.map((n) => ({ name: n.name, path: hubPath(v, h.term.slug, n.slug), km: n.km })) },
    brief: true, pois, compare: v === 'rental' && !auto ? cmp : null,
    related: { places: h.nearby.slice(0, 8).map((n) => ({ href: hubPath(v, h.term.slug, n.slug), label: `${h.term.title} in ${n.name}` })),
      cars: (h.cars.length ? h.cars : fleet).slice(0, 6).map((x) => ({ href: x.path, label: `${[x.year, x.make, x.model].filter(Boolean).join(' ')} for rent` })),
      guides: articles.filter((a) => ['airports', 'driving', 'trips', 'drivers'].includes(a.topic ?? '')).slice(0, 4).map((a) => ({ href: a.path, label: a.title })) } });
  const faq = auto ? [] : localFirst(mergeFaq(c.faq, [...depth.faq, ...text.faq], 20), h.place.name);
  const kitLocal = text.sections.some((x) => x.id === 'local');
  const words = {
    carsH: v === 'rental' ? (h.term.slug === 'car-rental' ? 'Cars for rent' : `Cars for ${h.term.phrase}`) : 'Cars to rent meanwhile',
    carsP: `Live prices before ${t.hst} HST, picked up in Toronto or delivered${h.delivery.in_reach || wide ? '' : ' within the Toronto area'}. Each car has its own page, photos and calendar.${h.place.country !== 'CA' ? ' Prices are in Canadian dollars.' : ''}`,
    want: v === 'rental' ? `a car for ${h.term.phrase} in ${where}` : 'the car you need',
    rentH: auto ? 'Your car is in the shop? Keep moving with a rental, delivered.' : v === 'bodyshop' ? 'Your car is in the shop? Get an insurance replacement rental, delivered.' : v === 'detailing' ? 'Need a car while yours is detailed? Rent one, delivered.' : 'Rent it before you buy it.',
    rentP: v === 'bodyshop' && !auto ? 'When your adjuster approves a rental, we can bill your insurance company directly.' : 'Request with no payment, and pay only once we confirm the car and the price.',
    rentBtn: v === 'bodyshop' && !auto ? 'Replacement rentals' : 'Rent a car',
    aroundH: `Around ${h.place.name}`,
    landmarks: h.landmarks.length ? `Places nearby: ${h.landmarks.map((l) => `${l.name} (${l.km} km)`).join(', ')}.` : null,
    airport: h.airport && !wide ? `The nearest airport is ${h.airport.name}${h.airport.iata ? ` (${h.airport.iata})` : ''}, about ${Math.round(h.airport.km)} km away.${h.airport.iata === 'YYZ' || h.airport.iata === 'YTZ' ? ' We meet renters there with the car at the time we confirm.' : ''}` : null,
    moreH: `More for ${where}`,
    allH: `Everything for ${h.place.name}`
  };
  return { words, t, classes, s, allTerms, photo, svc, altNames, F, c, labels, where, v, trail, wide, auto, leadKind, showForm, rentLinks, related, text, local, fleet, depth, faq, kitLocal };
}
