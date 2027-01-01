// The depth sections of the programmatic pages (release 35, part M; docs/changes/2026-11-08-r35-seo-depth.md): cars
// and prices, local logistics, requirements, the car's figures, a comparison checklist, questions and related links,
// every sentence written from the page's own data (the database's facts, the sourced page data, the vetted city facts
// of local-data.ts) or a value computed from it (a distance, a drive time, a cost to drive 100 km). A fact that is not
// in the input is left out, with its sentence: there is no generic text. Pure and fast (no database, no model).
// Relative imports only (the unit test runs it in Node).
import { withArticle } from '../../lib/article.ts';
import { money } from '../../lib/format.ts';
import { driveMinutes } from '../places/copy.ts';
import { cityFacts, ETR407 } from './local-data.ts';
import { drivingScore, estimateFigures, ESTIMATE_DATE, kitRatings, kitSentences, kitTable, luggageFit, RATING_METHOD, renterTypes, SOURCE_LABEL } from './car-kit.ts';

export interface DepthTable { head: string[]; rows: string[][] }
/** REQ-678: a bar chart of a section (every bar a sourced or computed figure, its text the value as shown; max: the scale's
 *  top, as 10 for the ratings, else the largest bar) and the tools a section opens (the luggage fit tool). */
export interface DepthChart { caption: string; bars: Array<{ label: string; value: number; text: string }>; max?: number }
export interface DepthTool { kind: 'luggage'; litres: number; suitcases: number | null }
export type DepthSectionId = 'cars' | 'logistics' | 'parking' | 'requirements' | 'car' | 'ratings' | 'maintenance' | 'issues' | 'compare' | 'related'
  | 'driving-score' | 'luggage-fit' | 'who-for' | 'rivals' | 'costs' | 'estimates'
  | 'performance' | 'fuel' | 'tires' | 'oil' | 'photos' | 'gas' | 'score' | 'places' | 'events' | 'colours' | 'generations' | 'value' | 'services' | 'travel'
  | 'tolls' | 'production' | 'competitors' | 'renters' | 'trims' | 'features' | 'seats' | 'luggage' | 'ev' | 'transit' | 'addons';
export interface DepthSection { id: DepthSectionId; heading: string; paras: string[]; table?: DepthTable; links?: Array<{ href: string; label: string }>;
  /** REQ-678: the section's icon (the search page kit's set), its chart and its tool */
  icon?: string; chart?: DepthChart; tool?: DepthTool;
  /** REQ-815: what the section shows as a picture (the same figures as its text): stat tiles, a score dial, paint swatches,
   *  dated rows. The text stays in the page under them. */
  stats?: DepthStat[]; /** its figures stand in the glance row only, not again in the card */ glanceOnly?: boolean; gauge?: { value: number; max: number; label: string }; swatches?: Array<{ name: string; code?: string }>; timeline?: DepthWhen[] }
/** One figure as a tile: the value as shown, its unit, what it is; key: it also goes in the page's "At a glance" row;
 *  meter: how full its little bar is (0 to 1), for a figure with a natural scale. */
export interface DepthStat { value: string; unit?: string; label: string; icon?: string; key?: boolean; meter?: number }
export interface DepthWhen { when: string; title: string; sub?: string; href?: string }
export interface DepthText { sections: DepthSection[]; faq: Array<{ question: string; answer: string }>; attributions: string[]; words: number }

/** The site's facts every page shows (public.site_facts and the Program settings behind it). */
export interface DepthFacts {
  brand: string; minAge: number; youngBands: Array<{ from: number; to: number; feeCents: number | null }>; licenceClasses: string[]; otherLicenceReview: boolean;
  depositTiersCents: number[]; tollFeeCents: number | null; additionalDriverBps: number | null; deductibleCents: number | null; hstBps: number;
  maxDays: number; weekFrom: number; coverOptions: string[]; airports: string[];
  /** cents a litre of regular gas, extra for premium, cents a kWh (Program settings, the vehicle pages' prices) */
  fuel?: { gasCents: number; premiumExtraCents: number; kwhCents: number } | null;
  /** the fee schedule (fee types with a standard amount, before HST) */
  fees?: Array<{ label: string; unit: string; amountCents: number; capCents: number | null }>;
  /** booking notice and the cancellation tiers (Program settings) */
  /** the add-ons a renter can book (fee codes winter_tire, baby_seat, additional_driver) and the ways to pay (e-Transfer always; cards while the processor takes them) */
  addOns?: Array<{ label: string; unit: string; amountCents: number; capCents: number | null }>; payments?: string[];
  noticeHours?: number | null; cancellation?: { graceHours: number; graceBps: number; earlyHours: number; earlyBps: number; lateHours: number; midBps: number } | null;
}
export interface DepthCar {
  name: string; path: string; dailyCents: number; weeklyCents: number; monthlyCents: number; depositCents: number; kmPerDay?: number | null;
  seats?: number | null; transmission?: string | null; fuel?: string | null; className?: string | null; isSample?: boolean;
}
export interface DepthPoi { kind: 'go_station' | 'rail_station' | 'subway_station' | 'bus_stop' | 'hotel' | 'parking_lot' | 'street_parking'; agency: string | null; name: string; km: number; source: 'gtfs' | 'osm'; attribution: string;
  detail?: { parking?: string; fee?: string; capacity?: number; maxstay?: string; operator?: string; sides?: string } | null }
