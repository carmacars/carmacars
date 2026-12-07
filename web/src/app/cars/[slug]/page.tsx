import Link from '@/components/Link';
import { cardPhotoCap } from '@/features/phone-gate/rules';
import { ShareButton } from '@/features/app-shell/ShareButton';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { Icon } from '@/components/Icon';
import { JsonLd } from '@/components/JsonLd';
import { BookBar, CarBooking } from '@/features/car/CarBooking';
import { RememberCar } from '@/features/car-lists/RememberCar';
import { KitTrust } from '@/features/seo/kit/Kit';
import { ServicePromo } from '@/features/services/ServicePromo';
import { Gallery } from '@/features/car/Gallery';
import { carFaq, perDayFees } from '@/features/car/faq';
import { absUrl, breadcrumbLd, faqLd, type Trail, seoMeta } from '@/features/seo/meta';
import { getHubLinks, getSeoLinks } from '@/features/seo/data';
import { rpc } from '@/lib/db/repo';
import { money, FUEL_LABEL } from '@/lib/format';
import { pickSimilar } from '@/features/seo/steer';
import { getReviews, ReviewList } from '@/features/seo/SiteReviews';
import { reviewLd } from '@/features/seo/reviews-ld';
import { photoAlt, photoObjects } from '@/features/seo/photo-meta';
import { fill, getClasses, getFacts, getFleet, getSettings, getTokens, listItems, photoUrl, siteUrl } from '@/lib/site';
import type { CarPage as Car } from '@/lib/types';
import { makePage, type MakePage } from '@/features/vehicles/data';
import { MakeView, makeMeta } from '@/features/vehicles/views';
import { buildDepth, parseL100 } from '@/features/seo/depth';
import { depthCar, getDepthFacts, getMaintenance, getSpecs } from '@/features/seo/depth-data';
import { DepthSections } from '@/features/seo/Depth';
import { primaryPhoto } from '@/lib/photo-order';
import * as CC from '@/features/car/car-copy';

export const revalidate = 3600;
export const dynamicParams = true;

// On demand with the page cache (ISR, an hour), not at build time: one slow database moment must not stop a deploy
// (the /rent/[hub] build failure of October 19, 2026). The first visitor of the hour waits for one database call.
export async function generateStaticParams() { return []; }

type Params = { params: Promise<{ slug: string }> };
// /cars/<slug> is a car of the fleet, or else a make's vehicle page (/cars/toyota, migration 0097): a car's address
// always carries its model, so it is never a make's.
async function loadAny(slug: string): Promise<Car | MakePage> {
  const page = (await rpc('car_page', { p_slug: slug })) as unknown as (Car & { redirect?: string; status_code?: number }) | null;
  if (!page) { const mk = await makePage(slug); if (mk) return mk; notFound(); }
  if (page.redirect) {
    // listing_redirects (docs/blueprint/14-seo.md section 11): 301 to the hub or twin; 410 shows the not-found page.
    if (page.status_code === 301) permanentRedirect(page.redirect);
    notFound();
  }
  return page;
}
const isMake = (x: Car | MakePage): x is MakePage => (x as MakePage).level === 'make';
const name = CC.name;
// 0093: a car whose year is not confirmed yet is named without it ("Year confirmed when you book")
const yr = (c: Car) => (c.year ? `${c.year} ` : '');
// 0093: the lowest price a day (a car priced in tiers is cheapest at 7 days or more)
const fromDay = CC.fromDay;

