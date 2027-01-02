import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from '@/components/Link';
import { CarCard } from '@/components/CarCard';
import { Faq } from '@/components/Faq';
import { JsonLd } from '@/components/JsonLd';
import { getSeoPage, getSeoPages } from '@/features/seo/data';
import { inSearch } from '@/features/seo/scope';
import { getEvent, getEvents } from '@/features/events/data';
import { getAirport, getAirports } from '@/features/airports/data';
import { requestHref } from '@/features/vehicles/parts';
import { GlanceBand } from '@/features/seo/Depth';
import { factStat } from '@/features/seo/board';
import { pickSimilar } from '@/features/seo/steer';
import { faqLd } from '@/features/seo/meta';
import { ServicePromo } from '@/features/services/ServicePromo';
import { money } from '@/lib/format';
import { getClasses, getFacts, getFleet, getSettings, siteUrl } from '@/lib/site';
import type { CarRow } from '@/lib/types';
import { localizedIndexable, translator } from './catalog';
import { rpc } from '@/lib/db/repo';
import { generationPath, yearPage, yearPlacePage } from '@/features/vehicles/data';
import { termTree } from '@/features/vehicles/twin';
import { getBundle, getLang, getLanguages, langAlternates, type Lang } from './data';
import '@/styles/seo.css';
import '@/styles/vehicles.css';

// The language versions of the search pages (release 36, part 2; migration 2004): /<lang>/car-rental/<landing page>,
// /<lang>/events/<event>, /<lang>/airport-car-rental/<code> and the language hub /<lang>. Built from the page's data and
// the translated templates; a string not translated yet shows in English, and a language under the coverage setting
// is noindex (Program settings seo_i18n_min_coverage_bps). Edge copy only.
export type Kind = 'landing' | 'event' | 'airport' | 'hub' | 'vehicle';
interface Built { lang: Lang; english: string; title: string; description: string; h1: string; lead: string[]; facts: Array<[string, string]>; cars: CarRow[]; want: string;
  faq: Array<{ question: string; answer: string }>; links: Array<{ href: string; label: string }>; linksTitle: string; missing: number; t: ReturnType<typeof translator>['t'] }

