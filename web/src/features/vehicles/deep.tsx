import Link from '@/components/Link';
import { studioPaint } from '@/features/car/studio';
import { money } from '@/lib/format';
import type { CarRow } from '@/lib/types';
import { type Dim, dimRows, dimsFor, dollars, fuelWord, list, statRows, type Spec } from './content';
import { type TrimPage } from './data';
import { type Inventory } from './parts';

/** A body style as a column name: SPORT UTILITY becomes Sport Utility. */
const bodyName = (b: string) => b.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

// The figures people look up, on every trim page and its city, colour and /buy twins (migration 0097), and the city and
// colour pages themselves. Only sourced figures: EPA and vPIC's Canadian specifications; no source, no row.

export type Colour = { slug: string; name: string; hex: string };
/** A place (0097): a city, town, neighbourhood or airport (local: a distance and a delivery price), or a region, province
 *  or country (the places within it instead). */
export type City = { slug: string; name: string; kind: string; parent: string | null; facts: Record<string, unknown>; landing: string | null; km: number | null;
  delivery: { fee_cents: number | null; km: number | null; airport_code?: string | null; airport_name?: string | null; per_km_cents?: number | null; min_cents?: number | null } | null;
  nearby: Array<{ slug: string; name: string; km: number | null }>; within: Array<{ slug: string; name: string }> };
export type Term = { slug: string; name: string; kind: 'rental' | 'sale' | 'detailing' | 'bodyshop'; lead?: string | null; phrase?: string;
  /** 2402: the phrases of the group's synonyms (their trees answer 301 with this one) */
  also?: string[] };
export type Tiers = { settings: Record<string, unknown>; places: Array<{ slug: string; name: string; kind: string }>; colours: Colour[]; terms: Term[];
  /** 2402: each synonym's group term ('' for the car rental group, whose tree is /cars) */
  synonyms?: Record<string, string> };
export type TierPage = Omit<TrimPage, 'level'> & { level: 'city' | 'colour' | 'city_colour'; trim_path: string; city: City | null; colour: Colour | null; tiers: Tiers; dims?: Dim[] };
const km1 = (n: number | null | undefined) => (n === null || n === undefined ? null : Number(n).toLocaleString('en-CA', { maximumFractionDigits: 1 }));
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');

/** Every sourced figure of the powertrains and the bodies, with where each comes from. */
export function StatsBlock({ sp, dims, model, trim, name, s, seats }: { sp: Spec[]; dims?: Dim[]; model: string; trim?: string; name: string; seats?: number | null;
  s: { gas_cents: number; premium_extra_cents: number; elec_cents: number } }) {
  const rows = statRows(sp, s);
  const bodies = dimsFor(dims, model, trim);
  const drows = dimRows(bodies);
  if (!rows.length && !drows.length && !seats) return null;
  const many = sp.length > 1;
  return (
    <section className="vp-sec" aria-labelledby="h-figures" data-testid="vp-figures">
      <h2 className="d3" id="h-figures">{name}: every figure</h2>
      {rows.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label={`${name} figures`}>
        <table className="data vp-specs"><caption className="vh">{name} figures by powertrain</caption>
          {many && <thead><tr><th scope="col">Figure</th>{sp.map((x, i) => <th key={x.key} scope="col">Powertrain {i + 1}</th>)}</tr></thead>}
          <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}{r.note ? <span className="xs muted"> ({r.note})</span> : null}</th>{r.values.map((v, i) => <td key={i} data-label={many ? `Powertrain ${i + 1}` : r.label}>{v || ''}</td>)}</tr>)}
            {seats ? <tr><th scope="row">Seats<span className="xs muted"> (our car of this model)</span></th>{sp.map((x, i) => <td key={x.key} data-label={many ? `Powertrain ${i + 1}` : 'Seats'}>{seats}</td>)}</tr> : null}</tbody>
        </table></div>}
      {drows.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label={`${name} dimensions`}>
        <table className="data" data-testid="vp-dims"><caption className="vh">{name} dimensions and weight</caption>
          <thead><tr><th scope="col">Dimension</th>{bodies.map((b) => <th key={b.body} scope="col">{bodyName(b.body)}</th>)}</tr></thead>
          <tbody>{drows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th>{r.values.map((v, i) => <td key={i} data-label={bodyName(bodies[i]?.body ?? '')}>{v}</td>)}</tr>)}</tbody>
        </table></div>}
      <p className="xs muted" data-testid="vp-sources">Sources: {sp.length && sp.every((x) => x.src === 'nrcan') ? <>fuel use, CO2 and electric range are Natural Resources Canada&apos;s Fuel Consumption Ratings (Open Government Licence - Canada)</> : <>fuel use, MPG, CO2, electric range, battery, charge time, luggage volume and the annual fuel cost are the US EPA&apos;s (fueleconomy.gov)</>}{drows.length ? '; dimensions and curb weight are NHTSA vPIC Canadian vehicle specifications, by body' : ''}. Imperial MPG, litres, inches and pounds are converted from those figures. Figures no free source publishes for this car (power, torque, acceleration, top speed, fuel tank, towing) are left out.</p>
    </section>
  );
}

