import 'server-only';
import type { PageBlock, PageDoc } from '@/features/mobile-api/contract';
import { SEO_WORDS as W, CAR_RENTAL_HUB, COMPARE, MAKES, PLACES } from '@/features/site-pages/seo-copy';
import { getSeoPage, getSeoPages, paras } from '@/features/seo/data';
import { getEntityFacts } from '@/features/seo/facts';
import { keyFacts, summary } from '@/features/seo/llms';
import type { Trail } from '@/features/seo/meta';
import { hubAnswerLead } from '@/features/seo/landing-ld';
import { getPlaceRoots, hubPath, type Hub, type Vertical } from '@/features/places/data';
import { isAutoService } from '@/features/places/copy';
import { alsoSearched } from '@/features/places/synonyms';
import { rpc } from '@/lib/db/repo';
import { placeForm } from './seo-b/forms';
import { money } from '@/lib/format';
import { fill, getClasses, getFleet, getSettings, getTokens } from '@/lib/site';
import { answer, board, business, ctaBand, faqBlock, kitCards, linksBlock, ownCars, readyCars, reviews, services, shellBlocks, sticky, trust } from './content-seo-a-parts';
import { promo } from './seo-b/kit';

// REQ-844 slice 1, group A: the search page families of the site by path, as blocks for the app, from the same loaders and
// words as the web pages (app/car-rental, app/makes, app/places, app/events, app/compare, app/rent, app/[lang], app/t and
// app/cars/[slug]/[...rest]). Each family is built from its generator, never per page: a place, an event, a language or a
// vehicle address is read on demand like the website reads it. A path this file does not build answers null.

type Built = Omit<PageDoc, 'page'> | null;
/** REQ-1144: the site hero's two buttons (KitCta on a place or landing page). */
const heroActions = (): NonNullable<PageDoc['actions']> => [{ label: 'See the cars', to: '#cars', primary: true }, { label: 'How it works', to: '/how-it-works' }];
/** What a page's loader threw: the website's 404 (notFound) or 301 (permanentRedirect), read from the error's digest. */
function thrown(e: unknown): { redirect: string } | 'not_found' | null {
  const d = typeof e === 'object' && e !== null && 'digest' in e && typeof (e as { digest: unknown }).digest === 'string' ? (e as { digest: string }).digest : '';
  if (d.startsWith('NEXT_REDIRECT;')) return { redirect: d.split(';').slice(2, -2).join(';') };
  if (d.startsWith('NEXT_HTTP_ERROR_FALLBACK;404')) return 'not_found';
  return null;
}
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const head = (trail: Trail) => (trail.length > 2 ? trail[trail.length - 2]![0] : undefined);

export async function seoPageA(path: string, hops = 0): Promise<PageDoc | null> {
  return caught(path, hops, () => build(path.split('/').filter(Boolean)));
}
/** /buy below a make (app/buy/[[...seg]]): content-seo-b.ts sends here the /buy paths that are not sale hubs. */
export async function buyVehiclePage(path: string, hops = 0): Promise<PageDoc | null> {
  const seg = path.split('/').filter(Boolean).slice(1);
  if (!seg.length || !seg.every((s) => s.length <= 80)) return null;
  return caught(path, hops, async () => (await import('./content-seo-a-vehicles')).vehiclePage('buy', seg));
}
/** A page built as the website builds it, with its 404 as null and its 301 as the page it moved to. */
async function caught(path: string, hops: number, run: () => Promise<Built>): Promise<PageDoc | null> {
  let built: Built;
  try {
    built = await run();
  } catch (e) {
    const t = thrown(e);
    if (t === 'not_found') return null;
    if (!t) throw e;
    // a 301: the page it moved to, when the app builds that one too; else the way to it
    const to = t.redirect.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
    const next = hops < 3 ? await (to.startsWith('/buy/') ? buyVehiclePage(to, hops + 1) : seoPageA(to, hops + 1)) : null;
    return next ?? { page: path.slice(1), title: 'CarmaCars', h1: 'This page moved', blocks: [{ t: 'cta', label: 'Open it', to: t.redirect }] };
  }
  return built ? { page: path.slice(1), ...built } : null;
}

