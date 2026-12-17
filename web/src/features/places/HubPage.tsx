import Link from '@/components/Link';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { Icon } from '@/components/Icon';
import { JsonLd } from '@/components/JsonLd';
import { absUrl, breadcrumbLd, faqLd, seoMeta, type Trail } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { fill, getClasses, getTokensLite as getTokens, replyText, getSettings, siteUrl } from '@/lib/site';
import { chooseText, mergeFaq, writeKit } from '@/features/kit';
import { KitText } from '@/features/kit/KitText';
import { hubKit } from '@/features/kit/pages';
import { hubCopy, isAutoService, placeLabel } from './copy';
import { alsoSearched } from './synonyms';
import { getPlaceAltNames, getTerms, hubPath, VERTICAL_ROOT, type Hub, type Vertical } from './data';
import { PlaceLeadForm, type Kind } from './PlaceLeadForm';
import { genericPhoto, photoLd, StockFigure } from '@/features/vehicles/photo';
import { buildDepth } from '@/features/seo/depth';
import { depthCar, getDepthFacts, getPois } from '@/features/seo/depth-data';
import { DepthSections } from '@/features/seo/Depth';
import { getArticles } from '@/features/seo/data';
import { getFleet } from '@/lib/site';
import { ReadyCars } from '@/features/seo/ReadyCars';
import { SiteReviews } from '@/features/seo/SiteReviews';
import { KitFold, KitSticky, KitTrust } from '@/features/seo/kit/Kit';
import { ServicePromo } from '@/features/services/ServicePromo';
import { AnswerBlock } from '@/components/AnswerBlock';
import { BusinessInfo } from '@/features/seo/BusinessInfo';
import { napAddress } from '@/features/seo/business';
import { hubAnswerLead } from '@/features/seo/landing-ld';
import { getServiceFacts } from '@/features/services/data';
import '@/styles/seo.css';
import '@/styles/vehicles.css';
import { RENT_TO_OWN_SLUG, rentToOwnServiceLd } from '@/features/seo/offerings';

// One hub page (migration 0095): a place and a term, from real data only. Rentals come first on every page: the
// detailing, body shop and buying pages lead with a rental offer for the same place.
const ROOT_LABEL = { rental: 'Car rental', sale: 'Buying help', detailing: 'Detailing', bodyshop: 'Body shop' } as const;
// 0121: the mechanical work we arrange (body shop family, lead kind auto_service): its own label, and the rentals for a car in the shop
const AUTO_LABEL = 'Auto services we arrange';
const AUTO_RENTALS = ['rental-car-while-car-is-in-the-shop', 'loaner-car', 'car-rental-delivery', 'car-rental'];

export async function hubMeta(h: Hub) {
  const t = await getTokens();
  const c = hubCopy(h, { fill: (s) => fill(s, t) });
  // a synonym pointing to another term's page: that page is the canonical one, this one is not indexed
  const m = await seoMeta({ title: c.title, description: c.description, path: h.term.canonical_path ?? h.path, noindex: !h.indexable || !!h.term.canonical_path });
  // 0115: the synonym's page names its term's page as the canonical (noindex alone would leave it without one)
  if (h.term.canonical_path) m.alternates = { canonical: siteUrl() + h.term.canonical_path };
  return m;
}

export function hubTrail(h: Hub): Trail {
  const root: [string, string] = [isAutoService(h.term) ? AUTO_LABEL : ROOT_LABEL[h.term.vertical], VERTICAL_ROOT[h.term.vertical]];
  const anc = h.ancestors.filter((a) => a.kind !== 'region').slice(-3).map((a) => [a.name, hubPath(h.term.vertical, h.term.slug, a.slug)] as [string, string]);
  return [['Home', '/'], root, ...anc, [placeLabel(h)]];
}

