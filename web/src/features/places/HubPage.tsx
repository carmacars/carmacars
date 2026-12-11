import Link from '@/components/Link';
import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { Icon } from '@/components/Icon';
import { JsonLd } from '@/components/JsonLd';
import { absUrl, breadcrumbLd, faqLd, seoMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { fill, getTokensLite as getTokens, replyText, siteUrl } from '@/lib/site';
import { KitText } from '@/features/kit/KitText';
import { hubCopy, isAutoService } from './copy';
import { alsoSearched } from './synonyms';
import { hubPath, type Hub, type Vertical } from './data';
import { PlaceLeadForm } from './PlaceLeadForm';
import { photoLd, StockFigure } from '@/features/vehicles/photo';
import { DepthSections } from '@/features/seo/Depth';
import { ReadyCars } from '@/features/seo/ReadyCars';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { KitFold, KitSticky, KitTrust } from '@/features/seo/kit/Kit';
import { ServicePromo } from '@/features/services/ServicePromo';
import { AnswerBlock } from '@/components/AnswerBlock';
import { BusinessInfo } from '@/features/seo/BusinessInfo';
import { napAddress } from '@/features/seo/business';
import { hubAnswerLead } from '@/features/seo/landing-ld';
import '@/styles/seo.css';
import '@/styles/vehicles.css';
import { RENT_TO_OWN_SLUG, rentToOwnServiceLd } from '@/features/seo/offerings';
import { AUTO_LABEL, hubData, ROOT_LABEL } from './hub-data';
export { hubTrail } from './hub-data';

// One hub page (migration 0095), drawn from hubData (hub-data.ts; the app reads the same).

export async function hubMeta(h: Hub) {
  const t = await getTokens();
  const c = hubCopy(h, { fill: (s) => fill(s, t) });
  // a synonym pointing to another term's page: that page is the canonical one, this one is not indexed
  const m = await seoMeta({ title: c.title, description: c.description, path: h.term.canonical_path ?? h.path, noindex: !h.indexable || !!h.term.canonical_path });
  // 0115: the synonym's page names its term's page as the canonical (noindex alone would leave it without one)
  if (h.term.canonical_path) m.alternates = { canonical: siteUrl() + h.term.canonical_path };
  return m;
}

export async function HubPage({ h }: { h: Hub }) {
  const { words: w, s, allTerms, photo, svc, altNames, c, labels, where, v, trail, wide, auto, leadKind, showForm, rentLinks, related, text, fleet, depth, faq, kitLocal } = await hubData(h);
  const graph: object[] = [breadcrumbLd(trail, h.path), ...(faq.length ? [faqLd(faq)] : []), ...(photo ? [photoLd(photo, photo.alt ?? undefined)] : [])];
  if (h.cars.length) graph.push({ '@type': 'ItemList', name: auto ? `Cars to rent while yours is in the shop, ${where}` : c.h1, numberOfItems: h.cars.length,
    itemListElement: h.cars.slice(0, 12).map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: siteUrl() + x.path, name: `${x.year ?? ''} ${x.make} ${x.model}`.trim(), ...(x.cover ? { image: absUrl(x.cover.path) } : {}) })) });
  // 0115: a rental page for a place we deliver to describes the service we really give there (our business, delivered)
  if (v === 'rental' && h.term.served === 'yes' && h.delivery.in_reach && !wide) graph.push({ '@type': 'Service', name: `${h.term.title} in ${where}`, serviceType: 'Car rental',
    provider: { '@id': `${siteUrl()}/#business` }, areaServed: { '@type': 'Place', name: where } });
  // never on the mechanical work we arrange (0121): we do not perform it
  if ((v === 'detailing' || v === 'bodyshop') && h.service && !auto) graph.push({ '@type': 'Service', name: `${h.term.title}`, serviceType: h.service.name, description: h.service.description,
    provider: { '@id': `${siteUrl()}/#business` }, areaServed: { '@type': wide ? 'AdministrativeArea' : 'Place', name: where } });
  // REQ-572: the place's other names in its structured data
  if (altNames.length) graph.push({ '@type': 'Place', name: where, alternateName: altNames, ...(h.place.lat !== null && h.place.lng !== null ? { geo: { '@type': 'GeoCoordinates', latitude: h.place.lat, longitude: h.place.lng } } : {}) });
  if (h.term.slug === RENT_TO_OWN_SLUG) graph.push(rentToOwnServiceLd(siteUrl()));
  const src = h.place.sources;
  return (
    <div className="p-landing p-hub-place" data-page="place-hub" data-vertical={v} data-indexable={h.indexable ? 'yes' : 'no'}>
      <JsonLd graph={graph} />
      <section className="page-head on-dark">
        <div className="wrap">
          <Crumbs trail={trail} />
          <h1 className="d1 landing__h1">{c.h1}</h1>
          {c.lead.map((x, i) => <p key={i} className="lead muted">{x}</p>)}
          {/* REQ-572: the place's other names */}
          {altNames.length > 0 && <p className="small muted landing__also" data-testid="place-alt-names">{w.alsoKnown}</p>}
          {/* 2402: the group's synonyms, one page for all of them */}
          {alsoSearched(h.term.synonyms) && <p className="small muted landing__also" data-testid="also-searched">{alsoSearched(h.term.synonyms)}</p>}
          {/* 2402: a country page says where we operate (the provinces that are on: Ontario) */}
          {(h.operating?.length ?? 0) > 0 && <p className="small landing__operating" data-testid="operating-in">We operate in {h.operating!.map((x, i) => <span key={x.slug}>{i > 0 ? ', ' : ''}<Link prefetch={false} className="link" href={hubPath(v, h.term.slug, x.slug)}>{x.name}</Link></span>)}.</p>}
          {h.disclaimer && <p className="small muted" data-testid="sale-disclaimer">{h.disclaimer}</p>}
          <p className="row landing__cta">
            {v === 'rental' && h.term.served === 'yes'
              ? <><a className="btn btn--primary btn--lg" href="#cars">See the cars</a><Link prefetch={false} className="btn btn--ghost btn--lg" href="/how-it-works">How it works</Link></>
              : <><a className="btn btn--primary btn--lg" href={showForm ? '#request' : '#cars'}>{showForm ? 'Send a request' : 'See the cars'}</a>
                <Link prefetch={false} className="btn btn--ghost btn--lg" href={rentLinks[0]?.path ?? '/cars'}>{auto ? 'Rent a car meanwhile' : v === 'bodyshop' ? 'Rent a replacement car' : 'Rent a car'}</Link></>}
          </p>
          {photo && <StockFigure p={photo} alt={photo.alt ?? c.h1} className="landing__photo" sizes="(min-width: 48rem) 40rem, 100vw" note="Illustrative photo" />}
        </div>
      </section>

      <section className="facts on-dark" aria-label="At a glance">
        <div className="wrap"><dl className="facts__list">
          {!wide && h.delivery.km !== null && <div><dt>From {h.origin.label === 'our location' ? 'us' : 'central Toronto'}</dt><dd><span className="num">{Math.round(h.delivery.km)}</span> km</dd></div>}
          {v === 'rental' && h.counts.min_daily_cents !== null && <div><dt>From</dt><dd><span className="num">{money(h.counts.min_daily_cents)}</span> a day</dd></div>}
          {!wide && <div><dt>Delivery</dt><dd>{h.delivery.in_reach ? (h.delivery.fee_from_cents ? <>from <span className="num">{money(h.delivery.fee_from_cents)}</span></> : 'Yes') : 'Toronto area only'}</dd></div>}
          {h.airport && !wide && <div><dt>Nearest airport</dt><dd>{h.airport.iata ?? h.airport.name}, <span className="num">{Math.round(h.airport.km)}</span> km</dd></div>}
          {h.service && <div><dt>Price</dt><dd>{h.service.from_price_cents ? <>from <span className="num">{money(h.service.from_price_cents)}</span></> : 'On request'}</dd></div>}
        </dl></div>
      </section>
      {/* REQ-168: the short answer of a rental place page we deliver to, from its own data */}
      {v === 'rental' && h.term.served === 'yes' && h.delivery.in_reach && !wide && !auto && (
        <AnswerBlock lead={hubAnswerLead({ h1: c.h1, brand: s.brand_name, where, carCount: h.counts.car_count, minDailyCents: h.counts.min_daily_cents, deliveryFromCents: h.delivery.fee_from_cents ?? null,
          km: h.delivery.km, pickup: napAddress(s).line, phone: s.phone_display })} rows={[]} updated={h.lastmod} />
      )}

      {v !== 'rental' && (
        <section className="section--tight on-red cta-band" aria-labelledby="h-rent">
          <div className="wrap cta-band__in">
            <div><h2 className="d2" id="h-rent">{w.rentH}</h2>
              <p className="lead">{w.rentP}</p></div>
            <Link prefetch={false} className="btn btn--light btn--lg" href={rentLinks[0]?.path ?? '/cars'}>{w.rentBtn}</Link>
          </div>
        </section>
      )}

      <section className="section--tight" id="cars" aria-labelledby="h-cars">
        <div className="wrap">
          <div className="section-head"><h2 className="d2" id="h-cars">{w.carsH}</h2>
            <p className="muted small">{w.carsP}</p></div>
          {h.cars.length
            ? <ul className="fleet-grid fleet-grid--3">{h.cars.slice(0, 12).map((x) => <li key={x.slug}><CarCard c={x} labels={labels} /></li>)}</ul>
            : <ReadyCars cars={fleet} labels={labels} want={w.want} pageKey={h.path} />}
          <p className="small"><Link prefetch={false} className="link link--go" href="/cars">See every car <Icon name="arrow" /></Link></p>
        </div>
      </section>

      <div className="wrap landing__body sk">
        <div style={{ paddingTop: 'var(--s-5)' }}><KitTrust band items={v === 'rental'
          ? W.trustRent
          : W.trustService} /></div>
        {showForm && leadKind && (
          <section className="car-sec" id="request" aria-label="Send a request">
            <PlaceLeadForm kind={leadKind} place={where} term={h.term.slug} reply={replyText(s)} services={h.service ? [h.service.name] : auto ? [h.term.title] : []} />
          </section>
        )}
        {!auto && <DepthSections d={depth} />}
        <KitText sections={text.sections} source={text.source} look="hub" />
        <SiteReviews />
        {!kitLocal && (h.landmarks.length > 0 || (h.airport && !wide)) && (
          <section className="car-sec landing__sec" aria-labelledby="h-around">
            <h2 className="d2" id="h-around">{w.aroundH}</h2>
            {w.landmarks && <p className="measure">{w.landmarks}</p>}
            {w.airport && <p className="measure">{w.airport}</p>}
          </section>
        )}
        {faq.length > 0 && <section className="car-sec" aria-labelledby="h-faq"><h2 className="d2" id="h-faq">{W.questions}</h2><Faq items={faq} compact /></section>}
        <section className="car-sec landing__links" aria-labelledby="h-more">
          <h2 className="d2" id="h-more">{w.moreH}</h2>
          <div className="landing__cols">
            {(h.children.length > 0 || (h.gta_members?.length ?? 0) > 0) && <nav aria-label={`Places in ${h.place.name}`}><ul className="linklist">
              {[...(h.gta_members ?? []), ...h.children].slice(0, 30).map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={hubPath(v, h.term.slug, x.slug)}>{h.term.title} in {x.name}</Link></li>)}
            </ul></nav>}
            {h.nearby.length > 0 && <nav aria-label="Nearby places"><ul className="linklist">
              {h.nearby.map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={hubPath(v, h.term.slug, x.slug)}>{h.term.title} in {x.name}</Link></li>)}
            </ul></nav>}
            <nav aria-label="Related searches"><ul className="linklist">
              {[...rentLinks, ...related].slice(0, 12).map((x) => <li key={x.path}><Link prefetch={false} className="link" href={x.path}>{x.title} in {h.place.name}</Link></li>)}
              {h.term.landing_path && <li><Link prefetch={false} className="link" href={h.term.landing_path}>{h.term.title} in Toronto</Link></li>}
              {/* r48: the tracker's install page of this place, where the place pages are on and we reach it */}
              {h.place.region === 'CA-ON' && h.delivery.in_reach && !wide && <li><Link prefetch={false} className="link" href={`/trackers/install/${h.place.slug}`}>GPS tracker and kill switch install in {h.place.name}</Link></li>}
              {/* r50 hotfix 2: the offers in the list too, on every place page */}
              {allTerms.some((x) => x.vertical === 'rental' && x.slug === 'chauffeur-service') && <li><Link prefetch={false} className="link" href={hubPath('rental', 'chauffeur-service', h.place.slug)}>Chauffeur service in {h.place.name}</Link></li>}
              <li><Link prefetch={false} className="link" href="/list-your-car/apply">List your car and earn in {h.place.name}</Link></li>
              {svc?.trackerOn && !(h.place.region === 'CA-ON' && h.delivery.in_reach && !wide) && <li><Link prefetch={false} className="link" href="/trackers#waitlist">GPS tracker and kill switch</Link></li>}
            </ul></nav>
          </div>
        </section>
        {/* 0115: every search term's page for this place, so each is one click from the place's page (four from home) */}
        {/* r48: a fold, so the page ends with a short list of headings; the links are in the page either way */}
        <section className="car-sec landing__links" aria-labelledby="h-all">
          <KitFold id="h-all" h={w.allH}>
          <div className="landing__cols" data-testid="hub-all-terms">
            {(['rental', 'detailing', 'bodyshop', 'auto', 'sale'] as const).map((g) => { const vv: Vertical = g === 'auto' ? 'bodyshop' : g; const label = g === 'auto' ? AUTO_LABEL : ROOT_LABEL[g];
              const list = allTerms.filter((x) => x.vertical === vv && (g === 'auto') === isAutoService(x) && !(vv === v && x.slug === h.term.slug)); return list.length ? (
              <nav key={g} aria-label={`${label} in ${h.place.name}`}><h3 className="d4">{label}</h3><ul className="linklist">
                {list.map((x) => <li key={x.slug}><Link prefetch={false} className="link" href={hubPath(vv, x.slug, h.place.slug)}>{x.title}</Link></li>)}
              </ul></nav>) : null; })}
          </div>
          </KitFold>
        </section>
        <BusinessInfo prices={v === 'rental' ? { dailyCents: h.counts.min_daily_cents, weeklyCents: h.counts.min_weekly_cents, monthlyCents: h.counts.min_monthly_cents, deliveryCents: h.delivery.fee_from_cents ?? null } : undefined} />
        <p className="xs muted" data-testid="place-attribution">
          Place data: {src.osm ? <>GeoNames (CC BY 4.0) and © OpenStreetMap contributors (ODbL)</> : <>GeoNames (CC BY 4.0)</>}{src.census ? ', US Census Bureau' : ''}. <Link prefetch={false} className="link" href="/place-data">Sources and licences</Link>.
        </p>
      </div>
      {/* r48: the other services on every search page, and the phone's sticky action */}
      <ServicePromo exclude={v === 'detailing' ? 'detailing' : v === 'bodyshop' ? 'bodyshop' : v === 'rental' ? 'rental' : null} pageKey={h.path} />
      {v === 'rental' && h.term.served === 'yes'
        ? <KitSticky title={h.counts.min_daily_cents !== null ? `From ${money(h.counts.min_daily_cents)} a day` : 'Pick a car, send a request'} sub="No payment until we confirm" cta="See the cars" href="#cars" />
        : <KitSticky title={c.h1.length > 44 ? h.term.title : c.h1} sub={showForm ? 'A person replies to every request' : 'No payment until we confirm'} cta={showForm ? 'Send a request' : 'See the cars'} href={showForm ? '#request' : '#cars'} />}
    </div>
  );
}