async function build(seg: string[]): Promise<Built> {
  if (!seg.every((s) => s.length <= 80)) return null;
  const [a, b, c] = seg;
  const { LANG_CODES } = await import('@/features/i18n/catalog');
  if (a && LANG_CODES.has(a)) return language(a, seg.slice(1));
  switch (a) {
    case 'car-rental':
      if (seg.length === 1) return carRentalHub();
      if (seg.length === 2) return landing(b!);
      if (seg.length === 3) return placeHub('rental', b!, c!);
      return null;
    case 'airport-car-rental': {
      if (seg.length !== 2) return null;
      const { airportShell } = await import('@/features/airports/route');
      const x = await airportShell(b!);
      return x && shellDoc(x, 'Airports');
    }
    case 'events': {
      const { eventShell, eventsHubShell, EVENT_SOURCE } = await import('@/features/events/route');
      if (seg.length === 1) return shellDoc(await eventsHubShell());
      if (seg.length !== 2) return null;
      const x = await eventShell(b!);
      return x && shellDoc(x, 'Events', [{ t: 'links', items: [{ label: `${EVENT_SOURCE} ${x.source.name}`, to: x.source.url }] }]);
    }
    case 'makes': return seg.length === 1 ? makes() : null;
    case 'places': return seg.length <= 2 ? places(b) : null;
    case 'compare': return seg.length === 1 ? compare() : null;
    case 'rent': {
      if (seg.length !== 2 || !SLUG.test(b!)) return null;
      const to = (await rpc('vehicle_hub_path', { p_hub: b! })) as unknown as string | null;
      if (!to) return null;
      const { permanentRedirect } = await import('next/navigation');
      permanentRedirect(to);
      return null;
    }
    case 't': case 'cars': {
      if (a === 'cars' && seg.length < 2) return null; // /cars is the fleet; /cars/<slug> is a make here, a car's own page is the car screen (the book group)
      const { vehiclePage } = await import('./content-seo-a-vehicles');
      return vehiclePage(a, seg.slice(1));
    }
  }
  return null;
}

/** SeoShell's page as a document: the head, then its blocks. */
async function shellDoc(x: import('@/features/seo/Shell').ShellProps, eyebrow?: string, extra: PageBlock[] = []): Promise<Built> {
  return { title: x.h1, ...(eyebrow ? { eyebrow } : {}), h1: x.h1, lead: x.lead.filter(Boolean).join('\n\n'), dark: true, blocks: await shellBlocks(x, extra) };
}

// ---------------------------------------------------------------- /car-rental (app/car-rental/page.tsx)
async function carRentalHub(): Promise<Built> {
  const H = CAR_RENTAL_HUB;
  const [pages, t, roots, ef] = await Promise.all([getSeoPages(), getTokens(), getPlaceRoots().catch(() => null), getEntityFacts()]);
  const live = pages.filter((p) => p.indexable);
  const card = (p: (typeof live)[number]) => ({ label: p.kind === 'location' ? `Car rental in ${p.name}` : p.name, to: p.path,
    note: [fill(p.summary, t), p.min_daily_cents !== null ? `Cars from ${money(p.min_daily_cents)} a day` : ''].filter(Boolean).join(' ') });
  const placesL = live.filter((p) => p.kind === 'location'), uses = live.filter((p) => p.kind === 'use');
  return { title: 'Car rental', h1: H.h1, lead: fill(H.lead, t), blocks: [
    ...answer(summary(ef), keyFacts(ef), ef.updated),
    { t: 'links', title: H.placesH, items: placesL.map(card) },
    ...(uses.length ? [{ t: 'links', title: H.usesH, items: uses.map(card) } as PageBlock] : []),
    ...(roots && (roots.tops.length || roots.cities.length) ? [{ t: 'h', text: H.moreH } as PageBlock, { t: 'p', text: H.moreP, tone: 'muted' } as PageBlock,
      { t: 'links', items: [...roots.tops, ...roots.cities.slice(0, 12)].map((p) => ({ label: `Car rental in ${p.name}`, to: `/car-rental/${p.slug}` })) } as PageBlock,
      { t: 'links', items: H.services.map(([label, to]) => ({ label, to })) } as PageBlock] : []),
    ctaBand(H.ctaH, H.ctaP),
    ...await services('rental', '/car-rental')
  ] };
}

