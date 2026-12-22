// REQ-678 (owner, Nov 30: "on the pages u should have / 0-60 mph / ... all of the stuff I've discussed in this message is a
// mandatory thing to include in the SEO pages and a bare minimum"): the vehicle page's sections, one builder each, in the
// owner's order, every figure from a named source (the catalogue's EPA and NHTSA data, vehicle_specs and its sources, the
// licensed photo's own record, OpenStreetMap and transit feeds, the place data) or from our own database (rates, our cars of
// the model, their tires, oil changes and trips, the events list, the add-ons, the settings). A figure no source gives is left
// out with its sentence; where a reader expects one (0 to 60 mph, oil capacity), the section says that no source we can cite
// publishes it. An electric car shows its battery and charging instead of engine and oil data.
// Pure and fast (no database, no model); relative imports only (the unit test runs it in Node).
import { money } from '../../lib/format.ts';
import { driveMinutes } from '../places/copy.ts';
import { cityFacts, ETR407 } from './local-data.ts';
import { kitMap, luggageFit, renterTypes, type KitSpec } from './car-kit.ts';
import { costPer100, fullTank, valueParas, type CostFacts, type DepthFacts, type DepthPlace, type DepthPoi, type DepthSection, type DepthSectionId, type DepthStat, type DepthText } from './depth.ts';

/** One EPA powertrain of the model year (the catalogue's variants, as content.ts's specs() gives them). */
export interface VsPowertrain {
  engine: string; displ: number | null; cyl: number | null; trans: string | null; drive: string | null; fuel: string;
  l100_city: number | null; l100_hwy: number | null; l100_comb: number | null; kwh100: number | null; ev_range_km: number | null;
  battery_kwh: number | null; charge240_h: number | null; luggage_cuft: number | null; co2_g_km: number | null;
}
/** public.vehicle_page_extras (migration 5992): our own data. */
export interface VsExtras {
  fleet?: { cars: number; colours: string[]; seats: number | null; tank_l: number | null; fuel_grade: string | null } | null;
  tires?: { sets: Array<{ size: string; brand: string | null; season: string | null; n: number }> } | null;
  oil?: { interval_km: number | null; interval_months: number | null; excluded_fuels: string[] | null } | null;
  trips?: { n: number; avg_days: number; avg_km_day: number | null; short: number; week: number; month: number; occasions: number; no_claim: number } | null;
  events?: Array<{ name: string; category: string | null; venue: string | null; city: string | null; starts_on: string | null; ends_on: string | null; usual_months: string | null;
    summary: string | null; source_name: string | null; source_url: string | null; km: number }>;
  addons?: Array<{ name: string; description: string | null; unit: string; price_cents: number; cap_cents: number | null }>;
  payments?: { card_types: string; cards: boolean } | null;
}
/** The licensed photo at the top of the page (vehicle_stock_photo, migration 0149): its own record. */
export interface VsPhoto { author: string; licence: string; source_url: string; source_name?: string | null; width: number; height: number; generation: string | null;
  year_from: number | null; year_to: number | null; make_name?: string | null; model_name?: string | null; match?: 'exact' | 'near' | 'model' | null }
export interface VsInput {
  /** "2020 Toyota Camry" */
  name: string; make: string; model: string; year: number; bodyGroup: string; vclass: string | null;
  /** the year page's address in its tree (/cars/... or /t/<term>/...): the place pages hang below it */
  basePath: string;
  facts: DepthFacts; specs: KitSpec[]; pt: VsPowertrain[];
  place?: (DepthPlace & { slug: string }) | null; pois?: DepthPoi[];
  photo?: VsPhoto | null; extras?: VsExtras | null;
  /** public.vehicle_cost_facts (5971, 5972): what oil, tires and rims cost us or a dated source, and the model's value */
  costFacts?: CostFacts | null;
  trims?: Array<{ name: string; engines: string[] }>;
  /** the model's years in the catalogue (2005 and newer), the best combined rating of each */
  years?: Array<{ year: number; l100: number | null; kwh100: number | null }>;
  similar?: Array<{ name: string; path: string; l100: number | null; kwh100: number | null }>;
  services?: Array<{ name: string; href: string; kind: string }>; synonyms?: string[];
  /** NHTSA recall campaigns of the model year (null: not loaded) */
  recalls?: number | null;
  /** our lowest rates for this model (or the nearest cars), for the value line */
  rental?: { dailyCents: number; weeklyCents: number } | null;
}

/** The owner's order (Nov 30 list): performance first, add-ons last. 'cars' is our rental price, 'requirements' the licences
 *  and payments, 'transit' the airport and transit. */
export const VEHICLE_ORDER: DepthSectionId[] = ['performance', 'fuel', 'tires', 'oil', 'estimates', 'maintenance', 'issues', 'photos', 'parking', 'gas', 'score', 'ratings', 'places',
  'events', 'colours', 'generations', 'value', 'cars', 'services', 'travel', 'tolls', 'production', 'competitors', 'renters', 'trims', 'features', 'seats', 'luggage', 'ev',
  'transit', 'requirements', 'addons', 'related'];
/** The sections of depth.ts a vehicle page leaves out: the figures table and the place's logistics have their own sections
 *  here, and these are built once, here, from the richer data (cost facts, the catalogue's competitors, our trips). */
export const VEHICLE_DEPTH_OMIT: DepthSectionId[] = ['car', 'logistics', 'compare', 'costs', 'value', 'driving-score', 'luggage-fit', 'who-for', 'rivals'];
/** The sections every vehicle page in a place must show (REQ-678 Done when), by kind of car. */
export function requiredSections(ev: boolean): DepthSectionId[] {
  return VEHICLE_ORDER.filter((id) => id !== 'ratings' && id !== 'related' && id !== 'estimates' && (ev ? id !== 'oil' : id !== 'ev'));
}
export const SECTION_ICON: Partial<Record<DepthSectionId, string>> = {
  performance: 'gauge', fuel: 'fuel', tires: 'wheel', oil: 'drop', estimates: 'clock', maintenance: 'wrench', issues: 'shield', photos: 'camera', parking: 'pin', gas: 'fuel', score: 'star',
  ratings: 'star', places: 'pin', events: 'calendar', colours: 'palette', generations: 'clock', value: 'dollar', cars: 'dollar', services: 'sparkle', travel: 'route',
  tolls: 'receipt', production: 'fleet', competitors: 'car', renters: 'users', trims: 'key', features: 'check', seats: 'seat', luggage: 'bag', ev: 'plug', transit: 'plane',
  requirements: 'card', addons: 'flower', related: 'arrow', logistics: 'route', compare: 'check', car: 'gauge', costs: 'dollar', 'driving-score': 'star', 'luggage-fit': 'bag', 'who-for': 'users', rivals: 'car'
};

