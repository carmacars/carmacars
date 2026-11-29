import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { AnswerBlock } from '@/components/AnswerBlock';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { CtaBand } from '@/components/Blocks';
import { Faq } from '@/components/Faq';
import { Icon } from '@/components/Icon';
import { JsonLd } from '@/components/JsonLd';
import { businessLd, napAddress } from '@/features/seo/business';
import { getArticles, getSeoLinks, getSeoPage, paras, type SeoPage } from '@/features/seo/data';
import { absUrl, breadcrumbLd, faqLd, type Trail, seoMeta, withLanguages } from '@/features/seo/meta';
import { langAlternates } from '@/features/i18n/data';
import { money } from '@/lib/format';
import { fill, getClasses, getFleet, getSettings, getTokens, siteUrl } from '@/lib/site';
import OG from '@/features/seo/og-images.json';
import { getHub, getTerms, hubPath, placesKnown } from '@/features/places/data';
import { getBusinessFacts } from '@/features/seo/business-data';
import { HubPage, hubMeta } from '@/features/places/HubPage';
import { buildDepth } from '@/features/seo/depth';
import { depthCar, getDepthFacts } from '@/features/seo/depth-data';
import { DepthSections } from '@/features/seo/Depth';
import { metaOr, titleFromPath } from '@/features/seo/meta-fallback';
import { ReadyCars } from '@/features/seo/ReadyCars';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { KitFold, KitPrices, KitSection, KitSticky, KitTrust, type PriceCard } from '@/features/seo/kit/Kit';
import { ServicePromo } from '@/features/services/ServicePromo';
import { AddonCards } from '@/features/services/AddonCards';
import { BusinessInfo } from '@/features/seo/BusinessInfo';
import { landingServiceLd } from '@/features/seo/landing-ld';
import type { ServiceKey } from '@/features/services/catalog';
import '@/styles/seo.css';
import '@/styles/vehicles.css';

// Landing pages (migration 0061): a place we deliver to or a way of renting, with the live matching cars and prices
// from the database and copy written for that page (Admin > Settings > Search). Every active page is indexed (1100):
// a page with no matching car lists the nearest similar ones, and the depth sections fill it from its own data.
// Rendered on each request and kept only in the Worker's edge copy (src/lib/edge/page-cache.ts, a few hours), never in
// the page cache: a place page (0095) can be any of a million places, and one page cache entry each would cost writes.
// A slug that is no landing page is a place: the car rental page of that place (migration 0095).
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ slug: string }> };
/** r48: the service a landing page is itself about, left out of its services module. */
const SERVICE_OF: Record<string, ServiceKey> = { monthly: 'monthly', 'insurance-replacement': 'replacement', rideshare: 'rideshare', 'young-drivers': 'young', 'under-25': 'young', 'g2-licence': 'young',
  'car-delivery': 'delivery', airport: 'delivery', 'insurance-included': 'coverage', 'with-a-charger': 'addons', 'with-flowers': 'addons', 'with-child-seat': 'addons' };

/** 1100: a page whose copy is not written yet still renders (every active page is indexed), from its name. */
function withCopy(p: SeoPage): SeoPage {
  const c = (p.copy ?? {}) as Partial<SeoPage['copy']>;
  const h1 = c.h1 || (p.kind === 'location' ? `Car rental in ${p.name}` : p.name);
  return { ...p, copy: { seo_title: c.seo_title || `${h1} | {{brand}}`, meta_description: c.meta_description || `${h1} with {{brand}}: live cars and prices, delivery or pickup in Toronto. Request with no payment up front.`,
    h1, intro: c.intro ?? '', sections: c.sections ?? [], faq: c.faq ?? [] } };
}
async function load(slug: string) {
  const raw = await getSeoPage(slug);
  const p = raw ? withCopy(raw) : null;
  if (p) return { p, hub: null };
  const hub = await getHub('rental', 'car-rental', slug);
  if (!hub) notFound();
  return { p: null, hub };
}
export async function generateMetadata({ params }: Params) {
  const slug = (await params).slug;
  // r47: a failed read gives plain metadata, never React #441 (features/seo/meta-fallback.ts)
  return metaOr(() => landingMeta(slug), { title: titleFromPath(`/car-rental/${slug}`) }, (m) => console.warn('landing', m));
}
async function landingMeta(slug: string) {
  const { p, hub } = await load(slug);
  if (!p) return hubMeta(hub!);
  const t = await getTokens();
  const m = await seoMeta({ title: fill(p.copy.seo_title, t), description: fill(p.copy.meta_description, t), path: p.path, noindex: !p.indexable,
    image: OG.pages.includes(p.slug) ? `${siteUrl()}/og/pages/${p.slug}.png` : null, imageAlt: fill(p.copy.h1, t) });
  // release 36: the language versions of the landing page (only the ready languages)
  return withLanguages(m, await langAlternates(p.path, siteUrl()));
}

