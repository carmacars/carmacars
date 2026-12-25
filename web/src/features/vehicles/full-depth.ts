import 'server-only';
import { buildDepth, type DepthPlace, type DepthText, type DepthVehicle } from '@/features/seo/depth';
import { depthCar, getCostFacts, getDepthFacts, getExtras, getMaintenance, getPois, getSpecs, upcomingEvents } from '@/features/seo/depth-data';
import { getEvents } from '@/features/events/data';
import { buildVehicleSections, mergeVehicleDepth, VEHICLE_DEPTH_OMIT, type VsPhoto } from '@/features/seo/vehicle-sections';
import { specs } from './content';
import type { YearPage, YearPlaceCity } from './data';
import type { Tiers } from './deep';
import type { StockPhoto } from './stock-photos';

// REQ-678: every section of a model year's page, in the owner's order (src/features/seo/vehicle-sections.ts), with the place's
// sections when the page is the year in a place. One read each: the site's facts, the sourced specs, the maintenance model,
// our own data (public.vehicle_page_extras), the costs and value (public.vehicle_cost_facts) and, in a place, the stops, hotels
// and parking near it. A section both builders make is built once: the costs, value, driving score, luggage fit, renter types and
// competitors by vehicle-sections.ts (fed by the cost facts and the catalogue), the events near the place there too; a year page
// with no place lists the events of /events (depth.ts). The estimates (depth.ts) skip any item the cost facts price.

/** The tree a page is in: /cars (renting), /buy (for sale) or /t/<term>. */
export type PageTree = { base: string; term: { slug: string; name: string; kind: string; also?: string[] } | null };
export const CARS_TREE: PageTree = { base: '/cars', term: null };

/** The page's place as the depth sections read it; the nearby places link to the same car there. */
export function depthPlace(c: YearPlaceCity, yearBase: string): DepthPlace & { slug: string } {
  return { slug: c.slug, name: c.name, label: c.name, kind: c.kind, region: c.region, parentCity: c.kind === 'neighbourhood' ? c.parent : null, km: c.km,
    originLabel: 'our location', inReach: !!c.in_reach && c.delivery?.fee_cents !== null && c.delivery?.fee_cents !== undefined, reachKm: c.reach_km,
    deliveryFromCents: c.delivery?.fee_cents ?? null,
    airport: c.delivery?.airport_name && c.delivery.km !== null ? { name: c.delivery.airport_name, iata: c.delivery.airport_code ?? null, km: c.delivery.km } : null,
    nearby: c.nearby.map((n) => ({ name: n.name, path: `${yearBase}/${n.slug}`, km: n.km })) };
}

export async function fullDepth(o: { p: Omit<YearPage, 'level'>; tree: PageTree; city?: YearPlaceCity | null; tiers: Tiers; photo: StockPhoto | null;
  safety: DepthVehicle['safety'] }): Promise<DepthText> {
  const { p, tree } = o;
  const name = `${p.year} ${p.make.name} ${p.model.name}`;
  const rel = `/${p.make.slug}/${p.model.slug}/${p.year}`;
  const yearBase = `${tree.base}${rel}`;
  const c = o.city ?? null;
  const [facts, rows, maint, extras, pois, costFacts, events] = await Promise.all([getDepthFacts(), getSpecs(p.make.name, p.model.name, p.year), getMaintenance(p.make.name, p.vclass),
    getExtras(p.make.slug, p.model.slug, p.year, c?.slug ?? null), c ? getPois(c.lat, c.lng) : Promise.resolve([]), getCostFacts(p.make.name, p.model.name, p.year),
    c ? Promise.resolve([]) : getEvents()]);
  const place = c ? depthPlace(c, yearBase) : null;
  const sp = specs(p.variants, p.settings);
  const inv = p.inventory;
  const depth = buildDepth({ path: c ? `${yearBase}/${c.slug}` : yearBase, facts, cars: inv.exact.map(depthCar), fallbackCars: [...inv.same_model, ...inv.similar].map(depthCar), place, pois,
    vehicle: { name, specs: rows, year: p.year, segment: p.vclass, maintenance: maint, safety: o.safety ?? null }, costFacts, events: c ? [] : upcomingEvents(events),
    related: { cars: [...inv.exact, ...inv.same_model, ...inv.similar].slice(0, 8).map((x) => ({ href: x.path, label: `${depthCar(x).name} for rent` })) },
    brief: true, omit: VEHICLE_DEPTH_OMIT });
  const own = [...inv.exact, ...inv.same_model].filter((x) => !x.is_sample && x.daily_rate_cents > 0);
  const lo = own.length ? own.reduce((a, b) => (b.daily_rate_cents < a.daily_rate_cents ? b : a)) : null;
  const where = c ? `/${c.slug}` : '';
  const services = [
    ...(tree.base !== '/cars' ? [{ name: 'Car rental', href: `/cars${rel}${where}`, kind: 'rental' }] : []),
    ...(tree.base !== '/buy' ? [{ name: 'For sale', href: `/buy${rel}${where}`, kind: 'sale' }] : []),
    ...o.tiers.terms.filter((t) => t.slug !== tree.term?.slug).map((t) => ({ name: t.name, href: `/t/${t.slug}${rel}${where}`, kind: t.kind }))];
  const photo: VsPhoto | null = o.photo ? { author: o.photo.author, licence: o.photo.licence, source_url: o.photo.source_url, source_name: o.photo.source_name ?? null, width: o.photo.width,
    height: o.photo.height, generation: o.photo.generation, year_from: o.photo.year_from, year_to: o.photo.year_to, make_name: o.photo.make_name, model_name: o.photo.model_name, match: o.photo.match ?? null } : null;
  const vs = buildVehicleSections({ name, make: p.make.name, model: p.model.name, year: p.year, bodyGroup: p.body_group, vclass: p.vclass, basePath: yearBase, facts, specs: rows,
    pt: sp, place, pois, photo, extras, costFacts,
    trims: p.trims.map((t) => ({ name: t.name, engines: [...new Set(specs(p.variants, p.settings, t.variant_ids).map((x) => x.engine))] })),
    years: p.other_years.map((y) => ({ year: y.year, l100: y.l100_min === null ? null : Number(y.l100_min), kwh100: y.kwh100_min === null ? null : Number(y.kwh100_min) })),
    similar: p.similar_models.map((m) => ({ name: `${m.year} ${m.make} ${m.model}`, path: m.path, l100: m.l100_min === null ? null : Number(m.l100_min), kwh100: m.kwh100_min === null ? null : Number(m.kwh100_min) })),
    services, synonyms: [...(tree.term?.also ?? (tree.base === '/cars' ? p.also ?? [] : []))],
    recalls: o.safety?.recalls ? o.safety.recalls.length : null,
    rental: lo ? { dailyCents: lo.daily_rate_cents, weeklyCents: lo.weekly_rate_cents } : null });
  return mergeVehicleDepth(depth, vs, extras?.payments ?? null);
}
