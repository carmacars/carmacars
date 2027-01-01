import 'server-only';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import { seoMeta } from '@/features/seo/meta';
import { inSearch } from '@/features/seo/scope';
import { rpc } from '@/lib/db/repo';
import { getFleet, siteUrl } from '@/lib/site';
import { pinnedFirst } from '@/features/fleet/pinned';
import { steer } from '@/features/seo/steer';
import type { Dim, Settings, TrimRef, Variant, YearRow } from './content';
import type { Inventory, SimilarModel } from './parts';
import type { City, TierPage, Tiers } from './deep';
import { photoShare, stockAlt } from './photo';
import type { StockPhoto } from './stock-photos';

// The vehicle pages' reads (migration 0097): one database call per page (public.vehicle_*_page), shared by the
// metadata and the page through React's cache. Unknown slugs are a 404; another spelling of a model answers 301.
type Named = { slug: string; name: string };
// written: text written for this page (seo-import, the daily batch), shown instead of the writing kit's when present
type Base = { path: string; inventory: Inventory; settings: Settings; indexable: boolean; canonical: string; lastmod: string | null; make: Named;
  /** 2402: the synonyms of the car rental group (car hire, vehicle rental ...), listed on the /cars pages */
  also?: string[];
  written?: { intro?: string | null; sections?: Array<{ heading: string; body: string }> | null; faq?: Array<{ question: string; answer: string }> | null } | null };
export type MakePage = Base & { level: 'make'; models: Array<{ slug: string; name: string; vclass: string | null; path: string; first_year: number; last_year: number; years: number;
  l100_min: number | null; kwh100_min: number | null; ev_range_max: number | null; fuels: string[]; trims: number }> };
export type ModelPage = Base & { level: 'model'; model: Named & { vclass: string | null }; in_catalog: boolean; years: YearRow[]; years_with_data: number; popular: boolean; body_group: string; similar_models: SimilarModel[] };
export type YearPage = Base & { level: 'year'; model: Named & { vclass: string | null }; year: number; vclass: string | null; variants: Variant[]; sources: string[]; body_group: string;
  trims: TrimRef[]; prev: { year: number; variants: Variant[]; trims: string[] } | null; next: { year: number } | null; other_years: YearRow[]; similar_models: SimilarModel[] };
export type TrimPage = Base & { level: 'trim'; model: Named & { vclass: string | null }; year: number; vclass: string | null; variants: Variant[]; sources: string[]; body_group: string; dims?: Dim[];
  trim: TrimRef & { source: string }; siblings: TrimRef[]; trim_years: Array<{ year: number; path: string }>;
  prev: { year: number; variants: Variant[]; trim_variant_ids: number[] | null } | null; other_years: YearRow[]; similar_models: SimilarModel[] };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** REQ-848 (migration 6300): a run of consecutive model years with the same powertrains and trims. Its newest year is its page. */
export type Generation = { first: number; last: number; years: number[] };
/** A model's runs (one cheap read per request); a failed read means no grouping. */
export const generations = cache(async (make: string, model: string): Promise<Generation[]> => {
  if (!ok(make, model)) return [];
  try { return (((await rpc('vehicle_generations', { p_make: make, p_model: model })) ?? []) as unknown as Generation[]); } catch { return []; }
});
/** The run a model year belongs to, or null (no data, or a year of its own). */
export async function generationOf(make: string, model: string, year: number): Promise<Generation | null> {
  return (await generations(make, model)).find((g) => g.years.includes(year)) ?? null;
}
/** An older year of a run, or its trim, place or colour page, answers 301 with the same page of the run's newest year.
 *  base: the tree ('/cars', '/buy', '/t/<term>'); tail: the segments after the year. */
export async function toGeneration(base: string, make: string, model: string, year: string, tail: string[]): Promise<void> {
  if (!ok(make, model) || !/^(19|20)\d\d$/.test(year)) return;
  const g = await generationOf(make, model, Number(year));
  // incident 696: another spelling of a catalog model ("f-150" for the catalog's "f150") has no years of its own: the same page under the catalog's slug
  if (!g && !(await generations(make, model)).length) {
    const m = (await rpc('vehicle_model_page', { p_make: make, p_model: model })) as unknown as { redirect?: string } | null;
    const slug = m?.redirect?.split('/').pop();
    if (slug && slug !== model && ok(slug)) permanentRedirect(await movedTo(base, make, slug, String((await generationOf(make, slug, Number(year)))?.last ?? year), tail));
  }
  if (g && g.last !== Number(year)) permanentRedirect(await movedTo(base, make, model, String(g.last), tail));
}
/** Where an address of another spelling or an older year ends, in one redirect: an old trim, place or colour tail (two or more
 *  segments) goes straight to its final page, never to an address that redirects again. */