export async function generateMetadata({ params }: Params) {
  const x = await loadAny((await params).slug);
  if (isMake(x)) return makeMeta(x);
  const c = x;
  const t = await getTokens();
  // The listing's own SEO text when it is a usable length, else built from the car; the longest parts are
  // dropped first so the title stays near 60 characters and the description near 155.
  const fit = (max: number, ...tries: string[]) => tries.map((x) => fill(x, t).replace(/\s+/g, ' ').trim()).find((x) => x.length <= max) ?? fill(tries[tries.length - 1]!, t);
  // 0073: every car's search text is built the same way as the sample cars' (from the car and its price), unless a
  // person wrote and locked it on the car copy
  const locked = new Set(c.copy_locked ?? []);
  // 0074: a car that shares its year, make and model with another car on the site gets its distinguishing part (its
  // colour or a short code) in both, so no two cars have the same title or description
  // 0093: a partner fleet has several trims of one model (C300, C43 AMG, C63 S AMG): its cars are named with the trim,
  // and the colour when another car shares it
  // 0104: the mark is the colour, else the car code, else a short word (app.listing_seo_mark), for partner cars too
  // R48: an example car (noindex) is named so, so it never takes the title of a real car of the same model
  const nm = `${name(c)}${c.guideline_rates && c.trim ? ` ${c.trim}` : ''}${c.seo_mark ? ` (${c.seo_mark})` : c.is_sample ? ' (example)' : ''}`;
  // R48: never over 70 characters (a long colour mark made 73): shorter forms, then without the mark
  const short = `${name(c)}${c.is_sample ? ' (example)' : ''}`;
  const title = locked.has('seo_title') && c.copy?.seo_title && c.copy.seo_title.length <= 70 ? c.copy.seo_title
    : fit(65, `Rent a ${yr(c)}${nm} in {{city}} from ${money(fromDay(c))} a day | {{brand}}`, `${yr(c)}${nm} rental in {{city}}, ${money(fromDay(c))} a day | {{brand}}`, `${yr(c)}${nm} rental in {{city}} | {{brand}}`,
      `${yr(c)}${nm} in {{city}} | {{brand}}`, `${nm} rental in {{city}} | {{brand}}`, `${yr(c)}${nm} | {{brand}}`, `${yr(c)}${short} rental in {{city}} | {{brand}}`);
  // 0104: the gearbox as stored, in its capitals ("Automatic (CVT)", "Automatic (dual-clutch)")
  const spec = [c.seats ? `${c.seats} seats` : '', c.transmission ?? '', `${c.km_allowance_per_day} km a day included`].filter(Boolean).join(', ');
  const description = locked.has('meta_description') && c.copy?.meta_description && c.copy.meta_description.length >= 70 && c.copy.meta_description.length <= 170 ? c.copy.meta_description
    : fit(160, `Rent the ${yr(c)}${nm} in {{city}}: ${money(c.daily_rate_cents)} a day, ${money(c.weekly_rate_cents)} a week. ${spec}${c.insurance_included ? ', insurance included' : ''}. Pickup or delivery, no payment to request.`,
      `Rent the ${yr(c)}${nm} in {{city}}: ${money(c.daily_rate_cents)} a day, ${money(c.weekly_rate_cents)} a week, ${spec}. No payment to request.`,
      `Rent the ${yr(c)}${nm} in {{city}} from ${money(fromDay(c))} a day, ${spec}. Request with no payment up front.`);
  // r43: the OG image is the car's first photo: the exterior front three-quarter
  const og = primaryPhoto(c.photos);
  return seoMeta({
    title, description,
    path: c.canonical_path, image: og ? absUrl(og.path) : null,
    imageSize: og?.width && og?.height ? [og.width, og.height] : undefined, imageAlt: og?.alt ?? undefined,
    noindex: !c.indexable
  });
}

type Opt = { title: string; body: string };
const DRIVE: Record<string, string> = { 'All-wheel drive': 'AllWheelDriveConfiguration', 'Four-wheel drive': 'FourWheelDriveConfiguration', 'Front-wheel drive': 'FrontWheelDriveConfiguration', 'Rear-wheel drive': 'RearWheelDriveConfiguration' };
// the VIN decoder's words ("FWD/Front-Wheel Drive") read as the sample cars' ("Front-wheel drive"); the database stores them so since 0073
const driveOf = CC.driveOf;

