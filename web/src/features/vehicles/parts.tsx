import { withArticle } from '@/lib/article';
import { carShown } from '@/features/vin/car-identity';
import Link from '@/components/Link';
import { ServicePromo } from '@/features/services/ServicePromo';
import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { BusinessInfo } from '@/features/seo/BusinessInfo';
import { alsoSearched } from '@/features/places/synonyms';
import { CarCard } from '@/components/CarCard';
import { Crumbs } from '@/components/Crumbs';
import { Faq } from '@/components/Faq';
import { studioName } from '@/features/car/studio';
import type { Trail } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { siteUrl } from '@/lib/site';
import type { CarRow } from '@/lib/types';
import { Availability } from './Availability';
import { photoLd, StockFigure, stockAlt, stockNote } from './photo';
import type { StockPhoto } from './stock-photos';
import { type Spec, type YearRow, dollars, fuelWord, list, paintFor, priceBasis, shapeFor, tripCosts, ratingText } from './content';

// The vehicle pages' parts (migration 0097): the head with the studio stand-in, the specs, the cost of driving, the
// years, similar models, our inventory with live availability and the request link, the questions.

export type Inventory = { exact: CarRow[]; same_model: CarRow[]; similar: CarRow[]; real_exact: number; lastmod: string | null };

/** The studio stand-in image for a page (the sample cars' drawing, the model's name behind the car). */
export function standIn(o: { path: string; group: string; vclass: string | null; model: string; paint?: string }) {
  return `/sample-photos/studio/${shapeFor(o.group, o.vclass)}/${o.paint ?? paintFor(o.path)}/lead/${encodeURIComponent(studioName(o.model) || 'CAR')}.svg`;
}