/** The schema.org Vehicle figures of a page (only those a source gives). */
export function vehicleProps(sp: Spec[], dims: Dim[], seats?: number | null, colour?: string | null): Record<string, unknown> {
  const q = (value: number, unitCode: string, unitText?: string) => ({ '@type': 'QuantitativeValue', value, unitCode, ...(unitText ? { unitText } : {}) });
  const x = sp[0]; const d = dims[0];
  const out: Record<string, unknown> = {};
  if (x?.l100_comb) out.fuelConsumption = q(x.l100_comb, 'LTR', 'L/100 km');
  else if (x?.kwh100) out.fuelConsumption = q(x.kwh100, 'KWH', 'kWh/100 km');
  if (x?.mpg_comb && x.fuel !== 'electric') out.fuelEfficiency = q(x.mpg_comb, 'MPG', 'MPG (US)');
  if (x && (x.displ || x.fuel)) out.vehicleEngine = { '@type': 'EngineSpecification', ...(x.displ ? { engineDisplacement: q(x.displ, 'LTR') } : {}), fuelType: fuelWord(x.fuel), name: x.engine };
  if (x?.trans) out.vehicleTransmission = x.trans;
  if (x?.drive) out.driveWheelConfiguration = x.drive;
  if (x?.luggage_cuft) out.cargoVolume = q(Math.round(x.luggage_cuft * 28.3168), 'LTR');
  if (x?.co2_g_km !== null && x?.co2_g_km !== undefined) out.emissionsCO2 = x.co2_g_km;
  if (d?.curb_kg) out.weight = q(d.curb_kg, 'KGM');
  if (d?.length_cm) out.depth = q(d.length_cm, 'CMT');
  if (d?.width_cm) out.width = q(d.width_cm, 'CMT');
  if (d?.height_cm) out.height = q(d.height_cm, 'CMT');
  if (d?.wheelbase_cm) out.wheelbase = q(d.wheelbase_cm, 'CMT');
  if (seats) out.seatingCapacity = seats;
  if (colour) out.color = colour;
  return out;
}

/** Our cars of the colour first in each group of the inventory. */
export function colourFirst(inv: Inventory, colour: string | null): Inventory {
  if (!colour) return inv;
  const k = (c: CarRow) => (studioPaint(c.colour) === colour && c.colour ? 0 : 1);
  const s = (xs: CarRow[]) => [...xs].sort((a, b) => k(a) - k(b));
  return { ...inv, exact: s(inv.exact), same_model: s(inv.same_model), similar: s(inv.similar) };
}