export interface DepthPlace {
  name: string; label: string; kind: string; region: string | null; parentCity?: string | null;
  /** the parent city's page of the same kind: a neighbourhood links to it for the facts of the whole city */
  parentPath?: string | null;
  /** straight-line km from the office (null when the place has no coordinates) */
  km: number | null; originLabel: string; inReach: boolean; reachKm: number; deliveryFromCents: number | null;
  airport?: { name: string; iata: string | null; km: number } | null;
  nearby?: Array<{ name: string; path: string; km?: number | null }>;
}
/** A spec row of vehicle_specs: its value and its source. */
export interface DepthSpec { field: string; value: string; code?: string | null; trim?: string; source: string; source_url: string }
export interface DepthVehicle {
  name: string; specs: DepthSpec[]; year?: number | null; segment?: string | null;
  /** L/100 km combined from the car's own facts when vehicle_specs has none (the listing's consumption) */
  l100?: number | null; kwh100?: number | null; premium?: boolean;
  /** NHTSA recalls and owner complaints loaded for the page's model year (vehicle_buy_extras) */
  safety?: { year: number | null; recalls: Array<{ campaign: string; date: string | null; component: string | null; summary: string | null }> | null; complaints: { total: number; components: Array<{ component: string; n: number }> } | null } | null;
  maintenance?: { per_year_cents: number; per_10k_km_cents: number; assumptions: string; source: string; source_url: string } | null;
}
export interface CostFacts {
  costs: Array<{ kind: 'oil' | 'tires' | 'rims'; basis: 'recorded' | 'entered'; n: number; amount_cents: number; low_cents: number | null; high_cents: number | null; dated_on: string; label: string | null; source_name: string | null; source_url: string | null }>;
  value: { black_book_cents: number | null; purchase_cents?: number | null; n_purchase?: number; black_book_of_bought_cents?: number | null; n: number; msrp_cad: number | null; ask_min_cents: number | null; ask_max_cents: number | null } | null;
}
export interface DepthInput {
  path: string; facts: DepthFacts;
  /** the page's own cars (sample cars are left out of prices); fallback: the nearest similar cars when the page has none */
  cars: DepthCar[]; fallbackCars?: DepthCar[];
  /** the lowest prices of all the page's cars, when cars holds only the first of them: the page names one lowest price */
  lows?: { min_daily_cents: number | null; min_weekly_cents: number | null; min_monthly_cents: number | null };
  place?: DepthPlace | null; pois?: DepthPoi[]; vehicle?: DepthVehicle | null;
  /** a comparison page: the company the searcher compared (named only as that) and whether it is a versus page */
  compare?: { company: string; versus: boolean } | null;
  /** same-year, same-class models of other makes from the catalog (public.vehicle_rivals), and the events of /events with their sources */
  rivals?: Array<{ name: string; path: string; l100: number | null; vclass: string | null }>;
  /** public.vehicle_cost_facts: what the model's oil, tires and rims cost us (recorded) or an Admin entered (dated source), and its value (Black Book, asking prices) */
  costFacts?: CostFacts | null;
  events?: Array<{ name: string; city: string; when: string; path: string; sourceName: string; sourceUrl: string }>;
  related?: { cars?: Array<{ href: string; label: string }>; places?: Array<{ href: string; label: string }>; guides?: Array<{ href: string; label: string }> };
  topic?: string;
  /** REQ-1045: one of the thousands of place or vehicle pages. What every one of them would repeat (each car's price line and
   *  the price table under the car cards, the rental rules and fees, a list the table under it shows again) is left to the
   *  page that owns it and linked; the page keeps its own facts. */
  brief?: boolean;
  /** sections the page already has in its own form (the car page's requirements) */
  omit?: DepthSection['id'][];
}