async function movedTo(base: string, make: string, model: string, year: string, tail: string[]): Promise<string> {
  const to = tail.length > 1 ? await oldTrimPath(make, model, year, tail) : null;
  return to ? `${base}${to.slice('/cars'.length)}` : [base, make, model, year, ...tail].join('/');
}
/** The live page of an old address below a year (<trim>/<place>[/<colour>], <trim>/colour/<colour>): the year in that place, else closestPath. */
export async function oldTrimPath(make: string, model: string, year: string, tail: string[]): Promise<string | null> {
  const place = tail[1];
  const p = place && place !== 'colour' ? await yearPlacePage(make, model, year, place) : null;
  return p && !('redirect' in p) ? p.path : closestPath(make, model, year);
}

/** 2000 (demand steering): the popular cars' ids, once a request; a failed read steers nothing. */
export const popularIds = cache(async (): Promise<string[]> => {
  try { return (((await rpc('fleet_popular_ids', {})) ?? []) as unknown as string[]); } catch { return []; }
});
/** A vehicle page's inventory with a pinned car first, and the popular cars after the others in the same-model and similar lists. */
async function steered<T extends { inventory: Inventory }>(p: T): Promise<T> {
  if (!p.inventory) return p;
  const [ids, fleet] = await Promise.all([popularIds(), getFleet().catch(() => [])]);
  const { exact, same_model, similar } = p.inventory;
  return { ...p, inventory: { ...p.inventory, exact: pinnedFirst(exact, fleet), same_model: steer(same_model, ids), similar: steer(similar, ids) } };
}
const ok = (...s: string[]) => s.every((x) => SLUG.test(x) && x.length <= 60);

/** REQ-1540: the bigger towns we deliver to, each with its page, distance and fee (public.delivery_towns); a failed read shows none. */
export type DeliveryTown = { name: string; path: string; km: string | number; fee_cents: number | null };
export const deliveryTowns = cache(async (): Promise<DeliveryTown[]> => {
  try { return ((await rpc('delivery_towns', {}, { role: 'service_role' })) ?? []) as unknown as DeliveryTown[]; } catch { return []; }
});
export const makePage = cache(async (make: string): Promise<MakePage | null> => {
  if (!ok(make)) return null;
  const p = (await rpc('vehicle_make_page', { p_make: make })) as unknown as MakePage | null;
  return p?.inventory ? { ...p, inventory: { ...p.inventory, exact: pinnedFirst(p.inventory.exact, await getFleet().catch(() => [])) } } : p;
});
export const modelPage = cache(async (make: string, model: string): Promise<ModelPage> => {
  if (!ok(make, model)) notFound();
  const p = (await rpc('vehicle_model_page', { p_make: make, p_model: model })) as unknown as (ModelPage & { redirect?: string }) | null;
  // REQ-864 (BR-465): a model we no longer have a page for (an old link, /cars/chevrolet/express) goes to its make in one 301
  if (!p) { if (await makePage(make)) permanentRedirect(`/cars/${make}`); notFound(); }
  if (p.redirect) permanentRedirect(p.redirect);
  return steered(p);
});
export const yearPage = cache(async (make: string, model: string, year: string): Promise<YearPage> => {
  if (!ok(make, model) || !/^(19|20)\d\d$/.test(year)) notFound();
  const p = (await rpc('vehicle_year_page', { p_make: make, p_model: model, p_year: Number(year) })) as unknown as YearPage | null;
  if (!p) notFound();
  return steered(p);
});
/** REQ-858 and incident 696: the closest live page of an old address below a year (a trim, place or colour of a car): its year page,
 *  else its model page (or where that redirects to), else its make page; null when none exists (a real 404). */
