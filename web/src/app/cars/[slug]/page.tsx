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
import { deliveryFrom, fill, getClasses, getFacts, getFleet, getSettings, getTokens, listItems, photoUrl, siteUrl } from '@/lib/site';
import type { CarPage as Car } from '@/lib/types';
import { makePage, type MakePage } from '@/features/vehicles/data';
import { MakeView, makeMeta } from '@/features/vehicles/views';
import { buildDepth, parseL100 } from '@/features/seo/depth';
import { depthCar, getDepthFacts, getMaintenance, getSpecs } from '@/features/seo/depth-data';
import { DepthSections } from '@/features/seo/Depth';
import { primaryPhoto } from '@/lib/photo-order';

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
const name = (c: Car) => `${c.make} ${c.model}`;
// 0093: a car whose year is not confirmed yet is named without it ("Year confirmed when you book")
const yr = (c: Car) => (c.year ? `${c.year} ` : '');
// 0093: the lowest price a day (a car priced in tiers is cheapest at 7 days or more)
const fromDay = (c: Car) => Math.min(c.daily_rate_cents, c.long_term_rate_cents ?? c.daily_rate_cents);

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
const driveOf = (d: string | null) => (!d ? null : /all.?wheel|awd/i.test(d) ? 'All-wheel drive' : /four.?wheel|4wd|4x4/i.test(d) ? 'Four-wheel drive'
  : /front.?wheel|fwd/i.test(d) ? 'Front-wheel drive' : /rear.?wheel|rwd/i.test(d) ? 'Rear-wheel drive' : d);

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
  const consumption = typeof c.specs.consumption === 'string' ? c.specs.consumption : null;
  const bags = typeof c.specs.luggage_bags === 'number' ? c.specs.luggage_bags : c.luggage ? Number(c.luggage) : null;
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
            <h1 className="d1 car-top__name"><span>{c.make}</span> {c.model}{c.guideline_rates && c.trim ? ` ${c.trim}` : ''}{c.seo_mark ? ` (${c.seo_mark})` : ''}</h1>
            <p className="lead muted">{[c.year, c.trim].filter(Boolean).join(' ')}{c.colour ? `${c.year || c.trim ? ', ' : ''}${c.colour}` : ''}{c.year || c.trim || c.colour ? '. ' : ''}For rent in {s.city}.{c.year_approximate ? ' Year confirmed when you book.' : ''}</p>
            {(c.insurance_included || c.no_credit_card) && (
              <ul className="car-top__perks" data-testid="car-perks">
                {c.insurance_included && <li className="perk" data-testid="badge-insurance">Insurance included: no personal auto policy needed</li>}
                {c.no_credit_card && <li className="perk" data-testid="badge-no-credit-card">No credit card needed: debit accepted</li>}
              </ul>
            )}
            {(c.description ?? '').split(/\n{2,}/).filter(Boolean).map((x, i) => <p key={i} className="car-top__blurb">{x}</p>)}
            <dl className="keyspecs">
              {c.seats ? <div><dt>Seats</dt><dd className="num">{c.seats}</dd></div> : null}
              <div><dt>Gearbox</dt><dd>{/^automatic/i.test(c.transmission ?? '') ? 'Automatic' : c.transmission}</dd></div>
              <div><dt>{ev ? 'Power' : 'Fuel'}</dt><dd>{ev ? 'Electric' : FUEL_LABEL[c.fuel] ?? c.fuel}</dd></div>
              <div><dt>Km a day</dt><dd className="num">{c.km_allowance_per_day}</dd></div>
            </dl>
            <div className="car-top__cta">
              <p className="car-top__price"><span className="small muted">From</span> <b className="num" data-testid="car-from-price">{money(fromDay(c))}</b> <span className="small muted">a day</span></p>
              {c.guideline_rates && <p className="small muted" data-testid="guideline-note">Guideline rates; final price confirmed after review.</p>}
              {c.car_code && <p className="small muted" data-testid="car-code">Car code <b className="num">{c.car_code}</b>: quote it when you call or chat with us.</p>}
              {/* r48 conversion: the whole price at a glance (no arithmetic changes: these are the car's own rates and deposit),
                  one tap straight to the request for someone who has decided, and what protects them, beside the button */}
              {!c.guideline_rates && <ul className="car-top__clear small" data-testid="car-price-clarity">
                {c.weekly_rate_cents > 0 && <li><b className="num">{money(c.weekly_rate_cents)}</b> a week</li>}
                {c.monthly_rate_cents > 0 && <li><b className="num">{money(c.monthly_rate_cents)}</b> for {t.monthDays} days</li>}
                {c.deposit_cents > 0 && <li><b className="num">{money(c.deposit_cents)}</b> deposit before pickup, never when you book</li>}
                <li>Before {t.hst} HST. Your offer shows the full total before you pay.</li>
              </ul>}
              {c.taking_requests ? <p className="car-top__go"><a className="btn btn--primary btn--lg" href="#dates">Check dates and price</a>{!c.is_sample && <Link prefetch={false} className="btn btn--ghost btn--lg" href={`/book/${c.slug}`} rel="nofollow" data-testid="car-request-direct">Request this car</Link>}</p> : <p className="alert alert--info"><span>Booked up for now. <a className="link" href="#h-sim">Similar cars are ready to book</a>.</span></p>}
              {c.taking_requests && <KitTrust items={[['shield', 'No payment to request'], ['clock', 'A person confirms the car and the price'], ['card', 'Pay only after you approve the offer'], ['star', 'Every fee shown before you pay']]} />}
              {c.popular && !c.is_sample && <p className="small car-top__popular" data-testid="car-popular"><b>Popular:</b> this car is in high demand. <a className="link" href="#h-sim">See similar cars</a> ready for your dates.</p>}
              {c.is_sample
                ? <p className="small car-top__example-note" data-testid="example-car-note">This is an example of the cars we rent. Send your dates and we suggest a similar real car with its price. Nothing is booked or charged.</p>
                : <p className="small muted">Request to book: no payment until we confirm and you approve. Signed in with a complete profile and a verified licence, you can book instantly and pay now.</p>}
            </div>
          </div>
        </div>
      </section>

      <nav className="car-nav" aria-label="On this page"><div className="wrap"><ul>
        {/* "Dates and price" only when the booking box is there (a car closed to new bookings has no #dates) */}
        {[['rates', 'Rates'], ['dates', 'Dates and price'], ['specs', 'Specs'], ['need', 'Requirements'], ['coverage', 'Coverage'], ['delivery', 'Delivery'], ['cancel', 'Cancelling'], ['questions', 'Questions']].filter(([id]) => id !== 'dates' || c.taking_requests).map(([id, l]) => <li key={id}><a href={`#${id}`}>{l}</a></li>)}
      </ul></div></nav>

      <div className="wrap car-body">
        <div className="car-body__main">
          <section id="rates" className="car-sec" aria-labelledby="h-rates">
            <h2 className="d2" id="h-rates">Rates</h2>
            {c.multi_day_rate_cents ? (
              // 0093: a car priced in tiers (a partner's rates): 1 to 2 days, 3 to 6 days, 7 days or more, a day
              <dl className="rates" data-testid="rates-tiers">
                <div><dt>1 to 2 days</dt><dd className="num">{money(c.daily_rate_cents)}</dd><dd className="rates__n">a day, any day of the week</dd></div>
                <div><dt>3 to 6 days</dt><dd className="num">{money(c.multi_day_rate_cents)}</dd><dd className="rates__n">a day</dd></div>
                <div><dt>7 days or more</dt><dd className="num">{money(c.long_term_rate_cents ?? Math.round(c.weekly_rate_cents / 7))}</dd><dd className="rates__n">{F(`a day; ${money(c.weekly_rate_cents)} a week`)}</dd></div>
                <div><dt>Monthly</dt><dd className="num">{money(c.monthly_rate_cents)}</dd><dd className="rates__n">{F('{{monthDays}} days; a longer rental pays it for each {{monthDays}} days')}</dd></div>
              </dl>
            ) : (
            <dl className="rates">
              <div><dt>Daily</dt><dd className="num">{money(c.daily_rate_cents)}</dd><dd className="rates__n">Monday to Thursday, and Sunday</dd></div>
              <div><dt>Weekend day</dt><dd className="num">{money(c.weekend_rate_cents)}</dd><dd className="rates__n">Days starting Friday or Saturday</dd></div>
              <div><dt>Weekly</dt><dd className="num">{money(c.weekly_rate_cents)}</dd><dd className="rates__n">{F(`${money(Math.round(c.weekly_rate_cents / 7))} a day for {{weekFrom}} to {{maxDaysLess1}} days`)}</dd></div>
              <div><dt>Monthly</dt><dd className="num">{money(c.monthly_rate_cents)}</dd><dd className="rates__n">{F('{{monthDays}} days; a longer rental pays it for each {{monthDays}} days')}</dd></div>
            </dl>
            )}
            <p className="small muted measure">{c.multi_day_rate_cents
              ? F('A day is 24 hours from your pickup time, and a part day counts as a day. A trip is never charged more than the weekly rate for 6 days or less. Rates are before {{hst}} HST.')
              : F('A day is 24 hours from your pickup time, and a part day counts as a day. Trips of 1 to {{weekFromLess1}} days are capped at the weekly rate, and {{weekFrom}} to {{maxDaysLess1}} days at the monthly rate. Rates are before {{hst}} HST.')}</p>
            {c.guideline_rates && <p className="small measure" data-testid="guideline-rates">Guideline rates; final price confirmed after review. We check the driver, the car and how it will be used, and your offer shows the price before you pay anything.</p>}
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
                <tr><th scope="row">Model year</th><td>{c.year ?? 'Confirmed when you book'}</td></tr>
                {c.trim && <tr><th scope="row">Trim</th><td>{c.trim}</td></tr>}
                {c.body_style && <tr><th scope="row">Body</th><td>{c.body_style}</td></tr>}
                {c.colour && <tr><th scope="row">Colour</th><td>{c.colour}</td></tr>}
                {c.seats ? <tr><th scope="row">Seats</th><td>{c.seats}</td></tr> : null}
                {c.doors && <tr><th scope="row">Doors</th><td>{c.doors}</td></tr>}
              </tbody></table>
              <table className="spec c-6"><caption className="vh">Driving</caption><tbody>
                <tr><th scope="row">Transmission</th><td>{c.transmission}</td></tr>
                {drive && <tr><th scope="row">Drive</th><td>{drive}</td></tr>}
                <tr><th scope="row">{ev ? 'Power' : 'Fuel'}</th><td>{FUEL_LABEL[c.fuel]}</td></tr>
                {consumption && <tr><th scope="row">{ev ? 'Range' : 'Consumption'}</th><td>{consumption}</td></tr>}
                {bags && <tr><th scope="row">Luggage</th><td>{bags} large {bags === 1 ? 'bag' : 'bags'}</td></tr>}
                <tr><th scope="row">Classes</th><td>{classText}</td></tr>
              </tbody></table>
            </div>
            {c.features.length > 0 && <><h3 className="d4 specs-feat">In this car</h3><ul className="featlist">{c.features.map((x) => <li key={x}>{x}</li>)}</ul></>}
            <p className="xs muted">Photos are representative. Colour, trim and features may differ.</p>
          </section>

          <section id="included" className="car-sec" aria-labelledby="h-inc">
            <h2 className="d2" id="h-inc">Kilometres and deposit</h2>
            <div className="twofacts">
              <div><p className="twofacts__n num" data-count>{c.km_allowance_per_day} km</p><h3>included each day</h3><p className="muted small">Your allowance is {c.km_allowance_per_day} km times the days you book, used however you like across the trip. Past that it is {money(c.overage_cents_per_km, { cents: true })} a kilometre.</p></div>
              <div><p className="twofacts__n num" data-count>{money(c.deposit_cents)}</p><h3>deposit before pickup</h3><p className="muted small">{F('Taken about {{depLead}} before pickup, never when you book. A hold on your card, not a charge, renewed on your card on a long rental. We release the balance within {{releaseDays}} after return.')}</p></div>
            </div>
          </section>

          <section id="need" className="car-sec" aria-labelledby="h-need">
            <h2 className="d2" id="h-need">What you need</h2>
            <table className="spec"><tbody>
              <tr><th scope="row">Age</th><td>{F('{{minAge}} or older at pickup')}</td></tr>
              <tr><th scope="row">Licence</th><td>{F('Ontario {{licence}}, valid for the whole rental')}</td></tr>
              <tr><th scope="row">Card</th><td data-testid="need-card">{c.no_credit_card ? 'No credit card needed: a credit or debit card in your name' : 'A credit card in your name'}</td></tr>
              {c.insurance_included && <tr><th scope="row">Insurance</th><td data-testid="need-insurance">Included: no personal auto policy needed</td></tr>}
              <tr><th scope="row">Young driver fee</th><td>{F(`${c.allows_18_to_20 && ydA !== null ? `${money(ydA)} a day for ages {{youngA}}, ` : ''}${ydB !== null ? `${money(ydB)} a day for ages {{youngB}}. ` : ''}No maximum.`)}</td></tr>
              {addPerDay !== null && <tr><th scope="row">Additional drivers</th><td>{F(`${money(addPerDay)} a day each ({{addDrvPct}} of the daily rate), no maximum. Each one meets the same rules and signs the agreement.`)}</td></tr>}
              <tr><th scope="row">At pickup</th><td>Your original licence and the card you paid with</td></tr>
            </tbody></table>
            <p><Link className="link link--go" href="/requirements">Requirements in full <Icon name="arrow" /></Link></p>
          </section>

          <section id="coverage" className="car-sec" aria-labelledby="h-cover">
            <h2 className="d2" id="h-cover">Coverage</h2>
            {c.insurance_included
              ? <p className="measure" data-testid="coverage-included">Insurance is included with this car: you do not need a personal auto policy, the OPCF 27 endorsement or credit card coverage. We confirm the coverage and any deductible in your offer.</p>
              : <><p className="measure">Third-party liability coverage is included in the rate. For damage to the {c.model} itself, have one of these in place before pickup.</p>
            <ol className="cover__opts cover__opts--row">{cover.map((o, i) => <li key={o.title}><span className="cover__n">Option {i + 1}</span><h3>{o.title}</h3><p className="muted small">{F(o.body)}</p></li>)}</ol></>}
            <p className="small measure">{F('If the car is damaged: under {{deductible}} you are billed the repair at cost. At {{deductible}} or more we claim on our fleet policy and you pay the {{deductible}} deductible.')} <Link className="link" href="/requirements#coverage">More on coverage</Link>.</p>
          </section>

          <section id="delivery" className="car-sec" aria-labelledby="h-del">
            <h2 className="d2" id="h-del">Pickup and delivery</h2>
            <table className="spec"><tbody>
              <tr><th scope="row">Delivered to an address</th><td>{deliveryFrom(c.delivery_fee_cents, f.delivery_min_cents) > 0 ? <><span className="num">{money(deliveryFrom(c.delivery_fee_cents, f.delivery_min_cents))}</span> plus distance from our location</> : 'Quoted with your offer'}</td></tr>
              <tr><th scope="row">Picked up from you at the end</th><td><span className="num">{money(c.pickup_fee_cents)}</span> plus distance</td></tr>
              <tr><th scope="row">{F('At {{airports}}')}</th><td>The same, plus distance. An airport surcharge may apply</td></tr>
              <tr><th scope="row">Collect it yourself</th><td>No charge, at our location{places?.owner_location ? ' or at the car owner’s location' : ''}</td></tr>
            </tbody></table>
            <p className="small muted measure">Delivery goes anywhere. We price the distance in your offer. Whichever you choose, we hand the car to you in person, check your licence and card, and walk around the car together. <Link className="link" href="/delivery">How delivery works</Link>.</p>
          </section>

          <section id="cancel" className="car-sec" aria-labelledby="h-can">
            <h2 className="d2" id="h-can">Cancelling</h2>
            <table className="spec spec--num"><tbody>
              <tr><th scope="row">{F('Within {{cGrace}} hours of booking, and {{cEarly}} hours or more before pickup')}</th><td>{F('{{c1}} back')}</td></tr>
              <tr><th scope="row">{F('{{cEarly}} hours or more before pickup')}</th><td>{F('{{c2}} back')}</td></tr>
              <tr><th scope="row">{F('{{cLate}} to {{cEarly}} hours before pickup')}</th><td>{F('{{c3}} back')}</td></tr>
              <tr><th scope="row">{F('Less than {{cLate}} hours, or a no-show')}</th><td>No refund</td></tr>
            </tbody></table>
            <p className="small muted measure">{F('The first row that fits applies. A non-refundable booking takes {{nonRef}} off the rental charge and is not refunded if you cancel. If we cancel, you get everything back.')} <Link className="link" href="/cancellation-policy">Cancellation policy</Link>.</p>
          </section>

          {sum && sum.count > 0 && (
            <section id="reviews" className="car-sec" aria-labelledby="h-rv" data-testid="car-reviews">
              <h2 className="d2" id="h-rv">{own ? 'Reviews of this car' : 'What renters say about CarmaCars'}</h2>
              <p className="small muted">{sum.count} {sum.count === 1 ? 'review' : 'reviews'} {own ? 'from renters of this car' : 'from our renters'}{sum.average !== null ? `, ${sum.average} out of 5 on average` : ''}. Each shows where we received it.{own?.rentals ? ` This car has completed ${own.rentals} rentals with us.` : ''}</p>
              <ReviewList s={sum} />
            </section>
          )}

          <DepthSections d={depth} />

          <section id="questions" className="car-sec" aria-labelledby="h-q">
            <h2 className="d2" id="h-q">Questions about the {c.model}</h2>
            <Faq items={faq.map((q) => ({ question: F(q.question), answer: F(q.answer) }))} compact />
          </section>
        </div>
      </div>

      <section className="section on-grey" aria-labelledby="h-sim">
        <div className="wrap">
          {hubs.places.length > 0 && <nav className="car-landing" aria-label="Delivered to"><p className="small muted">Delivered to</p><ul className="chips">{hubs.places.slice(0, 10).map((p) => <li key={p.path}><Link prefetch={false} className="chip" href={p.path}>{c.make} {c.model} rental in {p.name}</Link></li>)}</ul></nav>}
          {landing.length > 0 && <nav className="car-landing" aria-label="Rent in your area or your way"><ul className="chips">{landing.map((l) => <li key={l.slug}><Link prefetch={false} className="chip" href={l.path}>{l.kind === 'location' ? `Car rental in ${l.name}` : `${l.name} in ${s.city}`}</Link></li>)}</ul></nav>}
          <div className="section-head"><h2 className="d2" id="h-sim">{c.popular ? 'Popular: see similar cars' : 'Similar cars'}</h2><Link className="link link--go" href={c.model_hub_path}>More {c.make} {c.model} <Icon name="arrow" /></Link> <Link className="link link--go" href="/cars">See every car <Icon name="arrow" /></Link></div>
          <ul className="fleet-grid fleet-grid--3">{similar.map((x) => <li key={x.slug}><CarCard c={x} labels={labels} photosMax={cardPhotoCap(f.phone_gate)} /></li>)}</ul>
        </div>
      </section>
      {/* r48: the other services on the car page too */}
      {!c.is_sample && <ServicePromo exclude="rental" pageKey={c.canonical_path} title="More from CarmaCars" />}
      {c.taking_requests && <BookBar name={name(c)} daily={c.daily_rate_cents} slug={c.slug} />}
    </div>
  );
}