/** A language page's data and words (the website's page and the app's native page, REQ-844). */
export async function localizedBuild(code: string, kind: Kind, slug: string): Promise<Built | null> {
  const lang = await getLang(code);
  if (!lang) return null;
  const [strings, s, f, fleet] = await Promise.all([getBundle(code), getSettings(), getFacts(), getFleet().catch(() => [] as CarRow[])]);
  const { t, missing } = translator(strings);
  const brand = s.brand_name;
  const real = fleet.filter((c) => !c.is_sample && c.daily_rate_cents > 0);
  const lo = real.length ? Math.min(...real.map((c) => c.daily_rate_cents)) : null;
  // REQ-815: the weekly price beside the daily one, only where its words are translated (a page with a missing string is not indexed)
  const week = (cents: number | null) => (cents && strings['facts.week'] ? [[t('facts.week'), money(cents)] as [string, string]] : []);
  const weekLo = real.length ? Math.min(...real.map((c) => c.weekly_rate_cents)) : null;
  const deps = f.deposit_tiers_cents ?? [];
  const req = [t('req.age', { age: f.min_renter_age }), ...(deps.length ? [t('req.deposit', { min: money(Math.min(...deps)), max: money(Math.max(...deps)) })] : []), t('req.bring')];
  const faq = [{ question: t('faq.pay_q'), answer: t('faq.pay_a') }, { question: t('faq.deliver_q'), answer: t('faq.deliver_a') }];
  const base: Omit<Built, 'english' | 'title' | 'description' | 'h1' | 'lead' | 'facts' | 'cars' | 'want' | 'links' | 'linksTitle' | 'missing'> = { lang, t, faq };
  let out: Built | null = null;
  if (kind === 'landing') {
    const p = await getSeoPage(slug);
    if (!p || !p.indexable) return null;
    const place = p.name.replace(/ \(.*\)$/, '');
    const h1 = p.kind === 'location' ? t('landing.h1_location', { place }) : t('landing.h1', { name: p.name, brand });
    const lead = [t('landing.lead', { brand }), ...(p.min_daily_cents !== null ? [t('landing.prices', { count: p.car_count, price: money(p.min_daily_cents), week: money(p.min_weekly_cents ?? p.min_daily_cents * 7) })] : []), ...req];
    out = { ...base, english: `/car-rental/${slug}`, title: `${h1} | ${brand}`, description: lead[0]!, h1, lead, cars: p.cars.length ? p.cars : fleet, want: place,
      facts: [...(p.min_daily_cents !== null ? [[t('facts.from'), money(p.min_daily_cents)] as [string, string]] : []), ...week(p.min_weekly_cents), ...(p.min_delivery_cents ? [[t('facts.delivery'), money(p.min_delivery_cents)] as [string, string]] : [])],
      links: [], linksTitle: '', missing: 0 };
  } else if (kind === 'event') {
    const e = await getEvent(slug);
    if (!e) return null;
    const when = e.starts_on && (e.ends_on ?? e.starts_on) >= new Date().toISOString().slice(0, 10) ? `${e.starts_on}${e.ends_on && e.ends_on !== e.starts_on ? ` / ${e.ends_on}` : ''}` : t('event.usually', { months: e.usual_months });
    const h1 = t('event.h1', { event: e.name });
    out = { ...base, english: `/events/${slug}`, title: `${h1} | ${brand}`, description: t('event.lead', { event: e.name, when, venue: e.venue, brand }), h1,
      lead: [t('event.lead', { event: e.name, when, venue: e.venue, brand }), ...req], cars: fleet, want: e.name,
      facts: [[t('facts.when'), when], [t('facts.venue'), e.venue], ...(lo ? [[t('facts.from'), money(lo)] as [string, string]] : []), ...week(weekLo)], links: [], linksTitle: '', missing: 0 };
  } else if (kind === 'airport') {
    const a = await getAirport(slug);
    if (!a) return null;
    const h1 = t('airport.h1', { airport: `${a.name} (${a.code})` });
    out = { ...base, english: `/airport-car-rental/${slug}`, title: `${h1} | ${brand}`.slice(0, 90), description: t('airport.lead', { brand }), h1,
      lead: [t('airport.lead', { brand }), ...(a.delivery_from_cents ? [t('airport.fee', { price: money(a.delivery_from_cents) })] : []), ...req], cars: fleet, want: a.code,
      facts: [...(a.delivery_from_cents ? [[t('facts.delivery'), money(a.delivery_from_cents)] as [string, string]] : []), ...(lo ? [[t('facts.from'), money(lo)] as [string, string]] : []), ...week(weekLo)], links: [], linksTitle: '', missing: 0 };
  } else if (kind === 'vehicle') {
    // r37 (2302), REQ-678 (5992): slug is the English path (/cars/<make>/<model>/<year>[/<place>] or /t/<term>/<make>/<model>/<year>);
    // only a path a real car backs has a language version (public.vehicle_language_ok); an old trim address redirects to its year
    const seg = slug.split('/').filter(Boolean);
    const head = seg[0] === 't' ? 2 : 1;
    // REQ-848: an older year of a generation answers 301 with the language version of the run's newest year
    const gen = await generationPath(slug);
    if (gen) permanentRedirect(`/${code}${gen}`);
    if (!(await rpc('vehicle_language_ok', { p_path: slug }).catch(() => false))) {
      const year = `/${seg.slice(0, head + 3).join('/')}`;
      if (seg.length > head + 3 && year !== slug && (await rpc('vehicle_language_ok', { p_path: year }).catch(() => false))) permanentRedirect(`/${code}${year}`);
      return null;
    }
    const service = seg[0] === 't' ? (await termTree(seg[1]!)).term : null;
    const [make, model, year, place] = seg.slice(head);
    const at = place ? await yearPlacePage(make!, model!, year!, place) : null;
    if (place && (!at || 'redirect' in at)) return null;
    const p = at && !('redirect' in at) ? at : await yearPage(make!, model!, year!);
    const car = `${p.year} ${p.make.name} ${p.model.name}`;
    const pl = at && !('redirect' in at) ? at.city.name : '';
    const h1 = service ? t('vehicle.h1_service', { service: service.name, car }) : pl ? t('vehicle.h1_place', { car, place: pl }) : t('vehicle.h1', { car });
    const own = p.inventory.exact.filter((c) => !c.is_sample);
    const from = own.length ? Math.min(...own.map((c) => c.daily_rate_cents).filter((x) => x > 0)) : null;
    const lead = [service ? t('vehicle.lead_service', { service: service.name, car, brand }) : t('vehicle.lead', { brand, car }), ...(service ? [] : req)];
    out = { ...base, english: slug, title: `${h1} | ${brand}`.slice(0, 90), description: lead[0]!, h1, lead, cars: own.length ? own : fleet, want: car,
      facts: [...(from && Number.isFinite(from) ? [[t('facts.from'), money(from)] as [string, string]] : []), ...week(from ? Math.min(...own.map((c) => c.weekly_rate_cents)) : null)], links: [], linksTitle: '', missing: 0 };
  } else {
    const [pages, events, airports] = await Promise.all([getSeoPages().catch(() => []), getEvents(), getAirports()]);
    const h1 = t('hub.h1', { language: lang.native_name });
    out = { ...base, english: '/', title: `${h1} | ${brand}`, description: t('hub.lead', { brand, language: lang.native_name }), h1, lead: [t('hub.lead', { brand, language: lang.native_name })],
      cars: fleet, want: '', facts: lo ? [[t('facts.from'), money(lo)], ...week(weekLo)] : [],
      links: [...pages.filter((p) => p.indexable).map((p) => ({ href: `/${code}/car-rental/${p.slug}`, label: p.kind === 'location' ? t('landing.h1_location', { place: p.name.replace(/ \(.*\)$/, '') }) : p.name })),
        ...events.map((e) => ({ href: `/${code}/events/${e.slug}`, label: t('event.h1', { event: e.name }) })),
        ...airports.map((a) => ({ href: `/${code}/airport-car-rental/${a.code.toLowerCase()}`, label: t('airport.h1', { airport: a.code }) }))], linksTitle: t('hub.pages'), missing: 0 };
  }
  out.missing = missing.size;
  return out;
}