export async function closestPath(make: string, model: string, year: string): Promise<string | null> {
  if (!ok(make, model) || !/^(19|20)\d\d$/.test(year)) return null;
  const y = (await rpc('vehicle_year_page', { p_make: make, p_model: model, p_year: Number(year) })) as unknown as { path: string } | null;
  if (y) return y.path;
  const m = (await rpc('vehicle_model_page', { p_make: make, p_model: model })) as unknown as (ModelPage & { redirect?: string }) | null;
  if (m) return m.redirect ?? m.path;
  return (await makePage(make)) ? `/cars/${make}` : null;
}
export const trimPage = cache(async (make: string, model: string, year: string, trim: string): Promise<TrimPage> => {
  if (!ok(make, model, trim) || !/^(19|20)\d\d$/.test(year)) notFound();
  const p = (await rpc('vehicle_trim_page', { p_make: make, p_model: model, p_year: Number(year), p_trim: trim })) as unknown as TrimPage | null;
  if (!p) notFound();
  return steered(p);
});

/** A city, city and colour, or colour page (0097): its trim's read with the city and colour. */
export const tierPage = cache(async (make: string, model: string, year: string, trim: string, city: string | null, colour: string | null): Promise<TierPage> => {
  if (!ok(make, model, trim) || !/^(19|20)\d\d$/.test(year) || (city !== null && !ok(city)) || (colour !== null && !/^[a-z]{3,12}$/.test(colour)) || city === 'colour') notFound();
  const p = (await rpc('vehicle_tier_page', { p_make: make, p_model: model, p_year: Number(year), p_trim: trim, p_place: city as string, p_colour: colour as string })) as unknown as TierPage | null;
  if (!p) notFound();
  return steered(p);
});
/** REQ-678: the year page in an Ontario place (/cars/<make>/<model>/<year>/<place>, migration 5992), or the 301 of a deleted
 *  trim page (its year page); null when the place is not one. */
export type YearPlaceCity = City & { lat: number | null; lng: number | null; region: string | null; reach_km: number; in_reach: boolean };
export type YearPlacePage = Omit<YearPage, 'level'> & { level: 'year_place'; year_path: string; city: YearPlaceCity; tiers: Tiers; dims?: Dim[] };
export const yearPlacePage = cache(async (make: string, model: string, year: string, place: string): Promise<YearPlacePage | { redirect: string } | null> => {
  if (!ok(make, model, place) || !/^20\d\d$/.test(year)) return null;
  const p = (await rpc('vehicle_year_place_page', { p_make: make, p_model: model, p_year: Number(year), p_place: place })) as unknown as (YearPlacePage | { redirect: string } | null);
  if (!p || 'redirect' in p) return p;
  return steered(p);
});

/** The cities and colours a trim page links to. */
export const tiers = cache(async (): Promise<Tiers> => ((await rpc('vehicle_tiers', {})) as unknown as Tiers | null) ?? { settings: {}, places: [], colours: [], terms: [] });

/** Metadata: the page's own canonical when it is indexed; noindex,follow with the canonical at the parent when not. */
export async function vehicleMeta(x: { title: string; description: string; path: string; indexable: boolean; canonical: string; image: string; imageAlt: string; photo?: StockPhoto | null }): Promise<Metadata> {
  // REQ-1522: a page people found in Google stays in search while only the strong pages are
  const o = !x.indexable && (await inSearch(x.path, () => false)) ? { ...x, indexable: true, canonical: x.path } : x;
  // 0149: the page's licensed stock photo is its sharing image when it has one
  const share = o.photo ? photoShare(o.photo) : null;
  const m = await seoMeta({ title: o.title, description: o.description, path: o.path, image: share ? share.url : siteUrl() + o.image, imageSize: share ? share.size : [1800, 1200],
    imageAlt: o.photo ? stockAlt(o.photo) : o.imageAlt, noindex: !o.indexable });
  if (!o.indexable) m.alternates = { canonical: siteUrl() + o.canonical };
  return m;
}

/** REQ-848: the language version of an older year's page (slug: /cars/<make>/<model>/<year>/... or /t/<term>/<make>/...) names the run's newest year; null when it already does. */
export async function generationPath(slug: string): Promise<string | null> {
  const seg = slug.split('/').filter(Boolean);
  const at = seg[0] === 't' ? 2 : 1;
  const [make, model, year] = seg.slice(at);
  if (!make || !model || !year || !ok(make, model) || !/^(19|20)\d\d$/.test(year)) return null;
  const g = await generationOf(make, model, Number(year));
  if (!g || g.last === Number(year)) return null;
  seg[at + 2] = String(g.last);
  return '/' + seg.join('/');
}