export default async function CarPage({ params }: Params) {
  const { slug } = await params;
  const x = await loadAny(slug);
  if (isMake(x)) return <MakeView p={x} />;
  const c = x;
  const [s, f, t, fleet, classes, cover, places, terms, links] = await Promise.all([
    getSettings(), getFacts(), getTokens(), getFleet(), getClasses(), listItems<Opt>('home.coverage_options'),
    rpc('handover_places', { p_vehicle: c.vehicle_id }) as unknown as Promise<{ owner_location: boolean; area: string | null } | null>,
    perDayFees(c.vehicle_id), getSeoLinks()
  ]);
  // release 28 (B7): the priority place pages, linked from every car (the cached hub list of 0533: no read of its own)
  const hubs = await getHubLinks();
  const F = (x: string) => fill(x, t);
  const labels = Object.fromEntries(classes.map((k) => [k.code, k.label]));
  const classText = c.classes.map((k) => labels[k] ?? k).join(', ');
  const ev = c.fuel === 'electric';
  const ydA = terms.young_driver_18_20 ?? null; const ydB = terms.young_driver_21_25 ?? null; const addPerDay = terms.additional_driver ?? null;
  // the car's own questions after the common ones, never the same question twice
  const common = carFaq(c, { ydA, ydB, ev }, t);
  const key = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const faq0 = [...common, ...c.faq.filter((q) => !common.some((x) => key(x.question) === key(q.question)))];
  // 2000: the closest cars, the popular ones last, rotated by the page (a popular car's page shows six, not three)
  const similar = pickSimilar(fleet.filter((x) => x.slug !== c.slug)
    .map((x) => ({ x, d: (x.class === c.class ? 0 : 6000) + Math.abs(x.daily_rate_cents - c.daily_rate_cents) }))
    .sort((a, b) => a.d - b.d).map((o) => o.x), c.popular ? 6 : 3, c.slug);
  const trail: Trail = [['Home', '/'], ['Fleet', '/cars'], [name(c), c.model_hub_path], [[c.year, name(c), c.trim].filter(Boolean).join(' ')]];
  // 0073: real cars render exactly like the sample cars. The written copy feeds the listing's headline, blurb,
  // features and questions (synced by the database); its other parts are not shown, as the samples have none.
  const drive = driveOf(c.drivetrain);
  // 2002: the car's real reviews (the site's and those received elsewhere, each with its source), else the fleet's
  const sum = await getReviews(c.is_sample ? null : c.vehicle_id);
  const own = sum && sum.scope === 'car' ? sum : null;
  const rvLd = reviewLd(own);
  // the landing pages this car belongs on (only those that may be indexed), for the links under the car
  const has = (k: string) => c.classes.includes(k);
  const want = new Set(['toronto', 'car-delivery', 'monthly', 'weekly', ...(has('suv') ? ['suv'] : []), ...(has('luxury') || has('premium') || has('exotic') ? ['luxury'] : []),
    ...((c.seats ?? 0) >= 7 ? ['minivan'] : []), ...(['electric', 'hybrid', 'plug_in_hybrid'].includes(c.fuel) ? ['electric'] : []), ...(has('economy') || has('standard') ? ['economy'] : []),
    ...(c.allows_18_to_20 ? ['young-drivers'] : [])]);
  const landing = links.filter((l) => want.has(l.slug));
  // release 35 (M): the car's figures from vehicle_specs (with their sources), the cost to drive 100 km, the maintenance
  // estimate when the cost table has the make and segment, and more links (src/features/seo/depth.ts)
  const [df, specs, maint] = await Promise.all([getDepthFacts(), getSpecs(c.make, c.model, c.year), getMaintenance(c.make, c.class)]);
  const depth = buildDepth({ path: c.canonical_path, facts: df, cars: [], omit: ['requirements'],
    vehicle: { name: [c.year, c.make, c.model].filter(Boolean).join(' '), specs: specs.filter((r) => !r.trim || !c.trim || r.trim.toLowerCase() === c.trim.toLowerCase()),
      l100: c.fuel === 'electric' ? null : parseL100(typeof c.specs.consumption === 'string' ? c.specs.consumption : null), maintenance: maint },
    related: { cars: similar.map((x) => ({ href: x.path, label: `${depthCar(x).name}, ${money(x.daily_rate_cents)} a day` })), places: hubs.places.slice(0, 8).map((x) => ({ href: x.path, label: `Car rental in ${x.name}` })),
      guides: landing.map((l) => ({ href: l.path, label: l.kind === 'location' ? `Car rental in ${l.name}` : l.name })) } });
  const faq = [...faq0, ...depth.faq.filter((q) => !faq0.some((x) => key(x.question) === key(q.question)))];
  const url = siteUrl() + c.canonical_path;
  const abs = (p: string) => (/^https?:/.test(photoUrl(p)) ? photoUrl(p) : siteUrl() + photoUrl(p));
  const ld = {
    '@type': ['Product', 'Car'], '@id': `${url}#car`, name: `${yr(c)}${name(c)}${c.trim ? ' ' + c.trim : ''}`, description: c.description ?? undefined, url,
    image: c.photos.slice(0, 5).map((g) => abs(g.path)), brand: { '@type': 'Brand', name: c.make }, manufacturer: { '@type': 'Organization', name: c.make },
    model: c.model, vehicleConfiguration: c.trim ?? undefined, ...(c.year ? { vehicleModelDate: String(c.year) } : {}), bodyType: c.body_style ?? undefined, color: c.colour ?? undefined,
    fuelType: FUEL_LABEL[c.fuel] ?? c.fuel, vehicleTransmission: c.transmission ?? undefined,
    ...(drive && DRIVE[drive] ? { driveWheelConfiguration: `https://schema.org/${DRIVE[drive]}` } : {}),
    seatingCapacity: c.seats ?? undefined, numberOfDoors: c.doors ?? undefined, itemCondition: 'https://schema.org/UsedCondition',
    // only this car's own real reviews, shown in full on this page (2002: with those received elsewhere, labelled)
    ...(rvLd ?? {}),
    offers: {
      '@type': 'Offer', url, businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut', priceCurrency: 'CAD', price: (c.daily_rate_cents / 100).toFixed(2),
      priceSpecification: [['DAY', c.daily_rate_cents, 'per day'], ['WEE', c.weekly_rate_cents, 'per week'], ['MON', c.monthly_rate_cents, 'per 30 days']].map(([u, p, txt]) => ({ '@type': 'UnitPriceSpecification', price: ((p as number) / 100).toFixed(2), priceCurrency: 'CAD', unitCode: u, unitText: txt, valueAddedTaxIncluded: false })),
      availability: c.taking_requests ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      eligibleDuration: { '@type': 'QuantitativeValue', minValue: 1, maxValue: f.max_rental_days, unitCode: 'DAY' },
      areaServed: { '@type': 'City', name: s.city }, seller: { '@id': `${siteUrl()}/#business` }
    }
  };
  const del = { deliveryMinCents: f.delivery_min_cents, ownerLocation: !!places?.owner_location };
  const tokens = { nonRef: t.nonRef!, addDrvPct: t.addDrvPct!, notice: t.notice!, turnaround: t.turnaround!, offerHours: t.offerHours!, hst: t.hst!, fullAge: t.fullAge!, youngA: t.youngA!, youngB: t.youngB! };

  return (
    <div className="p-car" data-page="car">
      <RememberCar slug={c.slug} />
      <JsonLd graph={[breadcrumbLd(trail, c.canonical_path), ld, ...photoObjects(c.photos, { abs, pageUrl: url, title: [c.year, name(c), c.trim].filter(Boolean).join(' '), city: s.city, brand: s.brand_name, businessId: `${siteUrl()}/#business`, year: new Date().getUTCFullYear() }), faqLd(faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })))]} />
      <section className="car-top on-dark">
        <div className="wrap car-top__crumbs"><Crumbs trail={trail} /></div>
        <div className="car-top__grid">
          <Gallery name={name(c)} photos={c.photos.map((p) => ({ ...p, alt: photoAlt(p.alt, s.city, s.brand_name) }))} gate={f.phone_gate ?? null} />
          <div className="car-top__info">
            <p className="row"><span className="small muted">{classText}</span>{c.is_sample && <span className="badge badge--outline car-top__example" data-testid="example-car-badge">Example car</span>}<ShareButton title={name(c)} path={c.canonical_path} /></p>
            {/* 0104: a partner car's trim and every twin's mark, so no two cars share a heading */}
            <h1 className="d1 car-top__name"><span>{CC.heading(c).make}</span> {CC.heading(c).rest}</h1>
            <p className="lead muted">{CC.lead(c, s.city)}</p>
            {(c.insurance_included || c.no_credit_card) && (
              <ul className="car-top__perks" data-testid="car-perks">
                {c.insurance_included && <li className="perk" data-testid="badge-insurance">{CC.PERKS.insurance}</li>}
                {c.no_credit_card && <li className="perk" data-testid="badge-no-credit-card">{CC.PERKS.noCard}</li>}
              </ul>
            )}
            {(c.description ?? '').split(/\n{2,}/).filter(Boolean).map((x, i) => <p key={i} className="car-top__blurb">{x}</p>)}
            <dl className="keyspecs">
              {CC.keySpecs(c).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={/^\d+$/.test(v) ? 'num' : undefined}>{v}</dd></div>)}
            </dl>
            <div className="car-top__cta">
              <p className="car-top__price"><span className="small muted">From</span> <b className="num" data-testid="car-from-price">{money(fromDay(c))}</b> <span className="small muted">a day</span></p>
              {c.guideline_rates && <p className="small muted" data-testid="guideline-note">{CC.GUIDELINE_NOTE}</p>}
              {c.car_code && <p className="small muted" data-testid="car-code">Car code <b className="num">{c.car_code}</b>: quote it when you call or chat with us.</p>}
              {/* r48 conversion: the whole price at a glance (no arithmetic changes: these are the car's own rates and deposit),
                  one tap straight to the request for someone who has decided, and what protects them, beside the button */}
              {!c.guideline_rates && <ul className="car-top__clear small" data-testid="car-price-clarity">
                {CC.priceClarity(c, { monthDays: t.monthDays!, hst: t.hst! }).map((x) => <li key={x}>{x}</li>)}
              </ul>}
              {c.taking_requests ? <p className="car-top__go"><a className="btn btn--primary btn--lg" href="#dates">{CC.CTA.check}</a>{!c.is_sample && <Link prefetch={false} className="btn btn--ghost btn--lg" href={`/book/${c.slug}`} rel="nofollow" data-testid="car-request-direct">{CC.CTA.direct}</Link>}</p> : <p className="alert alert--info"><span>{CC.CTA.bookedUp} <a className="link" href="#h-sim">{CC.CTA.similarReady}</a>.</span></p>}
              {c.taking_requests && <KitTrust items={CC.TRUST as never} />}
              {c.popular && !c.is_sample && <p className="small car-top__popular" data-testid="car-popular"><b>{CC.POPULAR.lead}</b> {CC.POPULAR.body} <a className="link" href="#h-sim">{CC.POPULAR.link}</a> {CC.POPULAR.after}</p>}
              {c.is_sample
                ? <p className="small car-top__example-note" data-testid="example-car-note">{CC.EXAMPLE_NOTE}</p>
                : <p className="small muted">{CC.REQUEST_NOTE}</p>}
            </div>
          </div>
        </div>
      </section>

      <nav className="car-nav" aria-label="On this page"><div className="wrap"><ul>
        {/* "Dates and price" only when the booking box is there (a car closed to new bookings has no #dates) */}
        {CC.NAV.filter(([id]) => id !== 'dates' || c.taking_requests).map(([id, l]) => <li key={id}><a href={`#${id}`}>{l}</a></li>)}
      </ul></div></nav>

      <div className="wrap car-body">
        <div className="car-body__main">
          <section id="rates" className="car-sec" aria-labelledby="h-rates">
            <h2 className="d2" id="h-rates">Rates</h2>
            <dl className="rates" data-testid={CC.rates(c, F).tiers ? 'rates-tiers' : undefined}>
              {CC.rates(c, F).rows.map(([k, v, n]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd><dd className="rates__n">{n}</dd></div>)}
            </dl>
            <p className="small muted measure">{CC.rates(c, F).note}</p>
            {c.guideline_rates && <p className="small measure" data-testid="guideline-rates">{CC.rates(c, F).guideline}</p>}
          </section>

          {c.taking_requests && (
            // the anchor of "Check dates and price" and "Change dates" stays in the page whether the booking box has
            // streamed in or not
            <div id="dates">
            <Suspense fallback={<section className="car-sec"><h2 className="d2">Dates and price</h2><div className="skeleton sk-img" /></section>}>
              <CarBooking vehicleId={c.vehicle_id} slug={c.slug} name={name(c)} deliveryFee={c.delivery_fee_cents} pickupFee={c.pickup_fee_cents}
                rates={{ daily: c.daily_rate_cents, weekend: c.weekend_rate_cents, weekly: c.weekly_rate_cents, monthly: c.monthly_rate_cents, multi: c.multi_day_rate_cents ?? null }}
                maxDays={f.max_rental_days} noticeMinutes={f.booking_min_notice_minutes} tokens={tokens} allowsYoung={c.allows_18_to_20} isSample={!!c.is_sample} instantBook={c.instant_book === true} gate={f.phone_gate ?? null} />
            </Suspense>
            </div>
          )}

          <section id="specs" className="car-sec" aria-labelledby="h-specs">
            <h2 className="d2" id="h-specs">Specs</h2>
            <div className="grid specs-grid">
              <table className="spec c-6"><caption className="vh">Vehicle</caption><tbody>
                {CC.specs(c, classText).vehicle.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
              </tbody></table>
              <table className="spec c-6"><caption className="vh">Driving</caption><tbody>
                {CC.specs(c, classText).driving.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
              </tbody></table>
            </div>
            {c.features.length > 0 && <><h3 className="d4 specs-feat">{CC.specs(c, classText).featuresTitle}</h3><ul className="featlist">{c.features.map((x) => <li key={x}>{x}</li>)}</ul></>}
            <p className="xs muted">{CC.specs(c, classText).photosNote}</p>
          </section>

          <section id="included" className="car-sec" aria-labelledby="h-inc">
            <h2 className="d2" id="h-inc">{CC.included(c, F).title}</h2>
            <div className="twofacts">
              {[CC.included(c, F).km, CC.included(c, F).deposit].map((x) => <div key={x.h}><p className="twofacts__n num" data-count>{x.n}</p><h3>{x.h}</h3><p className="muted small">{x.body}</p></div>)}
            </div>
          </section>

          <section id="need" className="car-sec" aria-labelledby="h-need">
            <h2 className="d2" id="h-need">What you need</h2>
            <table className="spec"><tbody>
              {CC.need(c, F, { ydA, ydB, addPerDay }).map(([k, v, id]) => <tr key={k}><th scope="row">{k}</th><td data-testid={id}>{v}</td></tr>)}
            </tbody></table>
            <p><Link className="link link--go" href="/requirements">{CC.NEED_LINK} <Icon name="arrow" /></Link></p>
          </section>

          <section id="coverage" className="car-sec" aria-labelledby="h-cover">
            <h2 className="d2" id="h-cover">Coverage</h2>
            {c.insurance_included
              ? <p className="measure" data-testid="coverage-included">{CC.coverage(c, F, cover).included}</p>
              : <><p className="measure">{CC.coverage(c, F, cover).intro}</p>
            <ol className="cover__opts cover__opts--row">{CC.coverage(c, F, cover).options.map((o) => <li key={o.title}><span className="cover__n">{o.n}</span><h3>{o.title}</h3><p className="muted small">{o.body}</p></li>)}</ol></>}
            <p className="small measure">{CC.coverage(c, F, cover).damage} <Link className="link" href="/requirements#coverage">{CC.coverage(c, F, cover).more}</Link>.</p>
          </section>

          <section id="delivery" className="car-sec" aria-labelledby="h-del">
            <h2 className="d2" id="h-del">{CC.delivery(c, F, del).title}</h2>
            <table className="spec"><tbody>
              {CC.delivery(c, F, del).rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
            </tbody></table>
            <p className="small muted measure">{CC.delivery(c, F, del).note} <Link className="link" href="/delivery">{CC.delivery(c, F, del).more}</Link>.</p>
          </section>

          <section id="cancel" className="car-sec" aria-labelledby="h-can">
            <h2 className="d2" id="h-can">{CC.cancelling(F).title}</h2>
            <table className="spec spec--num"><tbody>
              {CC.cancelling(F).rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
            </tbody></table>
            <p className="small muted measure">{CC.cancelling(F).note} <Link className="link" href="/cancellation-policy">{CC.cancelling(F).more}</Link>.</p>
          </section>

          {sum && sum.count > 0 && (
            <section id="reviews" className="car-sec" aria-labelledby="h-rv" data-testid="car-reviews">
              <h2 className="d2" id="h-rv">{CC.reviewsHead(sum, !!own).title}</h2>
              <p className="small muted">{CC.reviewsHead({ ...sum, rentals: own?.rentals ?? null }, !!own).line}</p>
              <ReviewList s={sum} />
            </section>
          )}

          <DepthSections d={depth} />

          <section id="questions" className="car-sec" aria-labelledby="h-q">
            <h2 className="d2" id="h-q">{CC.questionsTitle(c)}</h2>
            <Faq items={faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }))} compact />
          </section>
        </div>
      </div>

      <section className="section on-grey" aria-labelledby="h-sim">
        <div className="wrap">
          {hubs.places.length > 0 && <nav className="car-landing" aria-label="Delivered to"><p className="small muted">Delivered to</p><ul className="chips">{hubs.places.slice(0, 10).map((p) => <li key={p.path}><Link prefetch={false} className="chip" href={p.path}>{c.make} {c.model} rental in {p.name}</Link></li>)}</ul></nav>}
          {landing.length > 0 && <nav className="car-landing" aria-label="Rent in your area or your way"><ul className="chips">{landing.map((l) => <li key={l.slug}><Link prefetch={false} className="chip" href={l.path}>{l.kind === 'location' ? `Car rental in ${l.name}` : `${l.name} in ${s.city}`}</Link></li>)}</ul></nav>}
          <div className="section-head"><h2 className="d2" id="h-sim">{CC.similarTitle(c)}</h2><Link className="link link--go" href={c.model_hub_path}>More {c.make} {c.model} <Icon name="arrow" /></Link> <Link className="link link--go" href="/cars">See every car <Icon name="arrow" /></Link></div>
          <ul className="fleet-grid fleet-grid--3">{similar.map((x) => <li key={x.slug}><CarCard c={x} labels={labels} photosMax={cardPhotoCap(f.phone_gate)} /></li>)}</ul>
        </div>
      </section>
      {/* r48: the other services on the car page too */}
      {!c.is_sample && <ServicePromo exclude="rental" pageKey={c.canonical_path} title="More from CarmaCars" />}
      {c.taking_requests && <BookBar name={name(c)} daily={c.daily_rate_cents} slug={c.slug} />}
    </div>
  );
}