// ---------------------------------------------------------------- /car-rental/<slug> (app/car-rental/[slug]/page.tsx)
const SERVICE_OF: Record<string, import('@/features/services/catalog').ServiceKey> = { monthly: 'monthly', 'insurance-replacement': 'replacement', rideshare: 'rideshare', 'young-drivers': 'young', 'under-25': 'young', 'g2-licence': 'young',
  'car-delivery': 'delivery', airport: 'delivery', 'insurance-included': 'coverage', 'with-a-charger': 'addons', 'with-flowers': 'addons', 'with-child-seat': 'addons' };
async function landing(slug: string): Promise<Built> {
  if (!SLUG.test(slug)) return null;
  const { landingData, withCopy } = await import('@/features/seo/landing-data');
  const raw = await getSeoPage(slug);
  if (!raw) {
    // REQ-1512: loadHub sends this address to itself, so the app showed "This page moved" for every place; a place with a landing page opens it
    const h = await (await import('@/features/places/data')).getHub('rental', 'car-rental', slug);
    const to = h?.redirect?.split('/').pop();
    return !h ? null : to && await getSeoPage(to) ? landing(to) : hubDoc(h);
  }
  const p = withCopy(raw);
  const d = await landingData(p);
  const { addonPrices } = await import('@/features/services/AddonCards');
  const [addons, rv, biz, sv] = await Promise.all([d.addonCodes.length ? addonPrices(d.addonCodes) : null, reviews(),
    business({ dailyCents: p.min_daily_cents, weeklyCents: p.min_weekly_cents, monthlyCents: p.min_monthly_cents, deliveryCents: p.min_delivery_cents }),
    services(SERVICE_OF[p.slug] ? [SERVICE_OF[p.slug]!, 'rental'] : 'rental', p.path)]);
  const F = d.F;
  return { title: F(p.copy.h1), eyebrow: 'Car rental', h1: F(p.copy.h1), lead: paras(F(p.copy.intro)).join('\n\n'), dark: true, actions: heroActions(), blocks: [
    ...(d.facts.length ? [{ t: 'facts', rows: d.facts, dark: true } as PageBlock] : []),
    ...answer(d.answerLead, d.answerRows, p.lastmod),
    p.cars.length ? ownCars(d.carsH, p.cars, d.carsP) : readyCars(d.carsH, d.fleet, d.want, `/car-rental/${p.slug}`, d.carsP, true),
    trust(W.trustRent),
    ...(d.prices.length ? [{ t: 'prices', kicker: W.priceKicker, title: W.priceH, lead: W.priceP(d.t.hst ?? ''), cards: d.prices } as PageBlock] : []),
    ...(addons ? [{ t: 'prices', kicker: addons.kicker, title: addons.h, lead: addons.p, cards: addons.cards, fine: addons.fine } as PageBlock] : []),
    ...(p.copy.sections.length ? [{ t: 'faq', title: d.sectionsH, items: p.copy.sections.map((s) => ({ question: F(s.heading), answer: paras(F(s.body)).join('\n\n') })) } as PageBlock] : []),
    ...board(d.depth, { kicker: W.detailKicker, title: W.detailH }),
    ...biz, ...rv,
    ...faqBlock(d.faq),
    ...linksBlock(d.hereH, d.placeLinks),
    ...linksBlock(d.moreH, [...p.nearby.map((n) => ({ href: n.path, label: p.kind === 'location' ? `Car rental in ${n.name}` : n.name })),
      ...p.other.map((n) => ({ href: n.path, label: n.kind === 'location' ? `Car rental in ${n.name}` : n.name })), ...d.reading.map((a) => ({ href: a.path, label: a.title }))]),
    ...sv,
    ctaBand(),
    sticky({ title: p.min_daily_cents !== null ? `From ${money(p.min_daily_cents)} a day` : 'Pick a car, send a request', sub: 'No payment until we confirm', cta: 'See the cars', href: '#cars' })
  ] };
}