const T = (s: string) => s.replace(/\s+/g, ' ').trim();
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const n1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-CA');
const int = (n: number) => Math.round(n).toLocaleString('en-CA');
const km1 = (n: number) => (n < 10 ? n1(n) : int(n));
const pct = (a: number, b: number) => Math.round((100 * a) / b);
const num = (s: KitSpec | undefined) => (s && Number.isFinite(Number(s.value)) ? Number(s.value) : null);
const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const first = <T,>(xs: Array<T | null | undefined>) => xs.find((x) => x !== null && x !== undefined) ?? null;
const minOf = (xs: Array<number | null>) => { const v = xs.filter(ok); return v.length ? Math.min(...v) : null; };
const cuftToL = (c: number) => Math.round(c * 28.3168);
const clamp = (n: number) => Math.max(1, Math.min(10, Math.round(n * 10) / 10));
const scale = (x: number, best: number, worst: number) => clamp(1 + (9 * (x - worst)) / (best - worst));
/** A cost of public.vehicle_cost_facts in a sentence: our own jobs (the middle price, how many, the latest) or a dated source. */
const costLine = (c: CostFacts['costs'][number], what: string, model: string) => c.basis === 'recorded'
  ? T(`${what} for our ${model} cars has cost us ${money(c.amount_cents)} before HST (the middle of ${c.n} ${c.n === 1 ? 'job' : 'jobs'}${c.n > 1 && c.low_cents !== null && c.high_cents !== null ? `, ${money(c.low_cents)} to ${money(c.high_cents)}` : ''}, latest ${c.dated_on}).`)
  : T(`${c.label ?? what}: ${money(c.amount_cents)} before HST (${c.source_name}, ${c.dated_on}).`);
const UNIT: Record<string, string> = { per_day: 'a day', per_hour: 'an hour', per_trip: 'a trip', per_item: 'each', per_km: 'a km', flat: 'once' };

/** Electric only: no engine, no oil (the EPA's fuel, or the spec's fuel type). */
export function isElectric(x: Pick<VsInput, 'pt' | 'specs'>): boolean {
  if (x.pt.length) return x.pt.every((p) => p.fuel === 'electric');
  const f = kitMap(x.specs).one('fuel_type')?.value ?? '';
  return /^electric/i.test(f);
}

export const SCORE_METHOD = 'The driving score is the average of the parts this car has figures for, each out of 10: efficiency from its combined rating (4.5 L/100 km scores 10 and 16 L/100 km scores 1; for an electric car 14 kWh/100 km scores 10 and 30 scores 1), crash safety from the NHTSA overall stars times 2, the recall record (10 less 1.5 for each NHTSA recall campaign of the model year) and, from 5 trips up, our own trips: the share of our completed trips in this model that ended with no damage claim, times 10. A part with no figure is left out; the score needs at least two parts.';

/** The driving score and its parts (REQ-678: "driving score", defined from real figures with the method on the page). */
export function drivingScore(x: Pick<VsInput, 'specs' | 'pt' | 'recalls' | 'extras'>): { score: number; parts: Array<{ label: string; score: number; basis: string }> } | null {
  const m = kitMap(x.specs);
  const parts: Array<{ label: string; score: number; basis: string }> = [];
  const kwh = num(m.one('kwh100_combined')) ?? minOf(x.pt.map((p) => p.kwh100));
  const l100 = num(m.one('fuel_combined_l100')) ?? minOf(x.pt.map((p) => p.l100_comb));
  if (isElectric(x) && kwh) parts.push({ label: 'Efficiency', score: scale(kwh, 14, 30), basis: `${n1(kwh)} kWh/100 km combined` });
  else if (l100) parts.push({ label: 'Efficiency', score: scale(l100, 4.5, 16), basis: `${n1(l100)} L/100 km combined` });
  const stars = num(m.one('safety_overall'));
  if (stars) parts.push({ label: 'Crash safety', score: clamp(stars * 2), basis: `NHTSA ${stars} stars overall` });
  if (typeof x.recalls === 'number') parts.push({ label: 'Recall record', score: clamp(10 - x.recalls * 1.5), basis: `${x.recalls} NHTSA recall campaign${x.recalls === 1 ? '' : 's'}` });
  const t = x.extras?.trips;
  if (t && t.n >= 5) parts.push({ label: 'Our trips', score: clamp((10 * t.no_claim) / t.n), basis: `${t.no_claim} of our ${t.n} trips in it ended with no damage claim` });
  if (parts.length < 2) return null;
  return { score: Math.round((parts.reduce((a, p) => a + p.score, 0) / parts.length) * 10) / 10, parts };
}

/** Every section of the vehicle page this module builds (the others come from depth.ts: cars, parking, requirements,
 *  ratings, maintenance, issues, related). */
