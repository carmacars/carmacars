import Link from '@/components/Link';
import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { notFound, permanentRedirect } from 'next/navigation';
import { rootOfCode } from '@/lib/edge/scraper-guard';
import { AnswerBlock } from '@/components/AnswerBlock';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { CtaBand } from '@/components/Blocks';
import { Faq } from '@/components/Faq';
import { Icon } from '@/components/Icon';
import { JsonLd } from '@/components/JsonLd';
import { businessLd } from '@/features/seo/business';
import { getSeoPage, paras } from '@/features/seo/data';
import { absUrl, breadcrumbLd, faqLd, seoMeta, withLanguages } from '@/features/seo/meta';
import { langAlternates } from '@/features/i18n/data';
import { money } from '@/lib/format';
import { fill, getTokens, siteUrl } from '@/lib/site';
import OG from '@/features/seo/og-images.json';
import { getHub } from '@/features/places/data';
import { HubPage, hubMeta } from '@/features/places/HubPage';
import { DepthSections } from '@/features/seo/Depth';
import { metaOr, titleFromPath } from '@/features/seo/meta-fallback';
import { ReadyCars } from '@/features/seo/ReadyCars';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { KitFold, KitPrices, KitSection, KitSticky, KitTrust } from '@/features/seo/kit/Kit';
import { ServicePromo } from '@/features/services/ServicePromo';
import { pricedTitle, landingData, withCopy } from '@/features/seo/landing-data';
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

async function load(slug: string) {
  const raw = await getSeoPage(slug);
  const p = raw ? withCopy(raw) : null;
  if (p) return { p, hub: null };
  const hub = await getHub('rental', 'car-rental', slug);
  if (!hub) {
    // REQ-858: a deleted place outside Ontario (its slug ends with its region code) moves to its country or province page
    const root = /-([a-z]{2,3})(?:-\d+)?$/.exec(slug)?.[1];
    const to = root && root !== 'on' ? rootOfCode(root) : null;
    if (to) permanentRedirect(`/car-rental/${to}`);
    notFound();
  }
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
  const m = await seoMeta({ title: pricedTitle(p, fill(p.copy.seo_title, t)), description: fill(p.copy.meta_description, t), path: p.path, noindex: !p.indexable,
    image: OG.pages.includes(p.slug) ? `${siteUrl()}/og/pages/${p.slug}.png` : null, imageAlt: fill(p.copy.h1, t) });
  // release 36: the language versions of the landing page (only the ready languages)
  return withLanguages(m, await langAlternates(p.path, siteUrl()));
}