const T = (s: string) => s.replace(/\s+/g, ' ').trim();
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const km1 = (n: number) => (n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
const pctOf = (bps: number) => `${+(bps / 100).toFixed(2)}%`;
const words = (s: string) => (s.match(/[\p{L}\p{N}$][\p{L}\p{N}$.,'%/-]*/gu) ?? []).length;
const POI_LABEL: Record<DepthPoi['kind'], string> = { go_station: 'GO stations', rail_station: 'Train stations', subway_station: 'Subway and LRT stations', bus_stop: 'Bus stops', hotel: 'Hotels',
  parking_lot: 'Parking lots and garages', street_parking: 'Streets with parking' };

/** The specs by field (the first value of a field; several values of a list field). */
function specMap(specs: DepthSpec[]) {
  const one = new Map<string, DepthSpec>();
  const many = new Map<string, DepthSpec[]>();
  for (const s of specs) { if (!one.has(s.field)) one.set(s.field, s); many.set(s.field, [...(many.get(s.field) ?? []), s]); }
  return { one: (f: string) => one.get(f), many: (f: string) => many.get(f) ?? [] };
}

/** The cost to drive 100 km: litres (or kWh) a 100 km times the price set in Program settings. */
/** r50 hotfix 2: a full tank (tank litres x the litre price) or a full charge (battery kWh x the kWh price), and the
 *  range: the published range when there is one, else the tank over the combined use. Null without real figures. */
export function fullTank(v: { tankL?: number | null; batteryKwh?: number | null; l100?: number | null; kwh100?: number | null; rangeKm?: number | null; premium?: boolean }, fuel: DepthFacts['fuel']):
  { what: string; cents: number; basis: string; rangeKm: number | null; rangeFrom: string; ev: boolean } | null {
  if (!fuel) return null;
  const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const published = ok(v.rangeKm) ? Math.round(v.rangeKm) : null;
  if (ok(v.kwh100) && ok(v.batteryKwh) && fuel.kwhCents > 0) {
    return { what: 'A full charge', cents: Math.round(v.batteryKwh * fuel.kwhCents), basis: `${v.batteryKwh} kWh at ${money(fuel.kwhCents, { cents: true })} a kWh`, ev: true,
      rangeKm: published ?? Math.round((v.batteryKwh / v.kwh100) * 100), rangeFrom: published ? ' (the published range)' : ' (the battery over the rated use)' };
  }
  if (ok(v.tankL) && fuel.gasCents > 0) {
    const c = fuel.gasCents + (v.premium ? fuel.premiumExtraCents : 0);
    const est = ok(v.l100) ? Math.round((v.tankL / v.l100) * 100) : null;
    return { what: 'A full tank', cents: Math.round(v.tankL * c), basis: `${v.tankL} L at ${money(c, { cents: true })} a litre of ${v.premium ? 'premium' : 'regular'}`, ev: false,
      rangeKm: published ?? est, rangeFrom: published ? ' (the published range)' : ' (the tank over the combined rating)' };
  }
  return null;
}
export function costPer100(v: { l100?: number | null; kwh100?: number | null; premium?: boolean }, fuel: DepthFacts['fuel']): { cents: number; basis: string } | null {
  if (!fuel) return null;
  if (v.kwh100 && v.kwh100 > 0) return { cents: Math.round(v.kwh100 * fuel.kwhCents), basis: `${v.kwh100} kWh per 100 km at ${money(fuel.kwhCents, { cents: true })} a kWh` };
  if (v.l100 && v.l100 > 0) { const c = fuel.gasCents + (v.premium ? fuel.premiumExtraCents : 0); return { cents: Math.round(v.l100 * c), basis: `${v.l100} L/100 km at ${money(c, { cents: true })} a litre of ${v.premium ? 'premium' : 'regular'} gas` }; }
  return null;
}
/** "7.8 L/100 km" (or "8.1 L/100km combined") from a listing's consumption text; null when it gives no figure. */
export function parseL100(text: string | null | undefined): number | null {
  const m = /(\d{1,2}(?:\.\d)?)\s*L\s*\/\s*100\s*km/i.exec(text ?? '');
  return m ? Number(m[1]) : null;
}

function carLine(c: DepthCar): string {
  const bits = [`${money(c.dailyCents)} a day`, `${money(c.weeklyCents)} a week`, `${money(c.monthlyCents)} for 30 days`, `a ${money(c.depositCents)} deposit`];
  if (c.kmPerDay) bits.push(`${c.kmPerDay} km a day included`);
  const FUEL: Record<string, string> = { gasoline: 'gas', diesel: 'diesel', hybrid: 'hybrid', plug_in_hybrid: 'plug-in hybrid', electric: 'electric' };
  const spec = [c.className ? c.className.replace(/_/g, ' ') : '', c.seats ? `${c.seats} seats` : '', c.transmission ? c.transmission.toLowerCase() : '', c.fuel && FUEL[c.fuel] ? FUEL[c.fuel]! : ''].filter(Boolean).join(', ');
  return T(`${c.name}: ${list(bits)}${spec ? ` (${spec})` : ''}.`);
}

/** The value of a model from public.vehicle_cost_facts: Black Book against MSRP and against what we paid, and our asking
 *  prices. One builder for every page that shows it (the value section here and on the year pages, vehicle-sections.ts). */
export function valueParas(name: string, cv: CostFacts['value'] | null): string[] {
  const paras: string[] = [];
  if (!cv) return paras;
  if (cv.black_book_cents) paras.push(T(`The Canadian Black Book average trade-in value of our ${name}${cv.n > 1 ? ` (${cv.n} cars)` : ''} is ${money(cv.black_book_cents)}${cv.msrp_cad ? `, ${Math.round((1 - cv.black_book_cents / cv.msrp_cad) * 100)}% ${cv.black_book_cents <= cv.msrp_cad ? 'below' : 'above'} its ${money(cv.msrp_cad)} CAD list price` : ''}.`));
  if (cv.purchase_cents && cv.black_book_of_bought_cents) paras.push(T(`We paid ${money(cv.purchase_cents)} on average${cv.n_purchase && cv.n_purchase > 1 ? ` for ${cv.n_purchase} of these cars` : ''}, before HST. Their Canadian Black Book trade-in value today averages ${money(cv.black_book_of_bought_cents)}, ${Math.round((1 - cv.black_book_of_bought_cents / cv.purchase_cents) * 100)}% ${cv.black_book_of_bought_cents <= cv.purchase_cents ? 'below' : 'above'} what we paid.`));
  if (cv.ask_min_cents) paras.push(T(`${cv.ask_max_cents && cv.ask_max_cents !== cv.ask_min_cents ? `Our cars of this model for sale are asking ${money(cv.ask_min_cents)} to ${money(cv.ask_max_cents)}` : `A car of this model for sale from us is asking ${money(cv.ask_min_cents)}`}.`));
  return paras;
}

/** The depth text of one page. */
export function buildDepth(x: DepthInput): DepthText {
  const f = x.facts;
  const p = x.place ?? null;
  const sections: DepthSection[] = [];
  const faq: DepthText['faq'] = [];
  const attributions: string[] = [];
  const real = x.cars.filter((c) => !c.isSample && c.dailyCents > 0);
  const where = p?.name ?? '';
  // REQ-1045: a place and term page says each fact once, and only its own: what the whole city or every page shares is on the
  // city's page or the rules pages, linked
  const lean = !!x.brief && !!p && !x.vehicle;

  // ---------------------------------------------------------------- cars and prices
  {
    const paras: string[] = [];
    const stats: DepthStat[] = [];
    let table: DepthTable | undefined;
    const shown = real.length ? real : (x.fallbackCars ?? []).filter((c) => !c.isSample && c.dailyCents > 0).slice(0, 6);
    if (shown.length) {
      const sorted = [...shown].sort((a, b) => a.dailyCents - b.dailyCents);
      const lo = sorted[0]!, hi = sorted[sorted.length - 1]!;
      const low = real.length ? x.lows : undefined;
      const dayLo = low?.min_daily_cents ?? lo.dailyCents;
      const weekLo = low?.min_weekly_cents ?? Math.min(...shown.map((c) => c.weeklyCents)), monthLo = low?.min_monthly_cents ?? Math.min(...shown.map((c) => c.monthlyCents));
      const depLo = Math.min(...shown.map((c) => c.depositCents)), depHi = Math.max(...shown.map((c) => c.depositCents));
      // brief: the page's car cards and the figures below already say it
      if (real.length && !x.brief) paras.push(T(`${real.length} ${real.length === 1 ? 'car matches' : 'cars match'} this page on ${f.brand} right now. Daily rates run from ${money(lo.dailyCents)} (${lo.name}) to ${money(hi.dailyCents)} (${hi.name}); the lowest weekly rate is ${money(weekLo)} and the lowest 30-day rate ${money(monthLo)}. ${depLo === depHi ? `The deposit is ${money(depLo)}` : `Deposits run from ${money(depLo)} to ${money(depHi)}`}, held on your card before pickup. Prices are before ${pctOf(f.hstBps)} HST.`));
      // the figures are those of other cars, so this line stays on every page
      if (!real.length) paras.push(T(`The closest cars to this page on ${f.brand}, ready to book now, start at ${money(lo.dailyCents)} a day (${lo.name}), ${money(weekLo)} a week and ${money(monthLo)} for 30 days${p && p.km !== null ? `, and any of them can be brought to ${where}, about ${driveMinutes(p.km)} minutes by road from ${p.originLabel}` : ''}. Want this exact car? Request it and we look for one for your dates.`));
      stats.push({ value: money(dayLo), unit: 'a day', label: real.length ? 'Rent from' : 'Similar cars from', icon: 'dollar', key: true });
      if (!lean) stats.push({ value: money(weekLo), unit: 'a week', label: 'Weekly from', icon: 'calendar' },
        { value: money(monthLo), unit: '30 days', label: 'Monthly from', icon: 'calendar' }, ...(real.length ? [{ value: String(real.length), label: real.length === 1 ? 'Car ready' : 'Cars ready', icon: 'car' }] : []));
      if (f.weekFrom && !x.brief) paras.push(T(`A trip of ${f.weekFrom} days or more is priced at the weekly rate, and one booking runs up to ${f.maxDays} days.`));
      if (!x.brief) for (const c of sorted.slice(0, 12)) paras.push(carLine(c));
      if (!x.brief) table = { head: ['Car', 'Day', 'Week', '30 days', 'Deposit'], rows: sorted.slice(0, 12).map((c) => [c.name, money(c.dailyCents), money(c.weeklyCents), money(c.monthlyCents), money(c.depositCents)]) };
      if (!x.brief) faq.push({ question: `How much does it cost to rent a car${where ? ` in ${where}` : ''} with ${f.brand}?`, answer: T(`From ${money(lo.dailyCents)} a day, ${money(weekLo)} a week or ${money(monthLo)} for 30 days before HST, on the cars listed today. The deposit is ${depLo === depHi ? money(depLo) : `${money(depLo)} to ${money(depHi)}`}, depending on the car.`) });
    }
    if (p && p.inReach && p.deliveryFromCents) {
      stats.push({ value: money(p.deliveryFromCents), unit: 'each way', label: `Delivery to ${where}`, icon: 'truck' });
      if (!lean) paras.push(T(`Delivery to ${where} starts at ${money(p.deliveryFromCents)} each way, worked out from the distance from ${p.originLabel}; collecting the car yourself costs nothing.`));
      faq.push({ question: `What does delivery to ${where} cost?`, answer: `From ${money(p.deliveryFromCents)} each way. The exact fee for your address is in your offer before you pay.` });
    } else if (p && !p.inReach && p.km !== null) {
      paras.push(T(`${where} is about ${km1(p.km)} km from ${p.originLabel}: pick the car up in Toronto and drive it to ${where}, about ${driveMinutes(p.km)} minutes by road. ${f.brand} delivers within ${p.reachKm} km and replies on any address further out.`));
    }
    if (paras.length || stats.length) sections.push({ id: 'cars', heading: p ? `Cars and prices for ${where}` : 'Cars and prices', paras, table, stats });
  }

  // ---------------------------------------------------------------- local logistics
  if (p && !['country', 'province', 'region', 'area'].includes(p.kind)) {
    const paras: string[] = [];
    const stats: DepthStat[] = [];
    if (p.km !== null) {
      const mins = driveMinutes(p.km);
      stats.push({ value: km1(p.km), unit: 'km', label: `From ${p.originLabel}`, icon: 'route', key: true }, { value: String(mins), unit: 'min', label: 'By road, about', icon: 'clock', key: true });
      if (!lean) paras.push(T(`${where} is about ${km1(p.km)} km in a straight line from ${p.originLabel}, roughly ${mins} minutes by road (estimated from the distance).`));
      faq.push({ question: `How far is ${where} from ${f.brand}?`, answer: `About ${km1(p.km)} km in a straight line from ${p.originLabel}, roughly ${mins} minutes by car.` });
    }
    if (p.airport) {
      stats.push({ value: km1(p.airport.km), unit: 'km', label: `To ${p.airport.iata ?? p.airport.name}`, icon: 'plane', key: true });
      if (!lean) paras.push(T(`The nearest airport is ${p.airport.name}${p.airport.iata ? ` (${p.airport.iata})` : ''}, about ${km1(p.airport.km)} km away.${f.airports.length ? ` ${f.brand} delivers at ${list(f.airports)}.` : ''}`));
      faq.push({ question: `What is the nearest airport to ${where}?`, answer: `${p.airport.name}${p.airport.iata ? ` (${p.airport.iata})` : ''}, about ${km1(p.airport.km)} km away.` });
    }
    const pois = (x.pois ?? []).filter((q) => q.kind !== 'hotel' && q.kind !== 'parking_lot' && q.kind !== 'street_parking');
    const go = pois.filter((q) => q.kind === 'go_station' || (q.kind === 'rail_station' && /^GO/i.test(q.agency ?? ''))).filter((q, i, a) => a.findIndex((o) => o.name === q.name) === i);
    if (go[0]) {
      stats.push({ value: km1(go[0].km), unit: 'km', label: `To ${go[0].name}`, icon: 'pin' });
      if (!lean) paras.push(T(`The nearest GO station is ${go[0].name}, about ${km1(go[0].km)} km away${go.length > 1 ? `; ${list(go.slice(1, 3).map((g) => `${g.name} (${km1(g.km)} km)`))} are next` : ''}.`));
      faq.push({ question: `What is the nearest GO station to ${where}?`, answer: `${go[0].name}, about ${km1(go[0].km)} km away${lean ? '' : ' (GO Transit\'s published stop list)'}.` });
    }
    const cf = cityFacts({ name: p.name, kind: p.kind, region: p.region }, p.parentCity);
    // a neighbourhood's highways and parking rule are its city's: they stay on the city's page
    const cityOwn = !(lean && p.kind === 'neighbourhood' && p.parentPath);
    if (cf?.highways.length && cityOwn) {
      paras.push(T(`Highways through ${p.kind === 'neighbourhood' && p.parentCity ? p.parentCity : where}: ${list(cf.highways)}.`));
      if (cf.highways.some((h) => /407/.test(h))) {
        if (!lean) paras.push(T(`Highway 407 ETR has no toll booths: tolls are billed by plate after the trip. On ${withArticle(f.brand)} rental the toll is yours${f.tollFeeCents ? `, plus ${money(f.tollFeeCents)} for each toll invoice we pass on` : ''}.`));
        faq.push({ question: `Can I drive a rental car on the 407 near ${where}?`, answer: T(`Yes. The 407 ETR bills tolls by plate; on ${withArticle(f.brand)} rental the toll is yours${f.tollFeeCents ? `, plus ${money(f.tollFeeCents)} for each toll invoice` : ''}.`) });
        attributions.push(`407 ETR tolls: ${ETR407.source}`);
      }
      attributions.push(`Highways: ${cf.source}`);
    }
    if (cf?.parking && cityOwn) { paras.push(T(`Parking in ${p.parentCity && p.kind === 'neighbourhood' ? p.parentCity : where}: ${cf.parking.text}`)); attributions.push(`Parking rule: ${cf.parking.source}`); }
    // r50 hotfix 2 (the owner: local gas prices on every place page): the pump prices the site prices fuel with
    // (Program settings, set weekly by staff), named as such; none when they are not set
    if (p.region === 'CA-ON' && f.fuel?.gasCents) {
      stats.push({ value: money(f.fuel.gasCents, { cents: true }), unit: 'a litre', label: 'Regular gas, our price', icon: 'fuel' });
      if (!x.brief) paras.push(T(`Fuel: we price gas at ${money(f.fuel.gasCents, { cents: true })} a litre of regular${f.fuel.premiumExtraCents ? ` and ${money(f.fuel.gasCents + f.fuel.premiumExtraCents, { cents: true })} of premium` : ''}${f.fuel.kwhCents ? `, and charging at ${money(f.fuel.kwhCents, { cents: true })} a kWh` : ''}, the Toronto area pump prices we use for fuel costs this week.`));
      attributions.push('Fuel prices: the pump prices CarmaCars uses, updated by staff');
    }
    let table: DepthTable | undefined;
    const lists = (x.pois ?? []).filter((q) => q.km <= 5 && q.kind !== 'parking_lot' && q.kind !== 'street_parking');
    if (lists.length) {
      const kinds = [...new Set(lists.map((q) => q.kind))];
      for (const k of kinds) {
        const xs = lists.filter((q) => q.kind === k).slice(0, 5);
        if (!x.brief) paras.push(T(`${POI_LABEL[k]} within 5 km: ${list(xs.map((q) => `${q.name}${q.agency && k !== 'hotel' ? ` (${q.agency})` : ''}, ${km1(q.km)} km`))}.`));
      }
      // one row a kind, the names and distances together: the kind and the agency are said once
      if (lean) table = { head: ['Nearby', 'Names and distance'], rows: kinds.map((k) => { const xs = lists.filter((q) => q.kind === k).filter((q, i, a) => a.findIndex((o) => o.name === q.name) === i).slice(0, 5);
        const ag = [...new Set(xs.map((q) => q.agency).filter(Boolean))];
        return [`${POI_LABEL[k]}${k !== 'hotel' && ag.length === 1 ? `, ${ag[0]}` : ''}`, xs.map((q) => `${q.name} ${km1(q.km)} km`).join('; ')]; }) };
      else table = { head: ['Nearby', 'Kind', 'Distance'], rows: lists.slice(0, 20).map((q) => [q.name, `${POI_LABEL[q.kind].replace(/s$/, '').replace(/ stop$/, ' stop')}${q.agency && q.kind !== 'hotel' ? `, ${q.agency}` : ''}`, `${km1(q.km)} km`]) };
      for (const a of new Set(lists.map((q) => q.attribution))) attributions.push(a);
      const hotels = lists.filter((q) => q.kind === 'hotel');
      if (hotels[0] && (!lean || p.inReach)) faq.push({ question: `Can you deliver the car to a hotel in ${where}?`, answer: T(lean ? `Yes, for example to ${list(hotels.slice(0, 3).map((h) => h.name))}.` : `Yes, within our delivery area: give the hotel's address in your request. Hotels near the centre of ${where} include ${list(hotels.slice(0, 3).map((h) => h.name))}.`) });
    }
    const cityLink = !cityOwn && cf ? [{ href: p.parentPath!, label: `Highways and parking rules in ${p.parentCity}` }] : undefined;
    if (paras.length || table || cityLink || (lean && stats.length)) sections.push({ id: 'logistics', heading: `Getting around ${where}`, paras, table, stats, links: cityLink });
  }

  // ---------------------------------------------------------------- parking (release 36: OpenStreetMap lots, garages and street parking)
  if (p) {
    const lots = (x.pois ?? []).filter((q) => q.kind === 'parking_lot' && q.km <= 3).slice(0, 6);
    const streets = (x.pois ?? []).filter((q) => q.kind === 'street_parking' && q.km <= 2).slice(0, 6);
    if (lots.length || streets.length) {
      const paras: string[] = [];
      const lotText = (q: DepthPoi) => {
        const d = q.detail ?? {};
        const bits = [d.parking === 'multi-storey' ? 'garage' : d.parking === 'underground' ? 'underground' : '', d.capacity ? `${d.capacity} spaces` : '', d.fee === 'yes' ? 'paid' : d.fee === 'no' ? 'free' : '', d.maxstay ? `up to ${d.maxstay}` : ''].filter(Boolean);
        return `${q.name}, ${km1(q.km)} km${bits.length ? ` (${bits.join(', ')})` : ''}`;
      };
      if (lots.length) paras.push(T(`Parking lots and garages near the centre of ${where}: ${list(lots.map(lotText))}.`));
      if (streets.length) paras.push(T(`Streets with on-street parking close by: ${list(streets.map((q) => `${q.name}${q.detail?.maxstay ? ` (up to ${q.detail.maxstay})` : q.detail?.fee === 'yes' ? ' (paid)' : ''}`))}. ${lean ? '' : 'Check the signs on the block for the hours.'}`));
      if (!x.brief) paras.push(T(`Need the car brought to you instead? ${f.brand} delivers it to your address, so there is no lot to find on day one.`));
      const table: DepthTable = { head: ['Parking', 'Kind', 'Distance'], rows: [...lots, ...streets].map((q) => [q.name, q.kind === 'street_parking' ? 'Street parking' : q.detail?.parking === 'multi-storey' ? 'Garage' : q.detail?.parking === 'underground' ? 'Underground' : 'Lot', `${km1(q.km)} km`]) };
      const stats: DepthStat[] = [...(lots.length ? [{ value: String(lots.length), label: lots.length === 1 ? 'Lot or garage within 3 km' : 'Lots and garages within 3 km', icon: 'pin' }] : []),
        ...(streets.length ? [{ value: String(streets.length), label: 'Parking streets within 2 km', icon: 'route' }] : []),
        ...(lots[0] ? [{ value: km1(lots[0].km), unit: 'km', label: 'To the nearest lot', icon: 'car' }] : [])];
      sections.push({ id: 'parking', heading: `Parking in ${where}`, paras, table: x.brief ? undefined : table, stats: lean ? undefined : stats });
      faq.push({ question: `Where can I park a rental car in ${where}?`, answer: lean ? T(`${lots.length ? list(lots.slice(0, 3).map((q) => `${q.name} (${km1(q.km)} km)`)) : `Street parking on ${list(streets.slice(0, 3).map((q) => q.name))}`}.`) : T(`${lots[0] ? `${lots[0].name} is about ${km1(lots[0].km)} km from the centre` : `On streets such as ${streets[0]!.name}`}. The parking section of this page lists the lots and streets nearby, from OpenStreetMap.`) });
      attributions.push('Parking: © OpenStreetMap contributors (ODbL)');
    }
  }

  // ---------------------------------------------------------------- requirements (a place page's own text already says what a
  // driver needs, so there it is a link: see the related links)
  if (!lean) {
    const paras: string[] = [];
    const bands = [...f.youngBands].sort((a, b) => a.from - b.from);
    const full = bands.length ? bands[bands.length - 1]!.to + 1 : null;
    paras.push(T(`Drivers must be ${f.minAge} or older at pickup.${bands.length ? ` A young driver fee applies by age: ${list(bands.map((b) => `${b.from} to ${b.to}${b.feeCents !== null ? `, ${money(b.feeCents)} a day` : ''}`))}${full ? `; from ${full} there is none` : ''}.` : ''}`));
    if (f.licenceClasses.length) paras.push(T(`Licence: an Ontario ${list(f.licenceClasses)} licence, valid for the whole rental.${f.otherLicenceReview ? ' A licence from another province or country, an international one with its permit included, is accepted on a request and checked by a person before we confirm.' : ''}`));
    if (f.additionalDriverBps) paras.push(T(`An additional driver costs ${pctOf(f.additionalDriverBps)} of the daily rate for each day, and meets the same rules.`));
    if (f.coverOptions.length) paras.push(T(`Third-party liability coverage is included in every rate. For damage to the car you need one of these before pickup: ${list(f.coverOptions)}.${f.deductibleCents ? ` A claim on our fleet policy costs you the ${money(f.deductibleCents)} deductible.` : ''}`));
    if (f.depositTiersCents.length) paras.push(T(`The deposit is a hold on your card, ${f.depositTiersCents.length > 1 ? `${money(Math.min(...f.depositTiersCents))} to ${money(Math.max(...f.depositTiersCents))} depending on the car` : money(f.depositTiersCents[0]!)}, never a charge.`));
    paras.push('At pickup, bring your original licence and, if you paid by card, that card.');
    if (f.noticeHours) paras.push(T(`Book at least ${f.noticeHours} ${f.noticeHours === 1 ? 'hour' : 'hours'} before pickup${p ? `, for delivery to ${where} or pickup in Toronto` : ''}.`));
    const cx = f.cancellation;
    if (cx) paras.push(T(`Cancelling: ${pctOf(cx.graceBps)} back within ${cx.graceHours} hours of booking when pickup is ${cx.earlyHours} hours or more away; ${pctOf(cx.earlyBps)} back ${cx.earlyHours} hours or more before pickup; ${pctOf(cx.midBps)} back ${cx.lateHours} to ${cx.earlyHours} hours before; nothing back later.`));
    const UNIT: Record<string, string> = { per_day: ' a day', per_hour: ' an hour', per_km: ' a km', per_item: ' each', flat: '' };
    const fees = (f.fees ?? []).filter((x) => x.amountCents > 0 && x.unit in UNIT).slice(0, 14);
    const table: DepthTable | undefined = fees.length ? { head: ['Fee', 'Amount, before HST'], rows: fees.map((x) => [x.label, `${money(x.amountCents)}${UNIT[x.unit]}${x.capCents ? `, up to ${money(x.capCents)}` : ''}`]) } : undefined;
    if (fees.length) paras.push(T(`Other standard fees, from the fee schedule: ${list(fees.map((x) => `${x.label.toLowerCase()} ${money(x.amountCents)}${UNIT[x.unit]}`))}.`));
    const stats: DepthStat[] = [{ value: String(f.minAge), unit: '+', label: 'Minimum age', icon: 'users' },
      ...(f.licenceClasses.length ? [{ value: f.licenceClasses.join(' or '), label: 'Ontario licence', icon: 'card' }] : []),
      ...(f.depositTiersCents.length ? [{ value: f.depositTiersCents.length > 1 ? `${money(Math.min(...f.depositTiersCents))} to ${money(Math.max(...f.depositTiersCents))}` : money(f.depositTiersCents[0]!), label: 'Deposit hold', icon: 'shield' }] : []),
      ...(f.noticeHours ? [{ value: String(f.noticeHours), unit: f.noticeHours === 1 ? 'hour' : 'hours', label: 'Notice to book', icon: 'clock' }] : [])];
    // the rules, the fees and the refunds are the same for every place and car: the figures here, the full text on their own pages
    sections.push({ id: 'requirements', heading: `What you need to rent${where ? ` in ${where}` : ''}`, stats, ...(x.brief
      ? { paras: x.vehicle && f.noticeHours ? [] : [T(`${f.noticeHours ? `Book at least ${f.noticeHours} ${f.noticeHours === 1 ? 'hour' : 'hours'} before pickup${p ? `, for delivery to ${where} or pickup in Toronto` : ''}.` : 'Bring your original licence, and the card if you paid by card.'}`)],
        links: [{ href: '/requirements', label: 'Requirements to rent' }, { href: '/cancellation-policy', label: 'Cancellation policy' }] }
      : { paras, table }) });
    if (!x.brief) faq.push({ question: `How old do I have to be to rent with ${f.brand}?`, answer: T(`${f.minAge} or older at pickup.${bands.length ? ` Drivers under ${full} pay a young driver fee${bands[0]!.feeCents !== null ? ` from ${money(Math.min(...bands.map((b) => b.feeCents ?? Infinity)))} a day` : ''}.` : ''}`) });
    if (f.licenceClasses.length && !x.brief) faq.push({ question: 'Which licences do you accept?', answer: T(`An Ontario ${list(f.licenceClasses)} licence.${f.otherLicenceReview ? ' Licences from other provinces and countries, with an international permit where needed, are reviewed by a person before we confirm.' : ''}`) });
  }

  // ---------------------------------------------------------------- the car's figures (car, model and type pages)
  if (x.vehicle) {
    const v = x.vehicle;
    const s = specMap(v.specs);
    const paras: string[] = [];
    const rows: string[][] = kitTable(v.specs);
    const city = s.one('fuel_city_l100'), hwy = s.one('fuel_highway_l100'), comb = s.one('fuel_combined_l100');
    if (city && hwy) paras.push(T(`The ${v.name} is rated ${city.value} L/100 km in the city and ${hwy.value} on the highway${comb ? `, ${comb.value} combined` : ''}.`));
    const l100 = comb ? Number(comb.value) : v.l100 ?? null;
    const kwh = s.one('kwh100_combined') ? Number(s.one('kwh100_combined')!.value) : v.kwh100 ?? null;
    const cost = costPer100({ l100, kwh100: kwh, premium: v.premium }, f.fuel);
    if (cost) {
      paras.push(T(`Estimated cost to drive 100 km: ${money(cost.cents, { cents: true })} (${cost.basis}, the price set on this site).`));
      faq.push({ question: `How much does it cost to drive the ${v.name} 100 km?`, answer: T(`About ${money(cost.cents, { cents: true })}: ${cost.basis}.`) });
    }
    // r50 hotfix 2 (the owner): a full tank or a full charge at the site's fuel prices, and how far it goes, only from real figures
    const tank = Number(s.one('tank_l')?.value ?? NaN), batt = Number(s.one('battery_kwh')?.value ?? NaN), range = Number(s.one('range_km')?.value ?? NaN);
    const full = fullTank({ tankL: tank, batteryKwh: batt, l100, kwh100: kwh, rangeKm: range, premium: v.premium }, f.fuel);
    if (full) {
      paras.push(T(`${full.what} of the ${v.name}: about ${money(full.cents, { cents: true })} (${full.basis})${full.rangeKm ? `, for about ${full.rangeKm.toLocaleString('en-CA')} km${full.rangeFrom}` : ''}.`));
      faq.push({ question: `How much does it cost to ${full.ev ? 'charge' : 'fill up'} the ${v.name}?`, answer: T(`About ${money(full.cents, { cents: true })} for ${full.what.toLowerCase()}: ${full.basis}.${full.rangeKm ? ` It goes about ${full.rangeKm.toLocaleString('en-CA')} km${full.rangeFrom}.` : ''}`) });
    }
    const UNIT2: Record<string, string> = { per_day: ' a day', per_item: ' each', flat: '' };
    const ao = (f.addOns ?? []).filter((a) => a.unit in UNIT2);
    if (ao.length) paras.push(T(`Add-ons you can book with the ${v.name}: ${list(ao.map((a) => `${a.label.toLowerCase()} ${money(a.amountCents)}${UNIT2[a.unit]}${a.capCents ? ` (up to ${money(a.capCents)} a rental)` : ''}`))}, before HST.`));
    if (f.payments?.length) paras.push(T(`You can pay by ${list(f.payments)}.`));
    const colours = s.many('paint_colour');
    if (colours.length) paras.push(T(`Factory paint colours: ${list(colours.map((c) => (c.code ? `${c.value} (${c.code})` : c.value)))}.`));
    const feats = s.many('features');
    const byTrim = new Map<string, string[]>();
    for (const r of feats) byTrim.set(r.trim || 'Every trim', [...(byTrim.get(r.trim || 'Every trim') ?? []), r.value]);
    for (const [t, xs] of byTrim) paras.push(T(`Key features, ${t}: ${list(xs.slice(0, 8))}.`));
    const seats = s.one('seats'), cargo = s.one('cargo_l');
    if (seats) faq.push({ question: `How many seats does the ${v.name} have?`, answer: `${seats.value}${cargo ? `, with ${cargo.value} L of cargo space` : ''}.` });
    paras.push(...kitSentences(v.name, v.specs).map(T));
    if (rows.length || paras.length) {
      sections.push({ id: 'car', heading: `${v.name}: the figures`, paras, table: rows.length ? { head: ['Figure', 'Value'], rows } : undefined });
      for (const src of [...new Set(v.specs.map((r) => r.source))]) attributions.push(`Specs: ${SOURCE_LABEL[src] ?? src}`);
      for (const src of new Set(v.specs.map((r) => r.source_url))) attributions.push(`Specs: ${src}`);
    }
    const ratings = kitRatings(v.specs);
    if (ratings.length) {
      sections.push({ id: 'ratings', heading: `${v.name}: ratings out of 10`, paras: [RATING_METHOD], chart: { caption: `${v.name}: ratings out of 10`, max: 10, bars: ratings.map((r) => ({ label: r.label, value: r.score, text: `${r.score} of 10` })) }, table: { head: ['Feature', 'Out of 10', 'From'], rows: ratings.map((r) => [r.label, String(r.score), r.basis]) } });
      const ds = drivingScore(v.specs);
      if (ds) { sections.push({ id: 'driving-score', heading: `${v.name}: driving score`, paras: [T(`The ${v.name} scores ${ds.score} out of 10 as a rental to drive, ${ds.basis}.`)] }); faq.push({ question: `What is the driving score of the ${v.name}?`, answer: `${ds.score} out of 10, ${ds.basis}.` }); }
      const pk = ratings.find((r) => r.label === 'Parkability');
      if (pk) faq.push({ question: `Is the ${v.name} easy to park?`, answer: `It scores ${pk.score} out of 10 for parkability (${pk.basis}).` });
    }
    const cf = x.costFacts;
    if (cf?.costs.length) {
      const KIND = { oil: 'Oil change', tires: 'Tires', rims: 'Rims' } as const;
      const rows = cf.costs.map((c) => [c.label ?? KIND[c.kind], c.basis === 'entered' ? money(c.amount_cents) : `${money(c.amount_cents)}${c.n > 1 && c.low_cents !== null && c.high_cents !== null ? ` (${money(c.low_cents)} to ${money(c.high_cents)})` : ''}`,
        c.basis === 'entered' ? `${c.source_name}, ${c.dated_on}` : `What it cost CarmaCars, ${c.n} ${c.n === 1 ? 'job' : 'jobs'}, latest ${c.dated_on}`]);
      sections.push({ id: 'costs', heading: `${v.name}: oil, tire and rim costs`, paras: [T('Prices before HST. "What it cost CarmaCars" is the middle price of our own recorded jobs on this make and model; the others are a shop\'s price with its source and date. A price today can differ.')], table: { head: ['Item', 'Cost', 'From'], rows } });
      for (const c of cf.costs) if (c.source_url) attributions.push(`Price: ${c.source_url}`);
    }
    // estimates for what no source gave (owner Dec 5): shown as estimates, with the rule, only where the real figure is missing
    const have = new Set((cf?.costs ?? []).map((c) => c.kind));
    const est = estimateFigures(v.specs, v.year ?? null, v.segment ?? null).filter((e) => !(e.item === 'Oil change' && have.has('oil')) && !(e.item.startsWith('Tires') && have.has('tires')) && !(e.item.startsWith('Rims') && have.has('rims')));
    if (est.length) sections.push(x.brief ? { id: 'estimates', heading: `${v.name}: estimated figures`, paras: [T(`Our estimates for ${ESTIMATE_DATE}, before HST. Not quotes.`)], table: { head: ['Item', 'Estimate', 'Worked out from'], rows: est.map((e) => [e.item, e.value, e.short]) } }
      : { id: 'estimates', heading: `${v.name}: estimated figures`, paras: [T(`CarmaCars' estimates for ${ESTIMATE_DATE}, worked out from the figures above with the rule shown. Prices are Ontario retail before HST. They are not quotes or measurements.`)], table: { head: ['Item', 'Estimate', 'How we worked it out'], rows: est.map((e) => [e.item, e.value, e.basis]) } });
    const cv = cf?.value;
    const vp = valueParas(v.name, cv ?? null);
    if (vp.length) sections.push({ id: 'value', heading: `${v.name}: value`, paras: vp });
    const rv = x.rivals ?? [];
    if (rv.length) {
      const cls = rv[0]!.vclass;
      sections.push({ id: 'rivals', heading: `Cars that compete with the ${v.name}`, paras: [T(`Other makes' models of the same model year in the same EPA class${cls ? ` (${cls.toLowerCase()})` : ''}, from the vehicle catalogue: ${list(rv.map((r) => `${r.name}${r.l100 ? ` (${r.l100} L/100 km combined)` : ''}`))}.`)], links: rv.map((r) => ({ href: r.path, label: r.name })) });
      faq.push({ question: `What cars compete with the ${v.name}?`, answer: T(`${list(rv.map((r) => r.name))}, the other makes of its class and model year.`) });
    }
    const ev = x.events ?? [];
    if (ev.length) {
      // the same events fit every car: two here, the rest on their own page
      sections.push({ id: 'events', heading: `Events to drive to in ${withArticle(v.name)}`, links: x.brief ? [{ href: '/events', label: 'Every event' }] : undefined, paras: x.brief ? [] : [T(`Events on our events page: ${list(ev.map((e) => `${e.name}, ${e.city} (${e.when})`))}.`), `Sources: ${list([...new Set(ev.map((e) => e.sourceName))])}.`],
        timeline: ev.slice(0, x.brief ? 2 : ev.length).map((e) => ({ when: e.when.replace(/^usually /, ''), title: e.name, sub: e.city, href: e.path })) });
      for (const e of ev.slice(0, x.brief ? 2 : ev.length)) attributions.push(`Events: ${e.sourceUrl}`);
    }
    const lf = luggageFit(v.specs);
    if (lf) sections.push({ id: 'luggage-fit', heading: `${v.name}: how much luggage fits`, paras: [T(lf.basis)], table: { head: ['Bag', 'Fits'], rows: lf.rows } });
    const rt = renterTypes(v.specs);
    if (rt.length) { sections.push({ id: 'who-for', heading: `Who the ${v.name} suits`, paras: [T(`From its own figures: ${list(rt.map((r) => `${r.type.toLowerCase()} (${r.why})`))}.`)] }); faq.push({ question: `Who is the ${v.name} best for?`, answer: T(`${list(rt.map((r) => r.type.toLowerCase()))}, going by its figures.`) }); }
    if (v.maintenance) {
      const m = v.maintenance;
      // a page of its own car and year: the figures are the tiles, the average they come from is one line
      const from = m.assumptions.split(':')[0]!.trim();
      sections.push({ id: 'maintenance', heading: `Estimated maintenance cost`, stats: [{ value: money(Math.round(m.per_year_cents / 100) * 100), unit: 'a year', label: 'Maintenance, estimated', icon: 'wrench', key: true }, { value: money(m.per_10k_km_cents), unit: 'per 10,000 km', label: 'Maintenance by distance', icon: 'route' }], paras: x.brief ? [T(`${from}. A guide, not this car's bill.`)] : [T(`About ${money(m.per_year_cents)} a year, or ${money(m.per_10k_km_cents)} per 10,000 km, for this make and segment. ${m.assumptions}`), `Source: ${m.source}.`] });
      attributions.push(`Maintenance costs: ${m.source_url}`);
    }
  }

  if (x.vehicle) {
    const v = x.vehicle;
    const sf = v.safety;
    if (sf && (sf.recalls || sf.complaints)) {
      const rc = sf.recalls ?? [];
      const cm = sf.complaints;
      const yr = sf.year && !v.name.startsWith(String(sf.year)) ? `${sf.year} ` : '';
      const paras: string[] = [];
      let table: DepthTable | undefined;
      if (sf.recalls) paras.push(rc.length ? T(`NHTSA lists ${rc.length} recall ${rc.length === 1 ? 'campaign' : 'campaigns'} for the ${yr}${v.name}${sf.year ? ' model year' : ''}.`) : T(`NHTSA lists no recall campaign for the ${yr}${v.name}${sf.year ? ' model year' : ''}.`));
      if (cm && cm.total > 0) paras.push(T(`Owners filed ${cm.total.toLocaleString('en-CA')} ${cm.total === 1 ? 'complaint' : 'complaints'} with NHTSA${cm.components.length ? `, most often about ${list(cm.components.slice(0, 3).map((k) => `${k.component.toLowerCase()} (${k.n})`))}` : ''}.`));
      else if (cm) paras.push('No owner complaints are on file with NHTSA for this model year.');
      if (rc.length) {
        for (const k of rc.slice(0, 5)) if (k.summary) paras.push(T(`Campaign ${k.campaign}${k.component ? `, ${k.component.toLowerCase()}` : ''}: ${x.brief ? k.summary.replace(/^[^.]{3,120}? is recalling certain /, '') : k.summary}`));
        table = { head: ['Campaign', 'Date', 'Component'], rows: rc.slice(0, 20).map((k) => [k.campaign, k.date ?? '', k.component?.toLowerCase() ?? '']) };
      }
      paras.push(x.brief ? 'US NHTSA records as filed, not a rating.' : 'These are US NHTSA records, counts and summaries as filed; they are not a rating. A US recall often has a Canadian twin from Transport Canada.');
      const stats: DepthStat[] = [...(sf.recalls ? [{ value: String(rc.length), label: rc.length === 1 ? 'NHTSA recall campaign' : 'NHTSA recall campaigns', icon: 'shield', key: true }] : []),
        ...(cm ? [{ value: cm.total.toLocaleString('en-CA'), label: cm.total === 1 ? 'Owner complaint' : 'Owner complaints', icon: 'users' }] : []),
        ...(cm?.components[0] ? [{ value: cm.components[0].component.toLowerCase(), label: `Most reported (${cm.components[0].n})`, icon: 'wrench' }] : [])];
      const timeline = rc.slice(0, 20).map((k) => ({ when: k.date ?? '', title: `Campaign ${k.campaign}`, sub: k.component?.toLowerCase() ?? undefined }));
      sections.push({ id: 'issues', heading: `${yr}${v.name}: common issues and recalls`, paras, table, stats, timeline: timeline.length ? timeline : undefined });
      attributions.push('Recalls and complaints: NHTSA (US National Highway Traffic Safety Administration)');
    }
  }

  // ---------------------------------------------------------------- comparison checklist (alternative and versus pages)
  if (x.compare) {
    const c = x.compare;
    const all = real.length ? real : (x.fallbackCars ?? []).filter((q) => !q.isSample);
    const rows: string[][] = [];
    if (all.length) rows.push(['Daily rate', `from ${money(Math.min(...all.map((q) => q.dailyCents)))}`], ['Weekly rate', `from ${money(Math.min(...all.map((q) => q.weeklyCents)))}`], ['30-day rate', `from ${money(Math.min(...all.map((q) => q.monthlyCents)))}`]);
    const km = all.map((q) => q.kmPerDay ?? 0).filter((n) => n > 0);
    if (km.length) rows.push(['Kilometres included', `${Math.min(...km)} to ${Math.max(...km)} km a day, by car`]);
    if (f.depositTiersCents.length) rows.push(['Deposit', f.depositTiersCents.length > 1 ? `${money(Math.min(...f.depositTiersCents))} to ${money(Math.max(...f.depositTiersCents))}, a hold` : money(f.depositTiersCents[0]!)]);
    rows.push(['Youngest driver', `${f.minAge}`]);
    if (p?.inReach && p.deliveryFromCents) rows.push([`Delivery to ${where}`, `from ${money(p.deliveryFromCents)} each way`]);
    rows.push(['Longest booking', `${f.maxDays} days`]);
    if (f.coverOptions.length) rows.push(['Coverage for damage', list(f.coverOptions)]);
    sections.push({ id: 'compare', heading: c.versus ? `${f.brand}: the figures to compare` : `Renting from ${f.brand}${where ? ` in ${where}` : ''}`, paras: [
      T(`These are ${f.brand}'s own figures, from this site today. ${c.company} is named only because it is what you compared; check its current prices and terms with ${c.company} before you choose.`)
    ], table: { head: [f.brand, 'Today'], rows } });
    faq.push({ question: `Is this page from ${c.company}?`, answer: `No. It is written by ${f.brand} and gives ${f.brand}'s own figures only.` });
  }

  // ---------------------------------------------------------------- related links
  {
    // a place page lists its cars as cards and its places under "More for": only the guides and the rules are left to link
    const links = [...(lean ? [{ href: '/requirements', label: 'Requirements to rent' }, { href: '/cancellation-policy', label: 'Cancellation policy' }] : [...(x.related?.places ?? []), ...(x.related?.cars ?? [])]), ...(x.related?.guides ?? [])].filter((l, i, a) => a.findIndex((y) => y.href === l.href) === i).slice(0, 24);
    if (links.length) {
      const paras: string[] = [];
      const near = (p?.nearby ?? []).filter((n) => n.km !== null && n.km !== undefined).slice(0, 8);
      if (near.length) paras.push(T(lean ? `Close to ${where}: ${list(near.map((n) => `${n.name} (${n.km} km)`))}.` : `Close to ${where}, in a straight line: ${list(near.map((n) => `${n.name}, ${n.km} km${n.km ? ` (about ${driveMinutes(n.km)} minutes)` : ''}`))}.`));
      sections.push({ id: 'related', heading: 'Related pages', paras, links });
    }
  }

  if (x.omit?.length) for (let i = sections.length - 1; i >= 0; i--) if (x.omit.includes(sections[i]!.id)) sections.splice(i, 1);
  const total = sections.reduce((n, s) => n + words(s.heading) + s.paras.reduce((m, q) => m + words(q), 0) + (s.table ? s.table.rows.flat().reduce((m, q) => m + words(q), 0) : 0)
    + (s.links ?? []).reduce((m, l) => m + words(l.label), 0), 0) + faq.reduce((n, q) => n + words(q.question) + words(q.answer), 0);
  return { sections, faq: faq.slice(0, 10), attributions: [...new Set(attributions)], words: total };
}

export { words as depthWordCount };