export function buildVehicleSections(x: VsInput): { sections: DepthSection[]; faq: DepthText['faq']; attributions: string[] } {
  const m = kitMap(x.specs);
  const f = x.facts;
  const ev = isElectric(x);
  const p = x.place ?? null;
  const where = p?.name ?? '';
  const out: DepthSection[] = [];
  const faq: DepthText['faq'] = [];
  const attr: string[] = [];
  const add = (s: DepthSection) => { if (s.paras.length || s.table || s.links?.length) out.push({ icon: SECTION_ICON[s.id], ...s }); };
  const pt = x.pt;
  const epa = pt.length > 0 && !pt.every((q) => (q as { src?: string }).src === 'nrcan');
  if (pt.length) attr.push(epa ? 'Fuel use, powertrains and luggage: US EPA (fueleconomy.gov)' : 'Fuel use: Natural Resources Canada Fuel Consumption Ratings (Open Government Licence - Canada)');

  // ---------------------------------------------------------------- performance (0 to 60 mph is asked for: shown only when a source gives it)
  {
    const paras: string[] = [];
    const rows: string[][] = [];
    const hp = m.one('hp'), tq = m.one('torque_nm'), z100 = m.one('zero_100_s'), z60 = m.one('zero_60_mph'), top = m.one('top_speed_kmh');
    if (!ev) {
      const engines = [...new Set(pt.map((q) => q.engine).filter(Boolean))];
      for (const q of pt.slice(0, 4)) rows.push([q.engine, [q.displ ? `${q.displ} L` : '', q.cyl ? `${q.cyl} cylinders` : '', q.trans ?? '', q.drive ?? ''].filter(Boolean).join(', ')]);
      if (engines.length) paras.push(T(`The ${x.name} came with ${engines.length === 1 ? `one engine, the ${engines[0]}` : `${engines.length} engines: ${list(engines)}`}${pt[0]?.drive ? `, with ${list([...new Set(pt.map((q) => q.drive!.toLowerCase()).filter(Boolean))])}` : ''}.`));
    } else if (pt.length) {
      paras.push(T(`The ${x.name} is fully electric: no engine, an electric motor${pt[0]?.drive ? ` and ${pt[0].drive.toLowerCase()}` : ''}.`));
    }
    if (hp || tq) paras.push(T(`It makes ${[hp ? `${hp.value} hp` : '', tq ? `${tq.value} Nm of torque` : ''].filter(Boolean).join(' and ')}.`));
    if (z60) paras.push(T(`0 to 60 mph takes ${z60.value} seconds.`));
    if (z100) paras.push(T(`0 to 100 km/h takes ${z100.value} seconds.`));
    if (top) paras.push(T(`Its top speed is ${top.value} km/h.`));
    if (!z60 && !z100) paras.push('No free source we can cite publishes a 0 to 60 mph time for this car (the EPA and NHTSA do not test it), so we leave the figure out rather than guess.');
    for (const [label, s, unit] of [['Power', hp, ' hp'], ['Torque', tq, ' Nm'], ['0 to 60 mph', z60, ' s'], ['0 to 100 km/h', z100, ' s'], ['Top speed', top, ' km/h']] as const) if (s) rows.push([label, `${s.value}${unit}`]);
    const stats: DepthStat[] = [];
    if (hp) stats.push({ value: hp.value, unit: 'hp', label: 'Power', icon: 'gauge', key: true });
    if (tq) stats.push({ value: tq.value, unit: 'Nm', label: 'Torque', icon: 'gauge' });
    if (z100) stats.push({ value: z100.value, unit: 's', label: '0 to 100 km/h', icon: 'clock', key: true });
    else if (z60) stats.push({ value: z60.value, unit: 's', label: '0 to 60 mph', icon: 'clock', key: true });
    if (top) stats.push({ value: top.value, unit: 'km/h', label: 'Top speed', icon: 'route' });
    if (!ev && pt[0]?.displ) stats.push({ value: n1(pt[0].displ), unit: 'L', label: pt[0].cyl ? `Engine, ${pt[0].cyl} cylinders` : 'Engine', icon: 'wrench', key: !hp });
    if (paras.length > 1 || rows.length) add({ id: 'performance', heading: `${x.name}: performance`, paras, stats, table: rows.length ? { head: ['Figure', 'Value'], rows } : undefined });
  }

  // ---------------------------------------------------------------- fuel economy (or electric use) with a chart
  {
    const paras: string[] = [];
    const best = ev ? [...pt].filter((q) => ok(q.kwh100)).sort((a, b) => a.kwh100! - b.kwh100!)[0] : [...pt].filter((q) => ok(q.l100_comb)).sort((a, b) => a.l100_comb! - b.l100_comb!)[0];
    const city = num(m.one('fuel_city_l100')) ?? best?.l100_city ?? null, hwy = num(m.one('fuel_highway_l100')) ?? best?.l100_hwy ?? null, comb = num(m.one('fuel_combined_l100')) ?? best?.l100_comb ?? null;
    const kwh = num(m.one('kwh100_combined')) ?? best?.kwh100 ?? null;
    const range = num(m.one('range_km')) ?? best?.ev_range_km ?? null;
    let chart: DepthSection['chart'];
    if (ev && kwh) {
      paras.push(T(`The ${x.name} uses ${n1(kwh)} kWh per 100 km combined${range ? ` and goes about ${int(range)} km on a full charge` : ''}.`));
    } else if (comb) {
      paras.push(T(`The ${x.name} is rated ${city ? `${n1(city)} L/100 km in the city, ` : ''}${hwy ? `${n1(hwy)} on the highway and ` : ''}${n1(comb)} combined${best && pt.length > 1 ? `, for its most efficient powertrain (${best.engine})` : ''}.`));
      const bars = [['City', city], ['Highway', hwy], ['Combined', comb]].filter((b): b is [string, number] => ok(b[1] as number | null));
      if (bars.length > 1) chart = { caption: `${x.name}: litres per 100 km (lower uses less)`, bars: bars.map(([label, v]) => ({ label, value: v, text: `${n1(v)} L/100 km` })) };
      if (best?.co2_g_km) paras.push(T(`It emits about ${int(best.co2_g_km)} g of CO2 a km.`));
    }
    const cost = costPer100({ l100: ev ? null : comb, kwh100: ev ? kwh : null }, f.fuel);
    if (cost) paras.push(T(`At our fuel prices, 100 km costs about ${money(cost.cents, { cents: true })} (${cost.basis}).`));
    const stats: DepthStat[] = ev
      ? [...(kwh ? [{ value: n1(kwh), unit: 'kWh/100 km', label: 'Combined use', icon: 'plug', key: true }] : []), ...(range ? [{ value: int(range), unit: 'km', label: 'Range on a full charge', icon: 'route', key: true, meter: Math.min(1, range / 600) }] : [])]
      : [...(comb ? [{ value: n1(comb), unit: 'L/100 km', label: 'Combined', icon: 'fuel', key: true, meter: Math.max(0.05, Math.min(1, (16 - comb) / 11.5)) }] : []), ...(city ? [{ value: n1(city), unit: 'L/100 km', label: 'City', icon: 'pin' }] : []),
        ...(hwy ? [{ value: n1(hwy), unit: 'L/100 km', label: 'Highway', icon: 'route' }] : []), ...(best?.co2_g_km ? [{ value: int(best.co2_g_km), unit: 'g/km', label: 'CO2', icon: 'sparkle' }] : [])];
    if (cost) stats.push({ value: money(cost.cents, { cents: true }), label: 'Per 100 km at our prices', icon: 'dollar', key: true });
    if (paras.length) add({ id: 'fuel', heading: ev ? `${x.name}: electric use and range` : `${x.name}: fuel economy`, paras, chart, stats });
    if (comb && !ev) faq.push({ question: `What is the ${x.name}'s fuel economy?`, answer: T(`${n1(comb)} L/100 km combined${city && hwy ? ` (${n1(city)} city, ${n1(hwy)} highway)` : ''}, the ${epa ? 'US EPA' : 'NRCan'} rating.`) });
  }

  // ---------------------------------------------------------------- tires and rims: the published size, our cars' tires and what we pay
  {
    const paras: string[] = [];
    const size = m.one('tire_size'), rim = m.one('rim_size');
    if (size || rim) paras.push(T(`Factory ${[size ? `tire size ${size.value}` : '', rim ? `rims ${rim.value}` : ''].filter(Boolean).join(', ')}.`));
    const t = x.extras?.tires;
    const sets = t?.sets ?? [];
    if (sets.length) paras.push(T(`On our ${x.model} cars: ${list(sets.slice(0, 4).map((s) => `${s.size}${s.brand ? ` ${s.brand}` : ''}${s.season ? ` (${s.season.replace(/_/g, '-')})` : ''}`))}.`));
    for (const c of (x.costFacts?.costs ?? []).filter((q) => q.kind === 'tires' || q.kind === 'rims')) {
      paras.push(costLine(c, c.kind === 'tires' ? 'A set of tires' : 'A rim', x.model));
      if (c.source_url) attr.push(`Price: ${c.source_name ?? 'source'}, ${c.source_url}`);
    }
    if (paras.length) {
      const rows = sets.map((s) => [s.size, s.brand ?? '', s.season?.replace(/_/g, '-') ?? '', String(s.n)]);
      const stats: DepthStat[] = [...(size ? [{ value: size.value, label: 'Factory tire size', icon: 'wheel' }] : []), ...(rim ? [{ value: rim.value, label: 'Rims', icon: 'wheel' }] : [])];
      add({ id: 'tires', heading: `${x.name}: tires and rims`, paras, stats, table: rows.length ? { head: ['Size', 'Brand', 'Season', 'Sets'], rows } : undefined });
    }
  }

  // ---------------------------------------------------------------- oil (not on an electric car)
  const oilCosts = (x.costFacts?.costs ?? []).filter((q) => q.kind === 'oil');
  const grade = m.one('oil_grade'), capacity = m.one('oil_capacity_l');
  if (!ev && (x.extras?.oil || oilCosts.length || grade || capacity)) {
    const o = x.extras?.oil ?? { interval_km: null, interval_months: null };
    const paras: string[] = [];
    if (o.interval_km || o.interval_months) paras.push(T(`We change the oil and filter on our cars every ${[o.interval_km ? `${int(o.interval_km)} km` : '', o.interval_months ? `${o.interval_months} months` : ''].filter(Boolean).join(' or ')}, whichever comes first (our maintenance schedule).`));
    for (const c of oilCosts) {
      paras.push(costLine(c, 'An oil change', x.model));
      if (c.source_url) attr.push(`Price: ${c.source_name ?? 'source'}, ${c.source_url}`);
    }
    if (grade || capacity) paras.push(T(`It takes ${[grade ? `${grade.value} oil` : '', capacity ? `${capacity.value} L with the filter` : ''].filter(Boolean).join(', ')} (${grade?.source_url ?? capacity!.source_url}).`));
    else paras.push('The oil capacity and grade are in the owner\'s manual; no source we can cite lists them for this model yet, so we do not repeat them here.');
    const stats: DepthStat[] = [...(o.interval_km ? [{ value: int(o.interval_km), unit: 'km', label: 'Between oil changes', icon: 'drop' }] : []), ...(o.interval_months ? [{ value: String(o.interval_months), unit: 'months', label: 'Or at most', icon: 'calendar' }] : []),
      ...(oilCosts[0] ? [{ value: money(oilCosts[0].amount_cents), label: 'An oil change', icon: 'dollar' }] : []), ...(grade ? [{ value: grade.value, label: 'Oil grade', icon: 'drop' }] : []), ...(capacity ? [{ value: capacity.value, unit: 'L', label: 'Oil with filter', icon: 'drop' }] : [])];
    add({ id: 'oil', heading: `${x.name}: oil changes`, paras, stats });
  }

  // ---------------------------------------------------------------- the photo and its record
  if (x.photo) {
    const ph = x.photo;
    const shows = [ph.year_from && ph.year_to ? (ph.year_from === ph.year_to ? String(ph.year_from) : `${ph.year_from} to ${ph.year_to}`) : '', ph.make_name ?? x.make, ph.model_name ?? x.model].filter(Boolean).join(' ');
    const paras = [T(`The photo at the top of this page shows a ${shows}${ph.generation ? ` (${ph.generation})` : ''}${ph.match === 'exact' ? `, the same generation as the ${x.year}` : ph.match === 'model' ? `, the same model in another year` : ''}. It is not one of our cars.`),
      T(`Photo by ${ph.author}, ${ph.licence}, from ${ph.source_name ?? 'its source'}, ${int(ph.width)} by ${int(ph.height)} pixels.`)];
    add({ id: 'photos', heading: 'About the photo', paras, table: { head: ['Detail', 'Value'], rows: [['Shows', shows], ...(ph.generation ? [['Generation', ph.generation]] : []), ['Photographer', ph.author], ['Licence', ph.licence],
      ['Source', ph.source_url], ['Size', `${int(ph.width)} x ${int(ph.height)} px`]] } });
  }

  // ---------------------------------------------------------------- gas (or charging) at our prices
  if (f.fuel) {
    const paras: string[] = [];
    const tankSpec = num(m.one('tank_l')), tankOurs = x.extras?.fleet?.tank_l ?? null;
    const tank = tankSpec ?? tankOurs;
    const comb = num(m.one('fuel_combined_l100')) ?? minOf(pt.map((q) => q.l100_comb));
    const kwh = num(m.one('kwh100_combined')) ?? minOf(pt.map((q) => q.kwh100));
    const batt = num(m.one('battery_kwh')) ?? first(pt.map((q) => q.battery_kwh));
    const premium = /premium|91|93/i.test(x.extras?.fleet?.fuel_grade ?? '');
    if (ev) paras.push(T(`We price charging at ${money(f.fuel.kwhCents, { cents: true })} a kWh, the rate we use for electricity costs.`));
    else paras.push(T(`We price gas at ${money(f.fuel.gasCents, { cents: true })} a litre of regular${f.fuel.premiumExtraCents ? ` and ${money(f.fuel.gasCents + f.fuel.premiumExtraCents, { cents: true })} of premium` : ''}, the Toronto area pump prices staff set each week.`));
    if (premium) paras.push(`Our ${x.model} cars take premium fuel (our car records).`);
    const full = fullTank({ tankL: ev ? null : tank, batteryKwh: ev ? batt : null, l100: comb, kwh100: kwh, premium }, f.fuel);
    if (full) paras.push(T(`${full.what}: about ${money(full.cents, { cents: true })} (${full.basis}${!ev && !tankSpec && tankOurs ? ', the tank size on our car\'s record' : ''})${full.rangeKm ? `, for about ${int(full.rangeKm)} km${full.rangeFrom}` : ''}.`));
    const c100 = costPer100({ l100: ev ? null : comb, kwh100: ev ? kwh : null, premium }, f.fuel);
    if (c100) paras.push(T(`A 100 km drive: about ${money(c100.cents, { cents: true })}.`));
    if (p) paras.push(T(`Return the car with the ${ev ? 'charge' : 'tank'} it left with, or ${ev ? 'we charge it' : 'we fill it'} at these prices${x.extras?.addons?.some((a) => /tank|fuel/i.test(a.name)) ? '; a prepaid full tank is an add-on' : ''}.`));
    const gstats: DepthStat[] = [{ value: money(ev ? f.fuel.kwhCents : f.fuel.gasCents + (premium ? f.fuel.premiumExtraCents : 0), { cents: true }), unit: ev ? 'a kWh' : 'a litre', label: ev ? 'Charging, our price' : premium ? 'Premium, our price' : 'Regular, our price', icon: ev ? 'plug' : 'fuel' }];
    if (full) gstats.push({ value: money(full.cents, { cents: true }), label: ev ? 'A full charge' : 'A full tank', icon: 'fuel', key: true }, ...(full.rangeKm ? [{ value: int(full.rangeKm), unit: 'km', label: ev ? 'On a full charge' : 'On a full tank', icon: 'route' }] : []));
    if (tank && !ev) gstats.push({ value: n1(tank), unit: 'L', label: 'Tank', icon: 'drop' });
    add({ stats: gstats, id: 'gas', heading: ev ? `Charging the ${x.name}${where ? ` in ${where}` : ''}` : `Gas for the ${x.name}${where ? ` in ${where}` : ''}`, paras });
    attr.push('Fuel prices: the pump prices CarmaCars uses, updated by staff');
  }

  // ---------------------------------------------------------------- driving score (method on the page)
  {
    const sc = drivingScore(x);
    if (sc) {
      add({ gauge: { value: sc.score, max: 10, label: 'Driving score' }, id: 'score', heading: `${x.name}: driving score ${n1(sc.score)} out of 10`, paras: [T(`Our driving score for the ${x.name} is ${n1(sc.score)} out of 10, from ${list(sc.parts.map((q) => `${q.label.toLowerCase()} (${n1(q.score)}, ${q.basis})`))}.`), SCORE_METHOD],
        chart: { caption: `${x.name}: driving score parts, out of 10`, bars: sc.parts.map((q) => ({ label: q.label, value: q.score, text: n1(q.score) })) } });
      faq.push({ question: `What is the ${x.name}'s driving score?`, answer: T(`${n1(sc.score)} out of 10, the average of ${list(sc.parts.map((q) => q.label.toLowerCase()))}. The method is on the page.`) });
    }
  }

  // ---------------------------------------------------------------- places nearby (the same car in each)
  if (p) {
    const near = (p.nearby ?? []).filter((n) => n.path).slice(0, 12);
    const paras: string[] = [];
    if (near.length) paras.push(T(`Close to ${where}: ${list(near.slice(0, 6).map((n) => `${n.name}${ok(n.km) ? ` (${km1(n.km)} km)` : ''}`))}. Each has this page for its own streets.`));
    if (paras.length) add({ id: 'places', heading: `The ${x.name} near ${where}`, paras, links: near.map((n) => ({ href: n.path, label: `${x.name} in ${n.name}` })) });
  }

  // ---------------------------------------------------------------- events near the place (seo_events, each with its source)
  if (p && x.extras?.events?.length) {
    const ev2 = x.extras.events;
    const when = (e: (typeof ev2)[number]) => e.starts_on ? `${e.starts_on}${e.ends_on && e.ends_on !== e.starts_on ? ` to ${e.ends_on}` : ''}` : e.usual_months ?? '';
    add({ id: 'events', heading: `Events near ${where}`, paras: [T(`Going to an event? ${list(ev2.slice(0, 4).map((e) => `${e.name}${e.venue ? ` at ${e.venue}` : ''} (${when(e)}, ${km1(e.km)} km away)`))}. Book early for those dates: cars go fast.`)],
      table: { head: ['Event', 'When', 'Where', 'Distance'], rows: ev2.map((e) => [e.name, when(e), e.venue ?? e.city ?? '', `${km1(e.km)} km`]) },
      timeline: ev2.map((e) => ({ when: when(e), title: e.name, sub: [e.venue ?? e.city ?? '', `${km1(e.km)} km away`].filter(Boolean).join(', ') })) });
    for (const e of ev2) if (e.source_name && e.source_url) attr.push(`Events: ${e.source_name}, ${e.source_url}`);
  }

  // ---------------------------------------------------------------- colours
  {
    const paint = m.many('paint_colour');
    const ours = x.extras?.fleet?.colours ?? [];
    const paras: string[] = [];
    if (paint.length) paras.push(T(`Factory colours for the ${x.year}: ${list(paint.map((c) => (c.code ? `${c.value} (${c.code})` : c.value)))}.`));
    if (ours.length) paras.push(T(`Our ${x.model} cars come in ${list(ours.map((c) => c.toLowerCase()))}.`));
    const swatches = [...paint.map((c) => ({ name: c.value, code: c.code ?? undefined })), ...ours.filter((c) => !paint.some((q) => q.value.toLowerCase() === c.toLowerCase())).map((c) => ({ name: c, code: 'Our cars' }))];
    if (paras.length) add({ swatches: swatches.length ? swatches : undefined, id: 'colours', heading: `${x.name}: colours`, paras, table: paint.length ? { head: ['Colour', 'Paint code'], rows: paint.map((c) => [c.value, c.code ?? '']) } : undefined });
  }

  // ---------------------------------------------------------------- generations (the photo's and the specs' names; the catalogue's years)
  {
    const gens = m.many('generation').map((g) => g.value);
    const years = (x.years ?? []).filter((y) => y.year >= 2005).sort((a, b) => a.year - b.year);
    const paras: string[] = [];
    if (gens.length) paras.push(T(`Generations: ${list(gens)}.`));
    else if (x.photo?.generation) paras.push(T(`The ${x.year} belongs to the ${x.photo.generation} generation${x.photo.year_from && x.photo.year_to ? ` (${x.photo.year_from} to ${x.photo.year_to})` : ''}.`));
    if (years.length) paras.push(T(`The ${x.make} ${x.model} has ${years.length} model ${years.length === 1 ? 'year' : 'years'} from 2005 on: ${years[0]!.year} to ${years[years.length - 1]!.year}.`));
    const rated = years.filter((y) => ok(ev ? y.kwh100 : y.l100));
    const chart = rated.length > 1 ? { caption: `${x.make} ${x.model}: best combined rating by model year (${ev ? 'kWh' : 'L'}/100 km, lower uses less)`,
      bars: rated.map((y) => { const v = (ev ? y.kwh100 : y.l100)!; return { label: String(y.year), value: v, text: n1(v) }; }) } : undefined;
    const gstats: DepthStat[] = years.length ? [{ value: String(years.length), label: years.length === 1 ? 'Model year since 2005' : 'Model years since 2005', icon: 'calendar' }, ...(years.length > 1 ? [{ value: `${years[0]!.year} to ${years[years.length - 1]!.year}`, label: 'Years', icon: 'clock' }] : [])] : [];
    if (gens.length) gstats.unshift({ value: String(gens.length), label: gens.length === 1 ? 'Generation' : 'Generations', icon: 'fleet' });
    if (paras.length) add({ id: 'generations', heading: `${x.make} ${x.model}: generations and years`, paras, chart, stats: gstats });
  }

  // ---------------------------------------------------------------- price new and value
  {
    const cad = num(m.one('msrp_cad')), usd = num(m.one('msrp_usd'));
    const paras: string[] = [];
    if (cad || usd) paras.push(T(`The ${x.name}'s suggested retail price new was ${[cad ? `$${int(cad)} in Canada` : '', usd ? `US$${int(usd)} in the United States` : ''].filter(Boolean).join(' and ')}.`));
    if ((cad || usd) && x.rental) paras.push(T(`Renting one costs from ${money(x.rental.dailyCents)} a day or ${money(x.rental.weeklyCents)} a week, with plates, upkeep and third-party liability coverage included.`));
    paras.push(...valueParas(x.name, x.costFacts?.value ?? null));
    const vstats: DepthStat[] = [...(cad ? [{ value: `$${int(cad)}`, label: 'Price new in Canada', icon: 'dollar', key: true }] : []), ...(usd ? [{ value: `US$${int(usd)}`, label: 'Price new in the US', icon: 'dollar' }] : []),
      ...(x.rental ? [{ value: money(x.rental.dailyCents), unit: 'a day', label: 'Rent one from', icon: 'key', key: true }, { value: money(x.rental.weeklyCents), unit: 'a week', label: 'Or weekly', icon: 'calendar' }] : [])];
    if (paras.length) add({ id: 'value', heading: `${x.name}: price new and value`, paras, stats: vstats });
  }

  // ---------------------------------------------------------------- our services, with every synonym listed
  if (x.services?.length || x.synonyms?.length) {
    const paras: string[] = [];
    if (x.synonyms?.length) paras.push(T(`Renting this car is also searched as ${list(x.synonyms.map((s) => `"${s}"`))}: it is the same service.`));
    if (x.services?.length) paras.push(T(`Besides renting, we help with the ${x.name}: ${list(x.services.slice(0, 8).map((s) => s.name.toLowerCase()))}.`));
    add({ id: 'services', heading: `Our services for the ${x.name}`, paras, links: (x.services ?? []).map((s) => ({ href: s.href, label: `${s.name}: ${x.name}${where ? ` in ${where}` : ''}` })) });
  }

  // ---------------------------------------------------------------- travel time to us
  if (p && p.km !== null) {
    const mins = driveMinutes(p.km);
    const paras = [T(`${where} is about ${km1(p.km)} km in a straight line from ${p.originLabel}, roughly ${mins} minutes by road (estimated from the distance).`)];
    if (p.inReach && p.deliveryFromCents) paras.push(T(`Or we bring the car to you in ${where}: from ${money(p.deliveryFromCents)} each way. Collecting it yourself is free.`));
    else paras.push(T(`Collecting the car yourself is free; we deliver within ${p.reachKm} km and reply on any address further out.`));
    add({ id: 'travel', heading: `Getting the ${x.name} to ${where}`, paras, table: { head: ['From', 'Distance', 'By road'], rows: [[where, `${km1(p.km)} km`, `about ${mins} minutes`]] },
      stats: [{ value: km1(p.km), unit: 'km', label: `From ${p.originLabel}`, icon: 'route', key: true }, { value: String(mins), unit: 'min', label: 'By road, about', icon: 'clock', key: true },
        ...(p.inReach && p.deliveryFromCents ? [{ value: money(p.deliveryFromCents), unit: 'each way', label: `Delivery to ${where}`, icon: 'truck', key: true }] : [{ value: 'Free', label: 'Collect it yourself', icon: 'key' }])] });
    faq.push({ question: `How long does it take to get from ${where} to ${f.brand}?`, answer: `About ${mins} minutes by road (${km1(p.km)} km in a straight line).` });
  }

  // ---------------------------------------------------------------- tolls
  {
    const cf = p ? cityFacts({ name: p.name, kind: p.kind, region: p.region }, p.parentCity) : null;
    const on407 = !!cf?.highways.some((h) => /407/.test(h));
    const paras = [T(`Highway 407 ETR has no toll booths: it bills by plate after the trip. On a ${f.brand} rental the toll is yours${f.tollFeeCents ? `, plus ${money(f.tollFeeCents)} for each toll invoice we pass on` : ''}.${on407 ? ` The 407 runs through ${p!.kind === 'neighbourhood' && p!.parentCity ? p!.parentCity : where}.` : ''}`)];
    if (cf) paras.push(T(`Highways through ${p!.kind === 'neighbourhood' && p!.parentCity ? p!.parentCity : where}: ${list(cf.highways)}.`));
    add({ id: 'tolls', heading: `Tolls${where ? ` around ${where}` : ''}`, paras, stats: [{ value: '407 ETR', label: on407 ? 'Runs through it, billed by plate' : 'Billed by plate, no toll booths', icon: 'receipt' },
      ...(f.tollFeeCents ? [{ value: money(f.tollFeeCents), label: 'Per toll invoice we pass on', icon: 'dollar' }] : []), ...(cf ? [{ value: String(cf.highways.length), label: cf.highways.length === 1 ? 'Highway through it' : 'Highways through it', icon: 'route' }] : [])] });
    attr.push(`407 ETR tolls: ${ETR407.source}`);
    if (cf) attr.push(`Highways: ${cf.source}`);
  }

  // ---------------------------------------------------------------- production facts
  {
    const paras: string[] = [];
    const start = m.one('production_start'), end = m.one('production_end'), plants = m.many('assembly_plant').map((q) => q.value);
    if (start || plants.length) paras.push(T(`The ${x.make} ${x.model} ${start ? `was built from ${start.value}${end ? ` to ${end.value}` : ''}` : 'is built'}${plants.length ? ` at ${list(plants.slice(0, 4))}` : ''}.`));
    const total = num(m.one('production_total')), na = num(m.one('na_sales'));
    if (total) paras.push(T(`About ${int(total)} were built.`));
    if (na) paras.push(T(`About ${int(na)} were sold in North America.`));
    const years = (x.years ?? []).map((y) => y.year).filter((y) => y >= 2005);
    if (years.length) paras.push(T(`The EPA lists the ${x.model} for ${years.length} model ${years.length === 1 ? 'year' : 'years'} from 2005: ${Math.min(...years)} to ${Math.max(...years)}${Math.max(...years) >= new Date().getFullYear() ? ', and it is still in production' : ''}.`));
    const pstats: DepthStat[] = [...(start ? [{ value: start.value, label: 'Built from', icon: 'calendar' }] : []), ...(total ? [{ value: int(total), label: 'Built', icon: 'fleet' }] : []),
      ...(na ? [{ value: int(na), label: 'Sold in North America', icon: 'users' }] : []), ...(plants.length ? [{ value: String(plants.length), label: plants.length === 1 ? 'Assembly plant' : 'Assembly plants', icon: 'pin' }] : [])];
    if (paras.length) add({ id: 'production', heading: `${x.make} ${x.model}: production`, paras, stats: pstats });
  }

  // ---------------------------------------------------------------- competitors
  if (x.similar?.length) {
    const xs = x.similar.slice(0, 8);
    const rated = xs.filter((s) => ok(ev ? s.kwh100 : s.l100));
    add({ id: 'competitors', heading: `Cars like the ${x.name}`, paras: [T(`The ${x.name} competes with the ${list(xs.slice(0, 5).map((s) => s.name))}${rated.length ? `; the table compares their best combined ratings` : ''}.`)],
      table: rated.length ? { head: ['Car', ev ? 'kWh/100 km' : 'L/100 km'], rows: rated.map((s) => [s.name, n1((ev ? s.kwh100 : s.l100)!)]) } : undefined,
      chart: rated.length > 1 ? { caption: `Best combined rating (${ev ? 'kWh' : 'L'}/100 km, lower uses less)`, bars: rated.map((s) => ({ label: s.name, value: (ev ? s.kwh100 : s.l100)!, text: n1((ev ? s.kwh100 : s.l100)!) })) } : undefined,
      links: xs.map((s) => ({ href: s.path, label: s.name })) });
  }

  // ---------------------------------------------------------------- who rents it (our own completed trips)
  {
    const t = x.extras?.trips;
    const suits = renterTypes(x.specs);
    const suitsLine = suits.length ? T(`From its own figures it suits ${list(suits.map((r) => `${r.type.toLowerCase()} (${r.why})`))}.`) : null;
    if (t && t.n >= 3) {
      const bands: Array<[string, number]> = [['1 or 2 days', t.short], ['3 to 27 days', t.week], ['28 days or more', t.month]];
      const paras = [T(`Our renters have taken our ${x.model} cars on ${t.n} trips, ${n1(t.avg_days)} days long on average${t.avg_km_day ? `, driving about ${int(t.avg_km_day)} km a day` : ''}.`),
        T(`By trip length: ${list(bands.filter(([, v]) => v > 0).map(([l, v]) => `${pct(v, t.n)}% for ${l}`))}.`)];
      if (t.occasions) paras.push(T(`${t.occasions} ${t.occasions === 1 ? 'was' : 'were'} for a birthday or a holiday.`));
      if (suitsLine) paras.push(suitsLine);
      add({ stats: [{ value: String(t.n), label: 'Trips with us', icon: 'users' }, { value: n1(t.avg_days), unit: 'days', label: 'Average trip', icon: 'calendar' }, ...(t.avg_km_day ? [{ value: int(t.avg_km_day), unit: 'km', label: 'Driven a day', icon: 'route' }] : [])],
        id: 'renters', heading: `Who rents the ${x.model}`, paras, chart: { caption: `Our ${x.model} trips by length (share of ${t.n})`, bars: bands.map(([label, v]) => ({ label, value: pct(v, t.n), text: `${pct(v, t.n)}%` })) } });
    } else if (suitsLine) {
      add({ id: 'renters', heading: `Who the ${x.name} suits`, paras: [suitsLine] });
    }
  }

  // ---------------------------------------------------------------- trims (no page of their own any more: listed here)
  if (x.trims?.length) {
    add({ stats: [{ value: String(x.trims.length), label: x.trims.length === 1 ? 'Canadian trim' : 'Canadian trims', icon: 'key', key: true }], id: 'trims', heading: `${x.name} trims`, paras: [T(`In Canada the ${x.name} was sold as the ${list(x.trims.map((t) => t.name))}. Every trim is covered on this page.`)],
      table: { head: ['Trim', 'Engine'], rows: x.trims.map((t) => [t.name, list(t.engines) || 'By trim']) } });
  }

  // ---------------------------------------------------------------- features
  {
    const paras: string[] = [];
    const byTrim = new Map<string, string[]>();
    for (const r of m.many('features')) byTrim.set(r.trim || 'Every trim', [...(byTrim.get(r.trim || 'Every trim') ?? []), r.value]);
    for (const [t, xs] of byTrim) paras.push(T(`${t}: ${list(xs.slice(0, 10))}.`));
    const rows: string[][] = [];
    for (const [label, field] of [['Apple CarPlay', 'carplay'], ['Android Auto', 'android_auto'], ['Sunroof', 'sunroof'], ['Headlights', 'headlights']] as const) { const s = m.one(field); if (s) rows.push([label, s.value]); }
    if (paras.length || rows.length) add({ id: 'features', heading: `${x.name}: features`, paras: paras.length ? paras : [T(`The ${x.name}'s equipment, as its source lists it.`)], table: rows.length ? { head: ['Feature', 'Value'], rows } : undefined });
  }

  // ---------------------------------------------------------------- seats and doors
  {
    const seats = m.one('seats'), doors = m.one('doors'), pax = m.one('passengers'), ours = x.extras?.fleet?.seats ?? null;
    const paras: string[] = [];
    if (seats || doors) paras.push(T(`The ${x.name} has ${[seats ? `${seats.value} seats` : '', doors ? `${doors.value} doors` : ''].filter(Boolean).join(' and ')}${pax && pax.value !== seats?.value ? `, for ${pax.value} people` : ''}.`));
    if (ours && (!seats || String(ours) !== seats.value)) paras.push(T(`Our ${x.model} cars seat ${ours}.`));
    if (x.vclass) paras.push(T(`EPA size class: ${x.vclass.toLowerCase()}.`));
    const sstats: DepthStat[] = [...(seats || ours ? [{ value: seats?.value ?? String(ours), label: 'Seats', icon: 'seat', key: true }] : []), ...(doors ? [{ value: doors.value, label: 'Doors', icon: 'car' }] : []),
      ...(x.vclass ? [{ value: x.vclass.toLowerCase(), label: 'EPA size class', icon: 'fleet' }] : [])];
    if (seats || doors || ours) add({ id: 'seats', heading: `${x.name}: seats and doors`, paras, stats: sstats });
  }

  // ---------------------------------------------------------------- luggage, with the fit tool
  {
    const cargo = num(m.one('cargo_l'));
    const epaL = first(pt.map((q) => q.luggage_cuft));
    const litres = cargo ?? (epaL ? cuftToL(epaL) : null);
    const bags = num(m.one('suitcases'));
    if (litres) {
      const paras = [T(`The ${x.name} holds ${int(litres)} L of luggage${cargo ? '' : ` (the EPA's ${epaL} cubic feet, converted)`}${bags ? `, about ${bags} suitcases` : ''}.`),
        'Check what fits: add your bags below. Sizes are the airline limits, and you can type your own.'];
      const fit = luggageFit(x.specs);
      add({ stats: [{ value: int(litres), unit: 'L', label: 'Luggage space', icon: 'bag', key: true }, ...(bags ? [{ value: String(bags), label: 'Suitcases, about', icon: 'bag' }] : [])],
        id: 'luggage', heading: `${x.name}: luggage space`, paras: fit ? [...paras, T(fit.basis)] : paras, tool: { kind: 'luggage', litres, suitcases: bags },
        table: fit ? { head: ['Bag', 'Fits'], rows: fit.rows } : undefined });
      faq.push({ question: `How much luggage fits in the ${x.name}?`, answer: T(`${int(litres)} L of luggage space${bags ? `, about ${bags} suitcases` : ''}.`) });
    }
  }

  // ---------------------------------------------------------------- battery and charging (instead of engine data on an electric car)
  if (ev) {
    const paras: string[] = [];
    const batt = num(m.one('battery_kwh')) ?? first(pt.map((q) => q.battery_kwh));
    const dc = m.one('charge_dc_kw'), ac = m.one('charge_ac_kw'), conn = m.one('charge_connector');
    const h240 = first(pt.map((q) => q.charge240_h));
    const range = num(m.one('range_km')) ?? first(pt.map((q) => q.ev_range_km));
    if (batt) paras.push(T(`Battery: ${n1(batt)} kWh${range ? `, about ${int(range)} km of range` : ''}.`));
    if (dc) paras.push(T(`It charges at up to ${dc.value} kW on a DC fast charger.`));
    if (ac) paras.push(T(`At home or on a Level 2 charger it takes up to ${ac.value} kW.`));
    if (h240) paras.push(T(`A full charge on a 240-volt charger takes about ${n1(h240)} hours (EPA).`));
    if (conn) paras.push(T(`Connector: ${conn.value}.`));
    const rows = [['Battery', batt ? `${n1(batt)} kWh` : ''], ['Range', range ? `${int(range)} km` : ''], ['DC fast charging', dc ? `${dc.value} kW` : ''], ['Level 2 charging', ac ? `${ac.value} kW` : ''],
      ['Full charge at 240 V', h240 ? `${n1(h240)} h` : ''], ['Connector', conn?.value ?? '']].filter((r) => r[1]);
    const estats: DepthStat[] = [...(batt ? [{ value: n1(batt), unit: 'kWh', label: 'Battery', icon: 'plug', key: true }] : []), ...(dc ? [{ value: dc.value, unit: 'kW', label: 'DC fast charging', icon: 'plug' }] : []),
      ...(h240 ? [{ value: n1(h240), unit: 'h', label: 'Full charge at 240 V', icon: 'clock' }] : [])];
    if (paras.length) add({ id: 'ev', heading: `${x.name}: battery and charging`, paras, stats: estats, table: { head: ['Figure', 'Value'], rows } });
  }

  // ---------------------------------------------------------------- airport and transit (GTFS feeds and OpenStreetMap)
  if (p) {
    const paras: string[] = [];
    if (p.airport) paras.push(T(`The nearest airport is ${p.airport.name}${p.airport.iata ? ` (${p.airport.iata})` : ''}, about ${km1(p.airport.km)} km from ${where}.${f.airports.length ? ` We deliver at ${list(f.airports)}.` : ''}`));
    const stops = (x.pois ?? []).filter((q) => ['go_station', 'rail_station', 'subway_station', 'bus_stop'].includes(q.kind) && q.km <= 5).slice(0, 10);
    const go = stops.filter((q) => q.kind === 'go_station' || (q.kind === 'rail_station' && /^GO/i.test(q.agency ?? '')));
    if (go[0]) paras.push(T(`The nearest GO station is ${go[0].name}, ${km1(go[0].km)} km away.`));
    const sub = stops.filter((q) => q.kind === 'subway_station');
    if (sub[0]) paras.push(T(`Subway and LRT: ${list(sub.slice(0, 3).map((q) => `${q.name} (${km1(q.km)} km)`))}.`));
    if (paras.length || stops.length) {
      add({ stats: [...(p.airport ? [{ value: km1(p.airport.km), unit: 'km', label: `To ${p.airport.iata ?? p.airport.name}`, icon: 'plane' }] : []), ...(go[0] ? [{ value: km1(go[0].km), unit: 'km', label: `To ${go[0].name}`, icon: 'pin' }] : []),
        ...(stops.length ? [{ value: String(stops.length), label: 'Transit stops within 5 km', icon: 'route' }] : [])],
        id: 'transit', heading: `Airport and transit near ${where}`, paras: paras.length ? paras : [T(`Transit stops near ${where}, from the agencies' published feeds.`)],
        table: stops.length ? { head: ['Stop', 'Agency', 'Distance'], rows: stops.map((q) => [q.name, q.agency ?? '', `${km1(q.km)} km`]) } : undefined });
      for (const a of new Set(stops.map((q) => q.attribution))) attr.push(a);
    }
  }

  // ---------------------------------------------------------------- add-ons (the add-on list, before HST)
  if (x.extras?.addons?.length) {
    const xs = x.extras.addons;
    add({ id: 'addons', heading: `Add-ons for the ${x.name}`, paras: [T(`Add to your trip: ${list(xs.slice(0, 6).map((a) => a.name.toLowerCase()))}. Prices are before HST.`)],
      table: { head: ['Add-on', 'Price'], rows: xs.map((a) => [a.name, `${money(a.price_cents)} ${UNIT[a.unit] ?? ''}${a.cap_cents ? `, up to ${money(a.cap_cents)}` : ''}`.trim()]) } });
  }

  return { sections: out, faq, attributions: attr };
}

/** The payments we take, in a sentence (Program settings: card types and card payments). */
export function paymentsLine(p: VsExtras['payments']): string | null {
  if (!p || !p.cards) return null;
  return p.card_types === 'credit' ? 'Payment: the rental and the deposit hold go on a credit card, or on a debit card you choose when you pay (the deposit is higher with debit).' : 'Payment: we take credit, debit and prepaid cards for the rental and the deposit hold.';
}

/** The page's sections in the owner's order: depth.ts's (cars, parking, requirements, ratings, maintenance, issues, related)
 *  and this module's, the requirements with the payments we take. */
export function mergeVehicleDepth(depth: DepthText, vs: ReturnType<typeof buildVehicleSections>, payments?: VsExtras['payments']): DepthText {
  const pay = paymentsLine(payments ?? null);
  const base = depth.sections.map((s) => (s.id === 'requirements' && pay ? { ...s, heading: s.heading.replace(/^What you need to rent/, 'Licences, payments and what you need to rent'), paras: [...s.paras, pay] } : s));
  const all = [...base.map((s) => ({ icon: SECTION_ICON[s.id], ...s })), ...vs.sections];
  const rank = (id: DepthSectionId) => { const i = VEHICLE_ORDER.indexOf(id); return i < 0 ? VEHICLE_ORDER.length : i; };
  const sections = all.sort((a, b) => rank(a.id) - rank(b.id));
  const w = (s: string) => (s.match(/[\p{L}\p{N}$][\p{L}\p{N}$.,'%/-]*/gu) ?? []).length;
  const words = sections.reduce((n, s) => n + w(s.heading) + s.paras.reduce((k, q) => k + w(q), 0) + (s.table ? s.table.rows.flat().reduce((k, q) => k + w(q), 0) : 0), 0);
  return { sections, faq: [...depth.faq, ...vs.faq].slice(0, 14), attributions: [...new Set([...depth.attributions, ...vs.attributions])], words };
}