export default async function LandingPage({ params }: Params) {
  const { p, hub } = await load((await params).slug);
  if (!p) return <HubPage h={hub!} />;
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
  const depth = buildDepth({ path: p.path, facts: df, cars: p.cars.map(depthCar), fallbackCars: fleet.map(depthCar).sort((a, b) => a.dailyCents - b.dailyCents),
    place: p.kind === 'location' ? { name: town, label: town, kind: 'city', region: 'CA-ON', km: p.distance_km, originLabel: 'our location', inReach: true, reachKm: 0,
      deliveryFromCents: p.min_delivery_cents, nearby: p.nearby.map((n) => ({ name: n.name, path: n.path })) } : null,
    related: { places: [...placeLinks, ...cityLinks.slice(0, 6).map((c) => ({ href: c.path, label: c.kind === 'location' ? `Car rental in ${c.name}` : c.name }))].slice(0, 12),
      cars: (p.cars.length ? p.cars : fleet).slice(0, 6).map((x) => ({ href: x.path, label: `${[x.year, x.make, x.model].filter(Boolean).join(' ')} for rent` })),
      guides: reading.map((a) => ({ href: a.path, label: a.title })) } });
  const own = p.copy.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }));
  const seen = new Set(own.map((q) => q.question.toLowerCase()));
  const faq = [...own, ...depth.faq.filter((q) => !seen.has(q.question.toLowerCase()))];
  // r48: the price cards (the lowest live rate of the cars on the page, by length) and the add-ons this page is about
  const prices: PriceCard[] = [
    ...(p.min_daily_cents !== null ? [{ forWhom: 'By the day', amount: money(p.min_daily_cents), per: 'a day, from', points: [`${p.car_count} ${p.car_count === 1 ? 'car' : 'cars'} to choose from`, `Deposit ${t.depMin} to ${t.depMax}, held on your card`] }] : []),
    ...(p.min_weekly_cents !== null ? [{ forWhom: `By the week (${t.weekFrom} days or more)`, amount: money(p.min_weekly_cents), per: 'a week, from', best: true, tag: 'Most booked', points: ['The weekly rate applies by itself', 'Extend from your account'] }] : []),
    ...(p.min_monthly_cents !== null ? [{ forWhom: `${t.monthDays} days`, amount: money(p.min_monthly_cents), per: 'from', points: ['The monthly rate applies by itself', ...(p.min_delivery_cents !== null ? [`Delivery from ${money(p.min_delivery_cents)}`] : [])] }] : [])];
  const addonCodes = Array.isArray(p.facts?.addons) ? (p.facts.addons as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const graph: object[] = [breadcrumbLd(trail, p.path), faqLd(faq),
    { '@type': 'ItemList', name: F(p.copy.h1), numberOfItems: p.cars.length,
      itemListElement: p.cars.slice(0, 12).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: siteUrl() + c.path, name: `${c.year ? `${c.year} ` : ''}${c.make} ${c.model}`, ...(c.cover ? { image: absUrl(c.cover.path) } : {}) })) }];
  // REQ-168: the service this page sells, its provider (#business), where and from what live price
  graph.push(landingServiceLd({ base: siteUrl(), path: p.path, name: F(p.copy.h1), areas: p.kind === 'location' ? [town] : bf.areas, carCount: p.car_count, minDailyCents: p.min_daily_cents }));
  if (p.kind === 'location') graph.push({ ...businessLd(s, siteUrl(), { areas: p.slug === 'toronto' ? bf.areas : [p.name.replace(/ \(.*\)$/, '')], price: bf.price }), '@id': `${siteUrl()}/#business` });
  return (
    <div className="p-landing" data-page="landing" data-indexable={p.indexable ? 'yes' : 'no'}>
      <JsonLd graph={graph} />
      <section className="page-head on-dark">
        <div className="wrap">
          <Crumbs trail={trail} />
          <h1 className="d1 landing__h1">{F(p.copy.h1)}</h1>
          {paras(F(p.copy.intro)).map((x, i) => <p key={i} className="lead muted">{x}</p>)}
          <p className="row landing__cta">
            <a className="btn btn--primary btn--lg" href="#cars">See the cars</a>
            <Link prefetch={false} className="btn btn--ghost btn--lg" href="/how-it-works">How it works</Link>
          </p>
        </div>
      </section>
      <section className="facts on-dark" aria-label="Prices here">
        <div className="wrap"><dl className="facts__list">
          <div><dt>Cars</dt><dd className="num" data-count>{p.car_count}</dd></div>
          {p.min_daily_cents !== null && <div><dt>From</dt><dd><span className="num">{money(p.min_daily_cents)}</span> a day</dd></div>}
          {p.min_weekly_cents !== null && <div><dt>Weekly from</dt><dd className="num">{money(p.min_weekly_cents)}</dd></div>}
          {p.min_monthly_cents !== null && <div><dt>{F('{{monthDays}} days from')}</dt><dd className="num">{money(p.min_monthly_cents)}</dd></div>}
          {p.min_delivery_cents !== null && <div><dt>{p.airport ? 'Airport delivery from' : 'Delivery from'}</dt><dd><span className="num">{money(p.min_delivery_cents)}</span>{p.delivery_per_km_cents > 0 ? ' plus distance' : ''}{p.airport?.surcharge_cents ? ` plus ${money(p.airport.surcharge_cents)}` : ''}</dd></div>}
        </dl></div>
      </section>
      <AnswerBlock lead={`${F(p.copy.h1)}: ${p.car_count} ${p.car_count === 1 ? 'car' : 'cars'}${p.min_daily_cents !== null ? ` from ${money(p.min_daily_cents)} a day` : ''} with ${s.brand_name}, picked up at ${napAddress(s).line} or delivered${p.kind === 'location' ? ` to ${p.name.replace(/ \(.*\)$/, '')}` : ' across the area'}. Send a request online with no payment${s.phone_display ? `, or call ${s.phone_display}` : ''}.`}
        rows={[['How to book', 'Choose a car below and send a request. You pay only once we confirm the car and the price.'], ...(s.phone_display ? [['Phone', s.phone_display] as [string, string]] : [])]}
        updated={p.lastmod} />

      <section className="section--tight" id="cars" aria-labelledby="h-cars">
        <div className="wrap">
          <div className="section-head"><h2 className="d2" id="h-cars">{p.kind === 'location' ? `Cars for ${p.name.replace(/ \(.*\)$/, '')}` : 'Cars for this'}</h2>
            <p className="muted small">Live prices before {t.hst} HST. Each car has its own page, photos and calendar.{p.distance_km ? ` About ${p.distance_km} km from our location in a straight line.` : ''}</p></div>
          {p.cars.length
            ? <ul className="fleet-grid fleet-grid--3">{p.cars.slice(0, 12).map((c) => <li key={c.slug}><CarCard c={c} labels={labels} /></li>)}</ul>
            : <ReadyCars cars={fleet} labels={labels} want={`a car for ${p.name.replace(/ \(.*\)$/, '').toLowerCase()}`} pageKey={`/car-rental/${p.slug}`} />}
          <p className="small"><Link prefetch={false} className="link link--go" href="/cars">{p.car_count > 12 ? `See all ${p.car_count} cars` : 'See every car'} <Icon name="arrow" /></Link></p>
        </div>
      </section>

      <div className="wrap landing__body sk">
        {/* r48: the page reads as blocks: what it costs, the add-ons of this page, then the copy and the detail as folds */}
        <div style={{ paddingTop: 'var(--s-5)' }}><KitTrust band items={[['shield', 'No payment to request'], ['clock', 'A person confirms the car and the price'], ['truck', 'Delivered or picked up'], ['star', 'Every fee shown before you pay']]} /></div>
        {prices.length > 0 && <KitSection id="price" kicker="Price" h="What it costs" p={`Live prices from the cars on this page, before ${t.hst} HST. Your offer shows the full total before you pay.`}><KitPrices cards={prices} /></KitSection>}
        {addonCodes.length > 0 && <AddonCards codes={addonCodes} />}
        {p.copy.sections.length > 0 && (
          <KitSection id="about" kicker="Good to know" h={p.kind === 'location' ? `Renting in ${town}` : 'How it works'}>
            <div className="sk-folds" data-testid="landing-sections">
              {p.copy.sections.map((sec, i) => <KitFold key={i} id={`h-s${i}`} h={F(sec.heading)} open={i === 0} level={3}>{paras(F(sec.body)).map((x, k) => <p key={k} className="measure">{x}</p>)}</KitFold>)}
            </div>
          </KitSection>
        )}
        <KitSection id="detail" kicker="The detail" h="Cars, prices, rules and local facts"><DepthSections d={depth} open={0} /></KitSection>
        <BusinessInfo prices={{ dailyCents: p.min_daily_cents, weeklyCents: p.min_weekly_cents, monthlyCents: p.min_monthly_cents, deliveryCents: p.min_delivery_cents }} />
        <SiteReviews />
        {faq.length > 0 && (
          <section className="car-sec" aria-labelledby="h-faq">
            <h2 className="d2" id="h-faq">Questions</h2>
            <Faq items={faq} />
          </section>
        )}
        {placeLinks.length > 0 && (
          <section className="car-sec landing__links" aria-labelledby="h-here">
            <h2 className="d2" id="h-here">{p.kind === 'location' ? `More ways to rent in ${p.name.replace(/ \(.*\)$/, '')}` : `${myTerm?.title ?? p.name} near Toronto`}</h2>
            <nav aria-label={p.kind === 'location' ? 'Ways to rent here' : 'Places'}><ul className="linklist landing__cols">{placeLinks.map((l) => <li key={l.href}><Link prefetch={false} className="link" href={l.href}>{l.label}</Link></li>)}</ul></nav>
          </section>
        )}
        {(p.nearby.length > 0 || p.other.length > 0 || reading.length > 0) && (
          <section className="car-sec landing__links" aria-labelledby="h-more">
            <h2 className="d2" id="h-more">{p.kind === 'location' ? 'Nearby' : 'More ways to rent'}</h2>
            <div className="landing__cols">
              {p.nearby.length > 0 && <nav aria-label={p.kind === 'location' ? 'Nearby places' : 'Other ways to rent'}><ul className="linklist">{p.nearby.map((n) => <li key={n.slug}><Link prefetch={false} className="link" href={n.path}>{p.kind === 'location' ? `Car rental in ${n.name}` : n.name}</Link></li>)}</ul></nav>}
              {p.other.length > 0 && <nav aria-label="Related"><ul className="linklist">{p.other.map((n) => <li key={n.slug}><Link prefetch={false} className="link" href={n.path}>{n.kind === 'location' ? `Car rental in ${n.name}` : n.name}</Link></li>)}</ul></nav>}
              {reading.length > 0 && <nav aria-label="Guides"><ul className="linklist">{reading.map((a) => <li key={a.slug}><Link prefetch={false} className="link" href={a.path}>{a.title}</Link></li>)}</ul></nav>}
            </div>
          </section>
        )}
      </div>
      <ServicePromo exclude={SERVICE_OF[p.slug] ? [SERVICE_OF[p.slug]!, 'rental'] : 'rental'} pageKey={p.path} />
      <CtaBand h="Pick a car, send a request." p="No payment until we confirm the car and the price." />
      <KitSticky title={p.min_daily_cents !== null ? `From ${money(p.min_daily_cents)} a day` : 'Pick a car, send a request'} sub="No payment until we confirm" cta="See the cars" href="#cars" />
    </div>
  );
}