export function VehicleHead({ trail, h1, lead, img, alt, facts, cta = ['#inventory', 'See cars to rent'], photo = null, also }: { trail: Trail; h1: string; lead: string; img: string; alt: string; facts: Array<[string, string]>; cta?: [string, string]; photo?: StockPhoto | null;
  /** 2402: the synonyms of the page's service group, shown as one line ("Also searched as: ...") */
  also?: readonly string[] | null }) {
  const alsoLine = alsoSearched(also);
  return (
    <section className="page-head on-dark vp-head">
      <div className="wrap vp-head__grid">
        <div className="vp-head__text">
          <Crumbs trail={trail} />
          <h1 className="d1 vp-head__h1">{h1}</h1>
          <p className="lead muted">{lead}</p>
          {facts.length > 0 && <dl className="keyspecs vp-head__facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          <p className="vp-head__cta"><a className="btn btn--primary btn--lg" href={cta[0]}>{cta[1]}</a></p>
          {alsoLine && <p className="small muted vp-head__also" data-testid="also-searched">{alsoLine}</p>}
        </div>
        {/* 0149: the licensed photo of the model's generation with its credit (a photo of another year says so); else the studio drawing */}
        {photo ? <StockFigure p={photo} alt={stockAlt(photo)} className="vp-head__media" main note={stockNote(photo)} />
          : <figure className="vp-head__media photo photo--32">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt={alt} width={1800} height={1200} decoding="async" fetchPriority="high" />
          <figcaption className="car-card__sample">Representative image</figcaption>
        </figure>}
      </div>
    </section>
  );
}

/** The specs of one or more powertrains: a column each (a table that scrolls on a phone when there are several). */
/** The specs of the powertrains as rows (label, then a value per powertrain), only the rows some powertrain has. */
export function specRows(sp: Spec[], seats?: number | null): Array<[string, string[]]> {
  const rows: Array<[string, (x: Spec) => string]> = [
    ['Engine', (x) => x.engine], ['Drive', (x) => x.drive ?? ''], ['Transmission', (x) => x.trans ?? ''], ['Fuel', (x) => x.fuelWord],
    ...(seats ? [['Seats', () => String(seats)] as [string, (x: Spec) => string]] : []),
    ['City', (x) => (x.kwh100 ? '' : x.l100_city ? `${x.l100_city.toFixed(1)} L/100 km` : '')],
    ['Highway', (x) => (x.kwh100 ? '' : x.l100_hwy ? `${x.l100_hwy.toFixed(1)} L/100 km` : '')],
    ['Combined', (x) => ratingText(x)],
    ['Electric range', (x) => (x.ev_range_km ? `${x.ev_range_km} km` : '')],
    ['CO₂', (x) => (x.co2_g_km !== null ? `${x.co2_g_km} g/km` : '')],
    ['Cost to drive 100 km', (x) => dollars(x.cost100)]
  ];
  return rows.filter(([, f]) => sp.some((x) => f(x))).map(([k, f]) => [k, sp.map((x) => f(x) || 'See the trims')]);
}
export const SPECS_NONE = 'The trims and our cars are below, each with its own figures.';
/** The specs of one or more powertrains: a column each (a table that scrolls on a phone when there are several). */
export function SpecsTable({ sp, seats, caption }: { sp: Spec[]; seats?: number | null; caption: string }) {
  if (!sp.length) return <p className="small muted">{SPECS_NONE}</p>;
  const shown = specRows(sp, seats);
  if (sp.length === 1) {
    return <table className="spec" data-testid="vp-specs"><caption className="vh">{caption}</caption><tbody>{shown.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v[0]}</td></tr>)}</tbody></table>;
  }
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
      <table className="data vp-specs" data-testid="vp-specs"><caption className="vh">{caption}</caption>
        <thead><tr><th scope="col">Spec</th>{sp.map((x, i) => <th key={x.key} scope="col">Powertrain {i + 1}</th>)}</tr></thead>
        <tbody>{shown.map(([k, v]) => <tr key={k}><th scope="row">{k}</th>{sp.map((x, i) => <td key={x.key} data-label={`Powertrain ${i + 1}`}>{v[i]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** The cost of driving each rated powertrain (the website's CostBlock and the app). */
export function costTable(sp: Spec[], s: { gas_cents: number; premium_extra_cents: number; elec_cents: number }, name: string) {
  const rated = sp.filter((x) => x.cost100 !== null);
  if (!rated.length) return null;
  return { h: `Cost to drive the ${name}`,
    p: `From the EPA combined rating at ${list([...new Set(rated.map((x) => priceBasis(x, s)))])} (our current Toronto price setting). You return the car with the same ${rated.every((x) => x.fuel === 'electric') ? 'charge' : 'fuel'} it had at pickup, so this is what you pay for the driving.`,
    head: ['Powertrain', 'Uses', ...tripCosts(rated[0]!).map(([k]) => k)],
    rows: rated.map((x) => [[x.engine, x.drive].filter(Boolean).join(', '), ratingText(x), ...tripCosts(x).map(([, v]) => v)]) };
}
export function CostBlock({ sp, s, name }: { sp: Spec[]; s: { gas_cents: number; premium_extra_cents: number; elec_cents: number }; name: string }) {
  const c = costTable(sp, s, name);
  if (!c) return null;
  return (
    <section className="vp-sec" aria-labelledby="h-cost" data-testid="vp-cost">
      <h2 className="d3" id="h-cost">{c.h}</h2>
      <p className="small muted measure">{c.p}</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={c.h}>
        <table className="data"><thead><tr>{c.head.map((k, i) => <th key={k} scope="col" className={i > 1 ? 'r' : undefined}>{k}</th>)}</tr></thead>
          <tbody>{c.rows.map((r) => <tr key={r[0]}>{r.map((v, i) => (i === 0 ? <th key={i} scope="row">{v}</th> : <td key={i} className={i > 1 ? 'r' : undefined} data-label={c.head[i]}>{v}</td>))}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

/** A model year's row of the years table: combined use, powertrains (and their fuels), Canadian trims. */
export const yearCells = (y: YearRow): [string, string, string] => [
  [y.l100_min !== null ? (y.l100_min === y.l100_max ? `${Number(y.l100_min).toFixed(1)} L/100 km` : `${Number(y.l100_min).toFixed(1)} to ${Number(y.l100_max).toFixed(1)} L/100 km`) : '',
    y.kwh100_min !== null ? `from ${Number(y.kwh100_min).toFixed(1)} kWh/100 km` : ''].filter(Boolean).join(', ') || 'Figures by trim',
  `${y.powertrains || ''}${y.fuels.length ? ` (${y.fuels.map((f) => fuelWord(f).toLowerCase()).join(', ')})` : ''}`,
  y.trims.length ? y.trims.map((t) => t.name).join(', ') : ''];
export const YEARS_HEAD = ['Year', 'Combined use', 'Powertrains', 'Canadian trims'];
const YEARS_OPEN = 5;
/** A model's years: fuel use, powertrains and trims, each linking to its year page. */
export function YearsTable({ years, current, runs, caption }: { years: YearRow[]; current?: number | number[]; runs?: Array<{ last: number; years: number[] }>; caption: string }) {
  if (!years.length) return null;
  const here = (y: number) => (Array.isArray(current) ? current.includes(y) : y === current);
  // REQ-848: a year of a generation links to the generation's page (its newest year), where the older years answer 301
  const href = (y: YearRow) => { const r = runs?.find((x) => x.years.includes(y.year)); return r && r.last !== y.year ? years.find((x) => x.year === r.last)?.path ?? y.path : y.path; };
  const table = (rows: YearRow[], label: string) => (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="data" data-testid="vp-years"><caption className="vh">{label}</caption>
        <thead><tr>{YEARS_HEAD.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((y) => (
          <tr key={y.year} aria-current={here(y.year) ? 'page' : undefined}>
            <th scope="row">{here(y.year) ? <b>{y.year}</b> : <Link prefetch={false} className="link" href={href(y)}>{y.year}</Link>}</th>
            {yearCells(y).map((v, i) => <td key={i} data-label={YEARS_HEAD[i + 1]}>{v}</td>)}
          </tr>))}</tbody>
      </table>
    </div>);
  // the newest years stand open; the rest fold under one line (the Civic has 23 years), unless this page is about one of them
  const cut = years.length > YEARS_OPEN + 2 ? YEARS_OPEN : years.length;
  const older = years.slice(cut);
  return (
    <>
      {table(years.slice(0, cut), caption)}
      {older.length > 0 && (
        <div className="faq"><details open={older.some((y) => here(y.year))}>
          <summary>{older.length} older years, {older.at(-1)!.year} to {older[0]!.year}</summary>
          {table(older, `${caption}, ${older.at(-1)!.year} to ${older[0]!.year}`)}
        </details></div>)}
    </>
  );
}

export type SimilarModel = { make: string; model: string; year: number; path: string; l100_min: number | null; kwh100_min: number | null; ev_range_max: number | null; fuels: string[] };
export const similarLine = (m: SimilarModel) => (m.kwh100_min !== null ? `${Number(m.kwh100_min).toFixed(1)} kWh/100 km${m.ev_range_max ? `, up to ${m.ev_range_max} km range` : ''}` : m.l100_min !== null ? `From ${Number(m.l100_min).toFixed(1)} L/100 km combined` : 'Figures by trim');
export function SimilarModels({ items, title }: { items: SimilarModel[]; title: string }) {
  if (!items.length) return null;
  return (
    <section className="vp-sec" aria-labelledby="h-simmod">
      <h2 className="d3" id="h-simmod">{title}</h2>
      <ul className="hub-grid">{items.map((m) => (
        <li key={m.path}><Link prefetch={false} className="hub-card" href={m.path}><h3>{m.year} {m.make} {m.model}</h3>
          <p>{similarLine(m)}</p></Link></li>))}</ul>
    </section>
  );
}

/** The request link of the existing enquiry flow (the contact form with the car named, a lead in Admin > Leads). */
// an apostrophe as %27 (encodeURIComponent keeps it, and the page writes it as &#x27;, which a raw reader takes for a #fragment)
export const requestHref = (name: string) => `/contact?topic=car&car=${encodeURIComponent(name).replace(/'/g, '%27')}`;

function Cards({ cars, labels }: { cars: CarRow[]; labels: Record<string, string> }) {
  return <ul className="fleet-grid fleet-grid--3">{cars.map(carShown).map((c) => <li key={c.slug}><CarCard c={c} labels={labels} /><Availability id={c.vehicle_id} /></li>)}</ul>;
}

export const INVENTORY = {
  none: (name: string) => `Rent ${withArticle(name)} in Toronto`,
  noneP: (name: string) => `Request ${withArticle(name)} below and we look for one for your dates, or book one of the similar cars ready now.`,
  all: (n: number, name: string) => `See all ${n} ${name} cars`,
  similar: 'Similar cars available now'
};
/** Our cars: the exact match first, then the same model in other years, then similar cars, never an empty block. */
export function InventoryBlock({ inv, labels, name, exactLabel, sameLabel, first, lead = true }: { inv: Inventory; labels: Record<string, string>; name: string; exactLabel: string; sameLabel: string;
  /** cars shown before "See all"; every one by default */ first?: number; /** false when the page's head already says the line about a car we do not have */ lead?: boolean }) {
  const cut = first ?? inv.exact.length;
  return (
    <section className="section on-grey vp-inv" id="inventory" aria-labelledby="h-inv" data-testid="vp-inventory">
      <div className="wrap">
        <h2 className="d2" id="h-inv">{inv.exact.length ? exactLabel : INVENTORY.none(name)}</h2>
        {inv.exact.length > 0 && <Cards cars={inv.exact.slice(0, cut)} labels={labels} />}
        {inv.exact.length > cut && <details className="vp-inv__all" data-testid="vp-all"><summary className="link">{INVENTORY.all(inv.exact.length, name)}</summary><Cards cars={inv.exact.slice(cut)} labels={labels} /></details>}
        {inv.exact.length === 0 && lead && <p className="lead muted" data-testid="vp-none">{INVENTORY.noneP(name)}</p>}
        {inv.same_model.length > 0 && <><h3 className="d3 vp-inv__h">{sameLabel}</h3><Cards cars={inv.same_model} labels={labels} /></>}
        {inv.similar.length > 0 && <><h3 className="d3 vp-inv__h">{INVENTORY.similar}</h3><Cards cars={inv.similar} labels={labels} /></>}
        <div className="vp-request" data-testid="vp-request">
          <div><h3 className="d4">{W.requestH}</h3><p className="small muted">{W.requestP(`${withArticle(name)}`)}</p></div>
          <Link prefetch={false} className="btn btn--primary" href={requestHref(name)} rel="nofollow">{W.requestBtn}</Link>
        </div>
      </div>
    </section>
  );
}

export function Questions({ items, title }: { items: Array<{ question: string; answer: string }>; title: string }) {
  return (
    <section className="vp-sec" aria-labelledby="h-q">
      <h2 className="d3" id="h-q">{title}</h2>
      <Faq items={items} compact />
      {/* REQ-170: the business information and the ways to rent on every vehicle page */}
      <BusinessInfo bare />
      {/* r48: every vehicle page carries the other services (four of them, turning with the page) */}
      <ServicePromo bare pageKey={title} />
    </section>
  );
}

/** JSON-LD Product for the page's model: offers only when real cars of ours match exactly (never for samples). */
export function productLd(o: { name: string; make: string; model: string; year?: number; trim?: string; path: string; image: string; description: string; inv: Inventory; fuel?: string; body?: string | null; extra?: Record<string, unknown>; offers?: boolean; photo?: StockPhoto | null }) {
  const url = siteUrl() + o.path;
  const real = o.inv.exact.filter((c) => !c.is_sample);
  const prices = real.map((c) => c.daily_rate_cents);
  return {
    '@type': ['Product', 'Car'], '@id': `${url}#vehicle`, name: o.name, url, image: o.photo ? photoLd(o.photo, stockAlt(o.photo)) : siteUrl() + o.image, description: o.description,
    brand: { '@type': 'Brand', name: o.make }, manufacturer: { '@type': 'Organization', name: o.make }, model: o.model,
    ...(o.year ? { vehicleModelDate: String(o.year) } : {}), ...(o.trim ? { vehicleConfiguration: o.trim } : {}), ...(o.fuel ? { fuelType: o.fuel } : {}), ...(o.body ? { bodyType: o.body } : {}),
    ...(o.extra ?? {}),
    ...(real.length && o.offers !== false ? { offers: { '@type': 'AggregateOffer', priceCurrency: 'CAD', lowPrice: (Math.min(...prices) / 100).toFixed(2), highPrice: (Math.max(...prices) / 100).toFixed(2),
      offerCount: real.length, businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut', availability: 'https://schema.org/InStock',
      seller: { '@id': `${siteUrl()}/#business` }, url } } : {})
  };
}

export const fromPrice = (inv: Inventory) => { const p = inv.exact.filter((c) => !c.is_sample).map((c) => c.daily_rate_cents); return p.length ? money(Math.min(...p)) : null; };
