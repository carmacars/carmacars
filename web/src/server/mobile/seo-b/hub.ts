import 'server-only';
import type { PageBlock, PageDoc } from '@/features/mobile-api/contract';
import { fill, getFleet, getTokensLite as getTokens } from '@/lib/site';
import { money } from '@/lib/format';
import type { Vertical } from '@/features/places/data';
import { depth, promo, readyCars, siteReviews, stockPhoto, TRUST_RENT, TRUST_REQUEST } from './kit';
import { placeForm, type PlaceKind } from './forms';

// REQ-844 slice 1, pages B: one place and term page (features/places/HubPage.tsx) of the detailing, body shop and buying
// families as blocks, from the same reads and the same words. The page's redirects (a synonym, the base rental term)
// follow the web route (features/places/route.tsx): the app opens the page the site would send to.

const ROOT_LABEL = { rental: 'Car rental', sale: 'Buying help', detailing: 'Detailing', bodyshop: 'Body shop' } as const;
const AUTO_LABEL = 'Auto services we arrange';
const AUTO_RENTALS = ['rental-car-while-car-is-in-the-shop', 'loaner-car', 'car-rental-delivery', 'car-rental'];

export async function hubPage(vertical: Exclude<Vertical, 'rental'>, term: string, place: string): Promise<PageDoc | null> {
  const P = await import('@/features/places/data');
  const h = await P.getHub(vertical, term, place).catch(() => null);
  if (!h) return null;
  if (h.redirect) { const { seoPageB } = await import('../content-seo-b'); return seoPageB(h.redirect.split(/[?#]/)[0]!); }
  const [{ hubCopy, isAutoService, placeLabel }, { alsoSearched }, kit, { hubKit }, { genericPhoto }, { buildDepth }, DD, { getArticles }, { getServiceFacts }] = await Promise.all([
    import('@/features/places/copy'), import('@/features/places/synonyms'), import('@/features/kit'), import('@/features/kit/pages'), import('@/features/vehicles/photo'),
    import('@/features/seo/depth'), import('@/features/seo/depth-data'), import('@/features/seo/data'), import('@/features/services/data')]);
  const [t, allTerms, photo, svc, altNames] = await Promise.all([getTokens(), P.getTerms(), genericPhoto(h.term.vertical, h.path), getServiceFacts().catch(() => null), P.getPlaceAltNames(h.place.slug)]);
  const F = (x: string) => fill(x, t);
  const c = hubCopy(h, { fill: F });
  const where = placeLabel(h);
  const v = h.term.vertical;
  const wide = ['country', 'province', 'area', 'region'].includes(h.place.kind);
  const auto = isAutoService(h.term);
  const leadKind = (h.term.lead_kind ?? null) as PlaceKind | null;
  const showForm = !!leadKind;
  const rentLinks = auto
    ? AUTO_RENTALS.flatMap((slug) => allTerms.filter((x) => x.vertical === 'rental' && x.slug === slug).map((x) => ({ slug: x.slug, title: x.title, path: P.hubPath('rental', x.slug, h.place.slug) })))
    : h.rental_terms ?? [];
  const related = auto
    ? allTerms.filter((x) => isAutoService(x) && x.slug !== h.term.slug).slice(0, 8).map((x) => ({ slug: x.slug, title: x.title, path: P.hubPath('bodyshop', x.slug, h.place.slug) }))
    : h.related_terms;
  const text = kit.chooseText(h.written, kit.writeKit(hubKit(h, where, t, F(h.term.intent_note ?? ''))));
  const local = !wide && h.place.kind !== 'country';
  const [df, pois, fleet, articles] = await Promise.all([DD.getDepthFacts(), local ? DD.getPois(h.place.lat, h.place.lng) : Promise.resolve([]), h.cars.length ? Promise.resolve([]) : getFleet().catch(() => []), getArticles().catch(() => [])]);
  const parentCity = [...h.ancestors].reverse().find((a) => a.kind === 'city')?.name ?? null;
  const d = buildDepth({ path: h.path, facts: df, cars: h.cars.map(DD.depthCar), fallbackCars: fleet.map(DD.depthCar).sort((a, b) => a.dailyCents - b.dailyCents),
    place: { name: h.place.name, label: where, kind: h.place.kind, region: h.place.region, parentCity, km: h.delivery.km, originLabel: h.origin.label, inReach: !!h.delivery.in_reach,
      reachKm: h.delivery.reach_km, deliveryFromCents: h.delivery.fee_from_cents ?? null, airport: wide ? null : h.airport, nearby: h.nearby.map((n) => ({ name: n.name, path: P.hubPath(v, h.term.slug, n.slug), km: n.km })) },
    pois, compare: null,
    related: { places: h.nearby.slice(0, 8).map((n) => ({ href: P.hubPath(v, h.term.slug, n.slug), label: `${h.term.title} in ${n.name}` })),
      cars: (h.cars.length ? h.cars : fleet).slice(0, 6).map((x) => ({ href: x.path, label: `${[x.year, x.make, x.model].filter(Boolean).join(' ')} for rent` })),
      guides: articles.filter((a) => ['airports', 'driving', 'trips', 'drivers'].includes(a.topic ?? '')).slice(0, 4).map((a) => ({ href: a.path, label: a.title })) } });
  const faq = auto ? [] : kit.mergeFaq(c.faq, [...d.faq, ...text.faq], 14);
  const kitLocal = text.sections.some((x) => x.id === 'local');
  const facts: Array<[string, string]> = [
    ...(!wide && h.delivery.km !== null ? [[`From ${h.origin.label === 'our location' ? 'us' : 'central Toronto'}`, `${Math.round(h.delivery.km)} km`] as [string, string]] : []),
    ...(!wide ? [['Delivery', h.delivery.in_reach ? (h.delivery.fee_from_cents ? `from ${money(h.delivery.fee_from_cents)}` : 'Yes') : 'Toronto area only'] as [string, string]] : []),
    ...(h.airport && !wide ? [['Nearest airport', `${h.airport.iata ?? h.airport.name}, ${Math.round(h.airport.km)} km`] as [string, string]] : []),
    ...(h.service ? [['Price', h.service.from_price_cents ? `from ${money(h.service.from_price_cents)}` : 'On request'] as [string, string]] : [])];
  const src = h.place.sources;
  const also = alsoSearched(h.term.synonyms);
  return { page: h.path.slice(1), title: c.h1, h1: c.h1, lead: c.lead.join('\n\n'), hero: stockPhoto(photo, photo?.alt ?? c.h1), dark: true, blocks: [
    ...(altNames.length ? [{ t: 'p', tone: 'small', text: `Also known as ${altNames.join(', ')}.` } as PageBlock] : []),
    ...(also ? [{ t: 'p', tone: 'small', text: also } as PageBlock] : []),
    ...(h.operating?.length ? [{ t: 'links', title: 'We operate in', chips: true, items: h.operating.map((x) => ({ label: x.name, to: P.hubPath(v, h.term.slug, x.slug) })) } as PageBlock] : []),
    ...(h.disclaimer ? [{ t: 'p', tone: 'small', text: h.disclaimer } as PageBlock] : []),
    { t: 'b-buttons', items: [{ label: auto ? 'Rent a car meanwhile' : v === 'bodyshop' ? 'Rent a replacement car' : 'Rent a car', to: rentLinks[0]?.path ?? '/cars' }] },
    ...(facts.length ? [{ t: 'facts', rows: facts, dark: true } as PageBlock] : []),
    { t: 'cta', tone: 'red', title: auto ? 'Your car is in the shop? Keep moving with a rental, delivered.' : v === 'bodyshop' ? 'Your car is in the shop? Get an insurance replacement rental, delivered.' : v === 'detailing' ? 'Need a car while yours is detailed? Rent one, delivered.' : 'Rent it before you buy it.',
      body: v === 'bodyshop' && !auto ? 'When your adjuster approves a rental, we can bill your insurance company directly.' : 'Request with no payment, and pay only once we confirm the car and the price.',
      label: v === 'bodyshop' && !auto ? 'Replacement rentals' : 'Rent a car', to: rentLinks[0]?.path ?? '/cars' },
    { t: 'p', tone: 'small', text: `Live prices before ${t.hst} HST, picked up in Toronto or delivered${h.delivery.in_reach || wide ? '' : ' within the Toronto area'}. Each car has its own page, photos and calendar.${h.place.country !== 'CA' ? ' Prices are in Canadian dollars.' : ''}` },
    ...(h.cars.length ? [{ t: 'cars', title: 'Cars to rent meanwhile', limit: 12 } as PageBlock] : readyCars('Cars to rent meanwhile', 'the car you need')),
    { t: 'links', items: [{ label: 'See every car', to: '/cars' }] },
    { t: 'b-trust', items: v === 'sale' ? TRUST_RENT : TRUST_REQUEST },
    ...(showForm && leadKind ? [{ t: 'b-form', form: placeForm(leadKind, { place: where, term: h.term.slug, services: h.service ? [h.service.name] : auto ? [h.term.title] : [] }) } as PageBlock] : []),
    ...(auto ? [] : depth(d)),
    ...text.sections.flatMap((x): PageBlock[] => [{ t: 'h', text: x.heading }, ...x.paras.map((p): PageBlock => ({ t: 'p', text: p }))]),
    ...await siteReviews(),
    ...(!kitLocal && (h.landmarks.length || (h.airport && !wide)) ? [{ t: 'h', text: `Around ${h.place.name}` } as PageBlock,
      ...(h.landmarks.length ? [{ t: 'p', text: `Places nearby: ${h.landmarks.map((l) => `${l.name} (${l.km} km)`).join(', ')}.` } as PageBlock] : []),
      ...(h.airport && !wide ? [{ t: 'p', text: `The nearest airport is ${h.airport.name}${h.airport.iata ? ` (${h.airport.iata})` : ''}, about ${Math.round(h.airport.km)} km away.${h.airport.iata === 'YYZ' || h.airport.iata === 'YTZ' ? ' We meet renters there with the car at the time we confirm.' : ''}` } as PageBlock] : [])] : []),
    ...(faq.length ? [{ t: 'faq', title: 'Questions', items: faq } as PageBlock] : []),
    { t: 'h', text: `More for ${where}` },
    ...((h.children.length || h.gta_members?.length) ? [{ t: 'links', items: [...(h.gta_members ?? []), ...h.children].slice(0, 30).map((x) => ({ label: `${h.term.title} in ${x.name}`, to: P.hubPath(v, h.term.slug, x.slug) })) } as PageBlock] : []),
    ...(h.nearby.length ? [{ t: 'links', items: h.nearby.map((x) => ({ label: `${h.term.title} in ${x.name}`, to: P.hubPath(v, h.term.slug, x.slug) })) } as PageBlock] : []),
    { t: 'links', items: [...[...rentLinks, ...related].slice(0, 12).map((x) => ({ label: `${x.title} in ${h.place.name}`, to: x.path })),
      ...(h.term.landing_path ? [{ label: `${h.term.title} in Toronto`, to: h.term.landing_path }] : []),
      ...(h.place.region === 'CA-ON' && h.delivery.in_reach && !wide ? [{ label: `GPS tracker and kill switch install in ${h.place.name}`, to: `/trackers/install/${h.place.slug}` }] : []),
      ...(allTerms.some((x) => x.vertical === 'rental' && x.slug === 'chauffeur-service') ? [{ label: `Chauffeur service in ${h.place.name}`, to: P.hubPath('rental', 'chauffeur-service', h.place.slug) }] : []),
      { label: `List your car and earn in ${h.place.name}`, to: '/list-your-car/apply' },
      ...(svc?.trackerOn && !(h.place.region === 'CA-ON' && h.delivery.in_reach && !wide) ? [{ label: 'GPS tracker and kill switch', to: '/trackers#waitlist' }] : [])] },
    { t: 'h', text: `Everything for ${h.place.name}` },
    ...(['rental', 'detailing', 'bodyshop', 'auto', 'sale'] as const).flatMap((g): PageBlock[] => {
      const vv: Vertical = g === 'auto' ? 'bodyshop' : g;
      const list = allTerms.filter((x) => x.vertical === vv && (g === 'auto') === isAutoService(x) && !(vv === v && x.slug === h.term.slug));
      return list.length ? [{ t: 'links', title: g === 'auto' ? AUTO_LABEL : ROOT_LABEL[g], items: list.map((x) => ({ label: x.title, to: P.hubPath(vv, x.slug, h.place.slug) })) }] : [];
    }),
    { t: 'p', tone: 'small', text: `Place data: ${src.osm ? 'GeoNames (CC BY 4.0) and © OpenStreetMap contributors (ODbL)' : 'GeoNames (CC BY 4.0)'}${src.census ? ', US Census Bureau' : ''}.` },
    { t: 'links', items: [{ label: 'Sources and licences', to: '/place-data' }] },
    ...await promo(v === 'detailing' ? 'detailing' : v === 'bodyshop' ? 'bodyshop' : null, h.path)
  ] };
}