export default async function LandingPage({ params }: Params) {
  const { p, hub } = await load((await params).slug);
  if (!p) return <HubPage h={hub!} />;
  const { s, t, bf, placeLinks, F, labels, trail, reading, fleet, town, depth, faq, prices, addonCodes, answerLead, answerRows, carsH, carsP, want, sectionsH, hereH, moreH } = await landingData(p);
  const graph: object[] = [breadcrumbLd(trail, p.path), faqLd(faq),
    { '@type': 'ItemList', name: F(p.copy.h1), numberOfItems: p.cars.length,
      itemListElement: p.cars.slice(0, 12).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: siteUrl() + c.path, name: `${c.year ? `${c.year} ` : ''}${c.make} ${c.model}`, ...(c.cover ? { image: absUrl(c.cover.path) } : {}) })) }];
  // REQ-168: the service this page sells, its provider (#business), where and from what live price
  graph.push(landingServiceLd({ base: siteUrl(), path: p.path, name: F(p.copy.h1), areas: p.kind === 'location' ? [town] : bf.areas, carCount: p.car_count > 0 ? 1 : 0, minDailyCents: p.min_daily_cents }));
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
          {p.min_daily_cents !== null && <div><dt>From</dt><dd><span className="num">{money(p.min_daily_cents)}</span> a day</dd></div>}
          {p.min_weekly_cents !== null && <div><dt>Weekly from</dt><dd className="num">{money(p.min_weekly_cents)}</dd></div>}
          {p.min_monthly_cents !== null && <div><dt>{F('{{monthDays}} days from')}</dt><dd className="num">{money(p.min_monthly_cents)}</dd></div>}
          {p.min_delivery_cents !== null && <div><dt>{p.airport ? 'Airport delivery from' : 'Delivery from'}</dt><dd><span className="num">{money(p.min_delivery_cents)}</span>{p.delivery_per_km_cents > 0 ? ' plus distance' : ''}{p.airport?.surcharge_cents ? ` plus ${money(p.airport.surcharge_cents)}` : ''}</dd></div>}
        </dl></div>
      </section>
      <AnswerBlock lead={answerLead} rows={answerRows}
        updated={p.lastmod} />

      <section className="section--tight" id="cars" aria-labelledby="h-cars">
        <div className="wrap">
          <div className="section-head"><h2 className="d2" id="h-cars">{carsH}</h2>
            <p className="muted small">{carsP}</p></div>
          {p.cars.length
            ? <ul className="fleet-grid fleet-grid--3">{p.cars.slice(0, 12).map((c) => <li key={c.slug}><CarCard c={c} labels={labels} /></li>)}</ul>
            : <ReadyCars cars={fleet} labels={labels} want={want} pageKey={`/car-rental/${p.slug}`} />}
          <p className="small"><Link prefetch={false} className="link link--go" href="/cars">See every car <Icon name="arrow" /></Link></p>
        </div>
      </section>

      <div className="wrap landing__body sk">
        {/* r48: the page reads as blocks: what it costs, the add-ons of this page, then the copy and the detail as folds */}
        <div style={{ paddingTop: 'var(--s-5)' }}><KitTrust band items={W.trustRent} /></div>
        {prices.length > 0 && <KitSection id="price" kicker={W.priceKicker} h={W.priceH} p={W.priceP(t.hst ?? '')}><KitPrices cards={prices} /></KitSection>}
        {addonCodes.length > 0 && <AddonCards codes={addonCodes} />}
        {p.copy.sections.length > 0 && (
          <KitSection id="about" kicker={W.sectionsKicker} h={sectionsH}>
            <div className="sk-folds" data-testid="landing-sections">
              {p.copy.sections.map((sec, i) => <KitFold key={i} id={`h-s${i}`} h={F(sec.heading)} open={i === 0} level={3}>{paras(F(sec.body)).map((x, k) => <p key={k} className="measure">{x}</p>)}</KitFold>)}
            </div>
          </KitSection>
        )}
        <KitSection id="detail" kicker={W.detailKicker} h={W.detailH}><DepthSections d={depth} open={0} /></KitSection>
        <BusinessInfo prices={{ dailyCents: p.min_daily_cents, weeklyCents: p.min_weekly_cents, monthlyCents: p.min_monthly_cents, deliveryCents: p.min_delivery_cents }} />
        <SiteReviews />
        {faq.length > 0 && (
          <section className="car-sec" aria-labelledby="h-faq">
            <h2 className="d2" id="h-faq">{W.questions}</h2>
            <Faq items={faq} compact />
          </section>
        )}
        {placeLinks.length > 0 && (
          <section className="car-sec landing__links" aria-labelledby="h-here">
            <h2 className="d2" id="h-here">{hereH}</h2>
            <nav aria-label={p.kind === 'location' ? 'Ways to rent here' : 'Places'}><ul className="linklist landing__cols">{placeLinks.map((l) => <li key={l.href}><Link prefetch={false} className="link" href={l.href}>{l.label}</Link></li>)}</ul></nav>
          </section>
        )}
        {(p.nearby.length > 0 || p.other.length > 0 || reading.length > 0) && (
          <section className="car-sec landing__links" aria-labelledby="h-more">
            <h2 className="d2" id="h-more">{moreH}</h2>
            <div className="landing__cols">
              {p.nearby.length > 0 && <nav aria-label={p.kind === 'location' ? 'Nearby places' : 'Other ways to rent'}><ul className="linklist">{p.nearby.map((n) => <li key={n.slug}><Link prefetch={false} className="link" href={n.path}>{p.kind === 'location' ? `Car rental in ${n.name}` : n.name}</Link></li>)}</ul></nav>}
              {p.other.length > 0 && <nav aria-label="Related"><ul className="linklist">{p.other.map((n) => <li key={n.slug}><Link prefetch={false} className="link" href={n.path}>{n.kind === 'location' ? `Car rental in ${n.name}` : n.name}</Link></li>)}</ul></nav>}
              {reading.length > 0 && <nav aria-label="Guides"><ul className="linklist">{reading.map((a) => <li key={a.slug}><Link prefetch={false} className="link" href={a.path}>{a.title}</Link></li>)}</ul></nav>}
            </div>
          </section>
        )}
      </div>
      <ServicePromo exclude={SERVICE_OF[p.slug] ? [SERVICE_OF[p.slug]!, 'rental'] : 'rental'} pageKey={p.path} />
      <CtaBand h={W.ctaH} p={W.ctaP} />
      <KitSticky title={p.min_daily_cents !== null ? `From ${money(p.min_daily_cents)} a day` : 'Pick a car, send a request'} sub="No payment until we confirm" cta="See the cars" href="#cars" />
    </div>
  );
}