/** What a delivery to the place costs, in words, from the stored values only. */
export function deliveryText(c: City): string {
  const d = c.delivery;
  if (!d) return `We deliver anywhere in ${c.name}: the price in your offer counts the distance from our location.`;
  if (d.fee_cents !== null && d.fee_cents !== undefined) return `Delivery ${d.airport_name ? `to ${d.airport_name}` : `to ${c.name}`} starts at ${money(d.fee_cents)}${d.km ? `, for ${km1(d.km)} km from our location (straight line)` : ''}.`;
  if (d.per_km_cents) return `Delivery to ${c.name} is priced by distance, ${dollars(d.per_km_cents)} a km${d.min_cents ? ` with a minimum of ${money(d.min_cents)}` : ''}, shown in your offer.`;
  return `Delivery to ${c.name} is priced in your offer by the distance from our location.`;
}

/** The city block's first sentence: where it is, the delivery price, the distance. */
export const cityLead = (c: City) => `${c.parent ? `${c.name}, ${c.parent}. ` : ''}${deliveryText(c)}${c.km ? ` ${c.name} is ${km1(c.km)} km from our location in a straight line.` : ''} Collecting the car yourself is free.`;
export const cityKm = (km: number) => km1(km);
/** The city's own block: distance, delivery, the landing page's local notes, nearby cities. */
export function CityBlock({ c, name, linkBase, colour }: { c: City; name: string; linkBase: string; colour?: string | null }) {
  const f = c.facts;
  const notes: Array<[string, string]> = [
    ['Areas', list(arr(f.areas))], ['Airport', str(f.airport)], ['Terminals', list(arr(f.terminals))], ['Getting there', list([...arr(f.links), ...arr(f.access)])],
    ['Transit', list(arr(f.transit))], ['Highways', list(arr(f.highways))], ['Toll road', str(f.toll_road)], ['Parking', str(f.parking)], ['Street', str(f.street)],
    ['Landmarks', list(arr(f.landmarks))]].filter(([, v]) => v) as Array<[string, string]>;
  return (
    <section className="vp-sec" aria-labelledby="h-city" data-testid="vp-city">
      <h2 className="d3" id="h-city">The {name} in {c.name}</h2>
      <p className="measure">{cityLead(c)}</p>
      {notes.length > 0 && <dl className="kv vp-citynotes">{notes.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {c.landing && <p className="small"><Link prefetch={false} className="link" href={c.landing}>Car rental in {c.name}</Link></p>}
      {c.within.length > 0 && <><h3 className="d4">The {name} in places of {c.name}</h3>
        <ul className="chips">{c.within.map((n) => <li key={n.slug}><Link prefetch={false} className="chip" href={`${linkBase}/${n.slug}${colour ? `/${colour}` : ''}`}>{n.name}</Link></li>)}</ul></>}
      {c.nearby.length > 0 && <><h3 className="d4">The {name} near {c.name}</h3>
        <ul className="chips">{c.nearby.map((n) => <li key={n.slug}><Link prefetch={false} className="chip" href={`${linkBase}/${n.slug}${colour ? `/${colour}` : ''}`}>{n.name}{n.km ? ` (${km1(n.km)} km)` : ''}</Link></li>)}</ul></>}
    </section>
  );
}

/** The city's questions, answered from its stored values. */
export function cityFaq(c: City, name: string): Array<{ question: string; answer: string }> {
  const q = [{ question: `Can the ${name} be delivered in ${c.name}?`, answer: `${deliveryText(c)} You can also collect it from us for free.` }];
  if (c.km) q.push({ question: `How far is ${c.name} from {{brand}}?`, answer: `${km1(c.km)} km from our location in a straight line; the delivery price counts the distance.` });
  if (c.delivery?.airport_name) q.push({ question: `Can I get the car at ${c.delivery.airport_name}?`, answer: `Yes. We meet you at ${c.delivery.airport_name}${arr(c.facts.terminals).length ? ` (${list(arr(c.facts.terminals))})` : ''}; the airport delivery fee is in your offer.` });
  if (c.nearby.length) q.push({ question: `Do you also cover places near ${c.name}?`, answer: `Yes: ${list(c.nearby.map((n) => n.name))}, among others. Every area we deliver to has its own page.` });
  return q;
}