const pathOf = (code: string, b: Built) => (b.english === '/' ? `/${code}` : `/${code}${b.english}`);
export async function localizedMeta(code: string, kind: Kind, slug = ''): Promise<Metadata> {
  const b = await localizedBuild(code, kind, slug);
  if (!b) return {};
  const base = siteUrl();
  // REQ-1522: the language version of a car in a place or of a search term is a thin page like its English one
  const listed = await inSearch(pathOf(code, b), (strong) => !strong || !/^\/(t\/|cars\/[^/]+\/[^/]+\/[^/]+\/)/.test(b.english));
  const alternates = b.english === '/' ? { canonical: base + pathOf(code, b) } : { canonical: base + pathOf(code, b), languages: await langAlternates(b.english, base) };
  return { title: b.title, description: b.description.slice(0, 165), alternates, robots: listed && localizedIndexable(b.lang.ready, b.missing) ? undefined : { index: false, follow: true },
    openGraph: { title: b.title, description: b.description.slice(0, 165), url: base + pathOf(code, b), locale: b.lang.hreflang.replace('-', '_') } };
}

export async function LocalizedPage({ code, kind, slug = '' }: { code: string; kind: Kind; slug?: string }) {
  const b = await localizedBuild(code, kind, slug);
  if (!b) notFound();
  const [classes, langs] = await Promise.all([getClasses(), getLanguages()]);
  const labels = Object.fromEntries(classes.map((x) => [x.code, x.label]));
  const t = b.t;
  const cars = pickSimilar([...b.cars].sort((x, y) => x.daily_rate_cents - y.daily_rate_cents), 6, pathOf(code, b));
  return (
    <div className="p-landing" data-page="language" lang={b.lang.hreflang} dir={b.lang.dir} data-i18n-missing={b.missing}>
      <JsonLd graph={[faqLd(b.faq)]} />
      <section className="page-head on-dark">
        <div className="wrap">
          <h1 className="d1 landing__h1">{b.h1}</h1>
          {b.lead.map((p, i) => <p key={i} className="lead muted">{p}</p>)}
          <p className="row landing__cta"><Link prefetch={false} className="btn btn--primary btn--lg" href={requestHref(b.want || 'a car')} rel="nofollow">{t('common.request')}</Link>
            <Link prefetch={false} className="btn btn--ghost btn--lg" href={b.english} hrefLang="en-CA" lang="en-CA">{t('common.read_english')}</Link></p>
        </div>
      </section>
      <GlanceBand stats={b.facts.map(factStat)} name={b.h1} />
      <section className="section--tight" id="cars" aria-labelledby="h-cars">
        <div className="wrap">
          <div className="section-head"><h2 className="d2" id="h-cars">{t('common.cars_ready')}</h2></div>
          <ul className="fleet-grid fleet-grid--3">{cars.map((c) => <li key={c.slug}><CarCard c={c} labels={labels} /></li>)}</ul>
          <div className="vp-request" data-testid="request-exact"><div><h3 className="d4">{t('common.request_exact')}</h3><p className="small muted">{t('common.request_exact_text')}</p></div>
            <Link prefetch={false} className="btn btn--primary" href={requestHref(b.want || 'a car')} rel="nofollow">{t('common.request')}</Link></div>
        </div>
      </section>
      <div className="wrap landing__body">
        <section className="car-sec" aria-labelledby="h-faq"><h2 className="d2" id="h-faq">{t('common.questions')}</h2><Faq items={b.faq} /></section>
        {b.links.length > 0 && <section className="car-sec landing__links" aria-labelledby="h-more"><h2 className="d2" id="h-more">{b.linksTitle}</h2>
          <nav aria-label={b.linksTitle}><ul className="linklist landing__cols">{b.links.map((l) => <li key={l.href}><Link prefetch={false} className="link" href={l.href}>{l.label}</Link></li>)}</ul></nav></section>}
        <nav aria-label="Languages" className="small"><ul className="chips">{langs.filter((l) => l.ready || l.code === code).map((l) => <li key={l.code}><Link prefetch={false} className="chip" hrefLang={l.hreflang} lang={l.hreflang} href={b.english === '/' ? `/${l.code}` : `/${l.code}${b.english}`}>{l.native_name}</Link></li>)}
          <li><Link prefetch={false} className="chip" hrefLang="en-CA" lang="en-CA" href={b.english}>English</Link></li></ul></nav>
        <p className="xs muted" data-testid="machine-note">{t('common.machine_note')}</p>
        <p className="small muted">{t('common.no_payment')}</p>
      </div>
      {/* REQ-076: every offer on every search page, named in the page's language */}
      <div lang={b.lang.hreflang}><ServicePromo pageKey={pathOf(code, b)} n={8} title={t('offers.title')} names={{ rental: t('offers.rental'), monthly: t('offers.monthly'), replacement: t('offers.replacement'),
        chauffeur: t('offers.chauffeur'), trackers: t('offers.trackers'), owner: t('offers.owner'), bodyshop: t('offers.bodyshop'), detailing: t('offers.detailing') }} /></div>
    </div>
  );
}