// ---------------------------------------------------------------- a place and a term (features/places/HubPage.tsx)
async function placeHub(vertical: Vertical, term: string, place: string): Promise<Built> {
  if (!SLUG.test(term) || !SLUG.test(place)) return null;
  const { loadHub } = await import('@/features/places/route');
  return hubDoc(await loadHub(vertical, term, place));
}
async function hubDoc(h: Hub): Promise<Built> {
  const { hubData, AUTO_LABEL, ROOT_LABEL } = await import('@/features/places/hub-data');
  const { getTerms } = await import('@/features/places/data');
  const x = await hubData(h);
  const { words: w, s, c, v, wide, auto, showForm, rentLinks, related, text, fleet, depth, faq, kitLocal, where, allTerms, svc, trail } = x;
  const also = alsoSearched(h.term.synonyms);
  const served = v === 'rental' && h.term.served === 'yes';
  const facts: Array<[string, string]> = [
    ...(!wide && h.delivery.km !== null ? [[`From ${h.origin.label === 'our location' ? 'us' : 'central Toronto'}`, `${Math.round(h.delivery.km)} km`] as [string, string]] : []),
    ...(v === 'rental' && h.counts.min_daily_cents !== null ? [['From', `${money(h.counts.min_daily_cents)} a day`] as [string, string]] : []),
    ...(!wide ? [['Delivery', h.delivery.in_reach ? (h.delivery.fee_from_cents ? `from ${money(h.delivery.fee_from_cents)}` : 'Yes') : 'Toronto area only'] as [string, string]] : []),
    ...(h.airport && !wide ? [['Nearest airport', `${h.airport.iata ?? h.airport.name}, ${Math.round(h.airport.km)} km`] as [string, string]] : []),
    ...(h.service ? [['Price', h.service.from_price_cents ? `from ${money(h.service.from_price_cents)}` : 'On request'] as [string, string]] : [])];
  const terms = allTerms.length ? allTerms : await getTerms();
  const all = (['rental', 'detailing', 'bodyshop', 'auto', 'sale'] as const).flatMap((g) => {
    const vv: Vertical = g === 'auto' ? 'bodyshop' : g;
    const list = terms.filter((y) => y.vertical === vv && (g === 'auto') === isAutoService(y) && !(vv === v && y.slug === h.term.slug));
    return list.length ? [{ t: 'links', title: g === 'auto' ? AUTO_LABEL : ROOT_LABEL[g], items: list.map((y) => ({ label: y.title, to: hubPath(vv, y, h.place) })) } as PageBlock] : [];
  });
  const more = [...rentLinks, ...related].slice(0, 12).map((y) => ({ label: `${y.title} in ${h.place.name}`, to: y.path }));
  if (h.term.landing_path) more.push({ label: `${h.term.title} in Toronto`, to: h.term.landing_path });
  if (h.place.region === 'CA-ON' && h.delivery.in_reach && !wide) more.push({ label: `GPS tracker and kill switch install in ${h.place.name}`, to: `/trackers/install/${h.place.slug}` });
  if (terms.some((y) => y.vertical === 'rental' && y.slug === 'chauffeur-service')) more.push({ label: `Chauffeur service in ${h.place.name}`, to: hubPath('rental', 'chauffeur-service', h.place) });
  more.push({ label: `List your car and earn in ${h.place.name}`, to: '/list-your-car/apply' });
  if (svc?.trackerOn && !(h.place.region === 'CA-ON' && h.delivery.in_reach && !wide)) more.push({ label: 'GPS tracker and kill switch', to: '/trackers#waitlist' });
  const src = h.place.sources;
  const [rv, biz, sv] = await Promise.all([reviews(), business(v === 'rental' ? { dailyCents: h.counts.min_daily_cents, weeklyCents: h.counts.min_weekly_cents, monthlyCents: h.counts.min_monthly_cents, deliveryCents: h.delivery.fee_from_cents ?? null } : undefined),
    services(v === 'detailing' ? 'detailing' : v === 'bodyshop' ? 'bodyshop' : v === 'rental' ? 'rental' : null, h.path)]);
  return { title: c.h1, eyebrow: head(trail), h1: c.h1, dark: true, ...(v === 'rental' ? { actions: heroActions() } : {}),
    lead: [...c.lead, ...(also ? [also] : []), ...(h.operating?.length ? [`We operate in ${h.operating.map((y) => y.name).join(', ')}.`] : []), ...(h.disclaimer ? [h.disclaimer] : [])].join('\n\n'),
    blocks: [
      ...(h.operating?.length ? [{ t: 'links', chips: true, items: h.operating.map((y) => ({ label: y.name, to: hubPath(v, h.term, y) })) } as PageBlock] : []),
      ...(served ? [] : [{ t: 'cta', label: auto ? 'Rent a car meanwhile' : v === 'bodyshop' ? 'Rent a replacement car' : 'Rent a car', to: rentLinks[0]?.path ?? '/cars' } as PageBlock]),
      ...(facts.length ? [{ t: 'facts', rows: facts, dark: true } as PageBlock] : []),
      ...(served && h.delivery.in_reach && !wide && !auto ? answer(hubAnswerLead({ h1: c.h1, brand: s.brand_name, where, carCount: h.counts.car_count, minDailyCents: h.counts.min_daily_cents,
        deliveryFromCents: h.delivery.fee_from_cents ?? null, km: h.delivery.km }), [], h.lastmod) : []),
      ...(v !== 'rental' ? [ctaBand(w.rentH, w.rentP, [w.rentBtn, rentLinks[0]?.path ?? '/cars'])] : []),
      h.cars.length ? ownCars(w.carsH, h.cars, w.carsP) : readyCars(w.carsH, fleet, w.want, h.path, w.carsP, true),
      trust(v === 'rental' ? W.trustRent : W.trustService),
      // the request form (PlaceLeadForm): the same fields and server action, drawn by the pages B form block
      ...(showForm && x.leadKind ? [{ t: 'b-form', form: placeForm(x.leadKind, { place: where, term: h.term.slug, services: h.service ? [h.service.name] : auto ? [h.term.title] : [] }) } as PageBlock] : []),
      ...(auto ? [] : board(depth)),
      ...kitCards(text.sections),
      ...rv,
      ...(!kitLocal && (w.landmarks || w.airport) ? [{ t: 'h', text: w.aroundH } as PageBlock, ...[w.landmarks, w.airport].filter((y): y is string => !!y).map((y) => ({ t: 'p', text: y } as PageBlock))] : []),
      ...faqBlock(faq),
      { t: 'links', title: w.moreH, items: [...[...(h.gta_members ?? []), ...h.children].slice(0, 30).map((y) => ({ label: `${h.term.title} in ${y.name}`, to: hubPath(v, h.term, y) })),
        ...h.nearby.map((y) => ({ label: `${h.term.title} in ${y.name}`, to: hubPath(v, h.term, y) })), ...more] },
      { t: 'h', text: w.allH }, ...all,
      ...biz,
      { t: 'p', tone: 'small', text: `Place data: ${src.osm ? 'GeoNames (CC BY 4.0) and © OpenStreetMap contributors (ODbL)' : 'GeoNames (CC BY 4.0)'}${src.census ? ', US Census Bureau' : ''}.` },
      { t: 'links', items: [{ label: 'Sources and licences', to: '/place-data' }] },
      ...sv,
      ...(v === 'rental' && served ? [sticky({ title: h.counts.min_daily_cents !== null ? `From ${money(h.counts.min_daily_cents)} a day` : 'Pick a car, send a request', sub: 'No payment until we confirm', cta: 'See the cars', href: '#cars' })] : [])
    ] };
}