export async function HubPage({ h }: { h: Hub }) {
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
  const parentCity = [...h.ancestors].reverse().find((a) => a.kind === 'city')?.name ?? null;
  const cmp = /^(.+)-alternative$/.exec(h.term.slug) ? { company: h.term.title.replace(/ Alternative.*$/, ''), versus: false } : /-vs-/.test(h.term.slug) ? { company: h.term.title.replace(/^.* vs /, ''), versus: true } : null;
  const depth = buildDepth({ path: h.path, facts: df, cars: h.cars.map(depthCar), fallbackCars: fleet.map(depthCar).sort((a, b) => a.dailyCents - b.dailyCents),
    place: { name: h.place.name, label: where, kind: h.place.kind, region: h.place.region, parentCity, km: h.delivery.km, originLabel: h.origin.label, inReach: !!h.delivery.in_reach,
      reachKm: h.delivery.reach_km, deliveryFromCents: h.delivery.fee_from_cents ?? null, airport: wide ? null : h.airport, nearby: h.nearby.map((n) => ({ name: n.name, path: hubPath(v, h.term.slug, n.slug), km: n.km })) },
    pois, compare: v === 'rental' && !auto ? cmp : null,
    related: { places: h.nearby.slice(0, 8).map((n) => ({ href: hubPath(v, h.term.slug, n.slug), label: `${h.term.title} in ${n.name}` })),
      cars: (h.cars.length ? h.cars : fleet).slice(0, 6).map((x) => ({ href: x.path, label: `${[x.year, x.make, x.model].filter(Boolean).join(' ')} for rent` })),
      guides: articles.filter((a) => ['airports', 'driving', 'trips', 'drivers'].includes(a.topic ?? '')).slice(0, 4).map((a) => ({ href: a.path, label: a.title })) } });
  const faq = auto ? [] : mergeFaq(c.faq, [...depth.faq, ...text.faq], 14);
  const kitLocal = text.sections.some((x) => x.id === 'local');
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
          {altNames.length > 0 && <p className="small muted landing__also" data-testid="place-alt-names">Also known as {altNames.join(', ')}.</p>}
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
            <div><h2 className="d2" id="h-rent">{auto ? 'Your car is in the shop? Keep moving with a rental, delivered.' : v === 'bodyshop' ? 'Your car is in the shop? Get an insurance replacement rental, delivered.' : v === 'detailing' ? 'Need a car while yours is detailed? Rent one, delivered.' : 'Rent it before you buy it.'}</h2>
              <p className="lead">{v === 'bodyshop' && !auto ? 'When your adjuster approves a rental, we can bill your insurance company directly.' : 'Request with no payment, and pay only once we confirm the car and the price.'}</p></div>
            <Link prefetch={false} className="btn btn--light btn--lg" href={rentLinks[0]?.path ?? '/cars'}>{v === 'bodyshop' && !auto ? 'Replacement rentals' : 'Rent a car'}</Link>
          </div>
        </section>
      )}

      <section className="section--tight" id="cars" aria-labelledby="h-cars">
        <div className="wrap">
          <div className="section-head"><h2 className="d2" id="h-cars">{v === 'rental' ? (h.term.slug === 'car-rental' ? 'Cars for rent' : `Cars for ${h.term.phrase}`) : 'Cars to rent meanwhile'}</h2>
            <p className="muted small">Live prices before {t.hst} HST, picked up in Toronto or delivered{h.delivery.in_reach || wide ? '' : ' within the Toronto area'}. Each car has its own page, photos and calendar.{h.place.country !== 'CA' ? ' Prices are in Canadian dollars.' : ''}</p></div>
          {h.cars.length
            ? <ul className="fleet-grid fleet-grid--3">{h.cars.slice(0, 12).map((x) => <li key={x.slug}><CarCard c={x} labels={labels} /></li>)}</ul>
            : <ReadyCars cars={fleet} labels={labels} want={v === 'rental' ? `a car for ${h.term.phrase} in ${where}` : 'the car you need'} pageKey={h.path} />}
          <p className="small"><Link prefetch={false} className="link link--go" href="/cars">See every car <Icon name="arrow" /></Link></p>
        </div>
      </section>

      <div className="wrap landing__body sk">
        <div style={{ paddingTop: 'var(--s-5)' }}><KitTrust band items={v === 'rental'
          ? [['shield', 'No payment to request'], ['clock', 'A person confirms the car and the price'], ['truck', 'Delivered or picked up'], ['star', 'Every fee shown before you pay']]
          : [['users', 'A person reads every request'], ['clock', 'We reply by email or phone'], ['car', 'A rental car while yours is in'], ['shield', 'Nothing is charged to ask']]} /></div>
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
            <h2 className="d2" id="h-around">Around {h.place.name}</h2>
            {h.landmarks.length > 0 && <p className="measure">Places nearby: {h.landmarks.map((l) => `${l.name} (${l.km} km)`).join(', ')}.</p>}
            {h.airport && !wide && <p className="measure">The nearest airport is {h.airport.name}{h.airport.iata ? ` (${h.airport.iata})` : ''}, about {Math.round(h.airport.km)} km away.{h.airport.iata === 'YYZ' || h.airport.iata === 'YTZ' ? ' We meet renters there with the car at the time we confirm.' : ''}</p>}
          </section>
        )}
        {faq.length > 0 && <section className="car-sec" aria-labelledby="h-faq"><h2 className="d2" id="h-faq">Questions</h2><Faq items={faq} compact /></section>}
        <section className="car-sec landing__links" aria-labelledby="h-more">
          <h2 className="d2" id="h-more">More for {where}</h2>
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
          <KitFold id="h-all" h={`Everything for ${h.place.name}`}>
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