// ---------------------------------------------------------------- /makes, /places (app/makes, app/places)
async function makes(): Promise<Built> {
  const list = ((await rpc('vehicle_make_index', {})) ?? []) as unknown as Array<{ slug: string; name: string; models: Array<{ slug: string; name: string }> }>;
  return { title: 'Makes and models', h1: MAKES.h1, lead: MAKES.lead, blocks: list.length
    ? list.flatMap((m): PageBlock[] => [{ t: 'links', items: [{ label: m.name, to: `/cars/${m.slug}` }] },
      ...(m.models.length ? [{ t: 'links', chips: true, items: m.models.map((x) => ({ label: `${m.name} ${x.name}`, to: `/cars/${m.slug}/${x.slug}` })) } as PageBlock] : [])])
    : [{ t: 'p', text: MAKES.empty, tone: 'muted' }] };
}
async function places(page: string | undefined): Promise<Built> {
  if (page !== undefined && !/^[1-9]\d{0,5}$/.test(page)) return null;
  type IndexRow = { page: number; places: number; regions: string[]; first: string | null; last: string | null };
  type PlaceRow = { slug: string; name: string; kind: string; country: string; region: string | null; region_name: string | null; parent: string | null; landing_slug?: string | null };
  const s = await getSettings();
  const index = async () => ((await rpc('place_directory_index', {})) ?? []) as unknown as IndexRow[];
  const sv = await services(null, page ? `/places/${page}` : '/places');
  if (!page) {
    const pages = await index();
    return { title: 'Places', h1: PLACES.h1, lead: PLACES.lead(s.brand_name), blocks: [
      ...(pages.length ? [] : [{ t: 'p', text: PLACES.empty, tone: 'muted' } as PageBlock]),
      { t: 'links', items: pages.map((p) => ({ label: `Page ${p.page}: ${p.regions.slice(0, 3).join(', ')}${p.regions.length > 3 ? ' and more' : ''} (${p.places.toLocaleString('en-CA')} places, ${p.first} to ${p.last})`, to: `/places/${p.page}` })) },
      { t: 'links', items: [{ label: 'Car rental by place', to: '/car-rental' }, { label: 'Every make and model', to: '/makes' }] },
      ...sv] };
  }
  const n = Number(page);
  const [rows, idx] = await Promise.all([rpc('place_directory_page', { p_page: n }) as unknown as Promise<PlaceRow[] | null>, index()]);
  if (!rows?.length) return null;
  const nums = idx.map((x) => x.page);
  const prev = nums.filter((x) => x < n).pop(), next = nums.find((x) => x > n);
  const groups = new Map<string, PlaceRow[]>();
  for (const r of rows) { const k = `${r.region_name ?? r.country}|${r.kind}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
  return { title: PLACES.pageH1(n), eyebrow: 'Places', h1: PLACES.pageH1(n), lead: PLACES.pageLead, blocks: [
    ...[...groups].flatMap(([k, list]): PageBlock[] => { const [region, kind] = k.split('|'); return [{ t: 'h', text: `${PLACES.kind[kind!] ?? kind}, ${region}`, level: 3 },
      { t: 'links', chips: true, items: list.map((r) => ({ label: `${r.name}${r.parent && r.kind === 'neighbourhood' ? `, ${r.parent}` : ''}`, to: hubPath('rental', 'car-rental', r) })) }]; }),
    { t: 'links', chips: true, items: [...(prev ? [{ label: `Page ${prev}`, to: `/places/${prev}` }] : []), { label: PLACES.every, to: '/places' }, ...(next ? [{ label: `Page ${next}`, to: `/places/${next}` }] : [])] },
    ...sv] };
}

// ---------------------------------------------------------------- /compare (app/compare, features/car-lists/CarLists.tsx)
async function compare(): Promise<Built> {
  const [fleet, classes] = await Promise.all([getFleet(), getClasses()]);
  const { COMPARE_ROWS } = await import('@/features/car-lists/compare-rows');
  const labels = Object.fromEntries(classes.map((c) => [c.code, c.label]));
  return { title: COMPARE.h1, h1: COMPARE.h1, lead: COMPARE.lead, blocks: [{ t: 'compare', empty: COMPARE.empty, rows: COMPARE_ROWS.map(([l]) => l),
    cars: fleet.map((c) => ({ slug: c.slug, name: `${c.make} ${c.model}`, sub: [c.year, c.trim].filter(Boolean).join(' '), values: COMPARE_ROWS.map(([, f]) => f(c, labels)) })) }] };
}

// ---------------------------------------------------------------- /<lang>/... (features/i18n/route.tsx)
async function language(code: string, rest: string[]): Promise<Built> {
  const [kind, slug, ...more] = rest;
  const { localizedBuild } = await import('@/features/i18n/route');
  let b: Awaited<ReturnType<typeof localizedBuild>>;
  if (!kind) b = await localizedBuild(code, 'hub', '');
  else if (kind === 'airport-car-rental' && slug && !more.length) b = await localizedBuild(code, 'airport', slug);
  else if (kind === 'car-rental' && slug && !more.length) b = await localizedBuild(code, 'landing', slug);
  else if (kind === 'events' && slug && !more.length) b = await localizedBuild(code, 'event', slug);
  else if (kind === 'cars' && slug) b = await localizedBuild(code, 'vehicle', `/cars/${rest.slice(1).join('/')}`);
  else if (kind === 't' && slug) {
    const { termRedirect } = await import('@/features/vehicles/twin');
    const to = await termRedirect(rest.slice(1), code);
    if (to) { const { permanentRedirect } = await import('next/navigation'); permanentRedirect(to); }
    b = await localizedBuild(code, 'vehicle', `/t/${rest.slice(1).join('/')}`);
  } else return null;
  if (!b) return null;
  const { requestHref } = await import('@/features/vehicles/parts');
  const { pickSimilar } = await import('@/features/seo/steer');
  const { getLanguages } = await import('@/features/i18n/data');
  const { carCard } = await import('./content-seo-a-parts');
  const t = b.t;
  const own = b.english === '/' ? `/${code}` : `/${code}${b.english}`;
  const cars = pickSimilar([...b.cars].sort((x, y) => x.daily_rate_cents - y.daily_rate_cents), 6, own);
  const langs = await getLanguages();
  return { title: b.h1, h1: b.h1, lead: b.lead.join('\n\n'), dark: true, blocks: [
    { t: 'cta', label: t('common.request'), to: requestHref(b.want || 'a car') },
    { t: 'links', items: [{ label: t('common.read_english'), to: b.english }] },
    ...(b.facts.length ? [{ t: 'facts', rows: b.facts, dark: true } as PageBlock] : []),
    { t: 'seoCars', title: t('common.cars_ready'), cars: cars.map(carCard), request: { title: t('common.request_exact'), body: t('common.request_exact_text'), label: t('common.request'), to: requestHref(b.want || 'a car') } },
    ...faqBlock(b.faq, t('common.questions')),
    ...linksBlock(b.linksTitle, b.links),
    { t: 'links', chips: true, items: [...langs.filter((l) => l.ready || l.code === code).map((l) => ({ label: l.native_name, to: b.english === '/' ? `/${l.code}` : `/${l.code}${b.english}` })), { label: 'English', to: b.english }] },
    { t: 'p', text: t('common.machine_note'), tone: 'small' },
    { t: 'p', text: t('common.no_payment'), tone: 'small' },
    // REQ-076: every offer, named in the page's language (features/i18n/route.tsx)
    ...await promo(null, own, t('offers.title'), 8, { rental: t('offers.rental'), monthly: t('offers.monthly'), replacement: t('offers.replacement'), chauffeur: t('offers.chauffeur'),
      trackers: t('offers.trackers'), owner: t('offers.owner'), bodyshop: t('offers.bodyshop'), detailing: t('offers.detailing') })
  ] };
}
