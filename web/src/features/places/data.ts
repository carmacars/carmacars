import { cache } from 'react';
import { rpc } from '@/lib/db/repo';
import type { CarRow } from '@/lib/types';
import { getStudioCovers } from '@/lib/site';
import { todaysPage } from '@/lib/pay-words';
import { withStudio } from '@/lib/studio-covers';
import { getSeoLinks, type Counts } from '@/features/seo/data';

// The public reads of migration 0095: one hub (a place and a term), the entry points, the service pages, the sitemaps.
export type Vertical = 'rental' | 'sale' | 'detailing' | 'bodyshop';
export interface PlaceBrief { slug: string; kind: 'country' | 'province' | 'region' | 'area' | 'city' | 'neighbourhood' | 'airport' | 'landmark'; name: string; country: 'CA' | 'US' | 'MX'; region: string | null; region_name: string | null;
  /** REQ-1512: the written landing page of this place (/car-rental/<landing_slug>), when it has one */
  landing_slug?: string | null }
export interface HubTerm { slug: string; vertical: Vertical; phrase: string; title: string; served: 'yes' | 'request'; landing_slug: string | null; lead_kind: string | null;
  service_code: string | null; intent_note: string; faq: Array<{ question: string; answer: string }>; canonical_path: string | null; landing_path: string | null;
  /** 2402: the phrases of the group's synonyms (their pages answer 301 with this one) */
  synonyms?: string[] }
export interface Hub {
  term: HubTerm; path: string;
  /** 2402: a synonym's page: the group's page it answers 301 with (the read has nothing else) */
  redirect?: string;
  /** 2402: on a country page, its provinces that are on (where we operate: Ontario) */
  operating?: PlaceBrief[] | null;
  place: PlaceBrief & { lat: number | null; lng: number | null; gta: boolean; iata: string | null; sources: { geonames?: true; osm?: true; census?: true; fixture?: true } };
  ancestors: PlaceBrief[]; children: PlaceBrief[]; gta_members: PlaceBrief[] | null; nearby: Array<PlaceBrief & { km: number }>; landmarks: Array<{ name: string; km: number }>;
  airport: { name: string; iata: string | null; slug: string; km: number } | null; origin: { lat: number; lng: number; label: string };
  delivery: { in_reach: boolean; km: number | null; reach_km: number; fee_from_cents?: number | null; per_km_cents?: number };
  cars: CarRow[]; counts: Counts; real_cars: number | null; disclaimer: string | null;
  service: { code: string; name: string; description: string; from_price_cents: number | null } | null;
  related_terms: Array<{ slug: string; title: string; path: string }>; rental_terms: Array<{ slug: string; title: string; path: string }> | null;
  indexable: boolean; lastmod: string;
  /** Text written for this page (seo-import, the daily batch): when it has sections, it is shown instead of the writing
   *  kit's (docs/changes/2026-10-24-writing-kit.md). Absent until the read returns it. */
  written?: { intro?: string | null; sections?: Array<{ heading: string; body: string }> | null; faq?: Array<{ question: string; answer: string }> | null } | null;
}
export interface ShopServices { services: Array<{ code: string; name: string; description: string; from_price_cents: number | null; terms: Array<{ slug: string; title: string }> }>; reach_km: number; origin: { label: string } }
export interface PlaceRoots { tops: PlaceBrief[]; cities: PlaceBrief[]; attribution: { geonames: boolean; osm: boolean } }

export const getHub = cache(async (vertical: Vertical, term: string, place: string) => {
  const [raw, covers] = await Promise.all([rpc('place_hub', { p_vertical: vertical, p_term: term, p_place: place }) as unknown as Promise<Hub | null>, getStudioCovers()]);
  const h = raw && { ...raw, term: todaysPage(raw.term), written: todaysPage(raw.written) };
  // r48 (3040): a card with a sample photo shows real studio covers of the cars on the page in turn
  return h && Array.isArray(h.cars) ? { ...h, cars: withStudio(h.cars, covers) } : h;
});
/** REQ-858 (Dec 22: the footer linked to /buy/cars-for-sale/toronto, a 404): a city named without its province ("toronto") or with it
 *  ("toronto-on") has one page, under one of the two slugs. The live page of the other one, null when there is none. */
export async function fullPlacePath(vertical: Vertical, term: string, place: string): Promise<string | null> {
  if (!/^[a-z0-9-]{2,76}$/.test(place)) return null;
  const h = await getHub(vertical, term, place.endsWith('-on') ? place.slice(0, -3) : `${place}-on`);
  return h ? h.redirect ?? h.path : null;
}
export const getPlaceRoots = cache(async () => ((await rpc('place_roots', {})) ?? { tops: [], cities: [], attribution: { geonames: false, osm: false } }) as unknown as PlaceRoots);
export const getShopServices = cache(async (vertical: 'detailing' | 'bodyshop') => (await rpc('shop_services_public', { p_vertical: vertical })) as unknown as ShopServices);

export const VERTICAL_ROOT: Record<Vertical, string> = { rental: '/car-rental', sale: '/buy', detailing: '/detailing', bodyshop: '/body-shop' };
/** The address of a hub (the same rule as app.place_hub_link in the database). REQ-1512: one search has one page, so a place with a
 *  written landing page, and a way of renting in Toronto with one, link to that page and never to a second one. */
export function hubPath(vertical: Vertical, term: string | Pick<TermRow, 'slug' | 'landing_path'>, place: Pick<PlaceBrief, 'slug' | 'landing_slug'>): string {
  const t = typeof term === 'string' ? { slug: term, landing_path: null } : term;
  if (vertical === 'rental' && t.slug === 'car-rental') return `/car-rental/${place.landing_slug ?? place.slug}`;
  if (vertical === 'rental' && place.landing_slug === 'toronto' && t.landing_path) return t.landing_path;
  return `${VERTICAL_ROOT[vertical]}/${t.slug}/${place.slug}`;
}
/** REQ-1512: the car rental hub of a place by either of its slugs (a place with a landing page answers its own slug with that page). */
export async function getPlace(slug: string): Promise<Hub | null> {
  const h = await getHub('rental', 'car-rental', slug);
  const to = h?.redirect ? await getHub('rental', 'car-rental', h.redirect.split('/').pop()!) : h;
  return to && !to.redirect ? to : null;
}

export interface TermRow { slug: string; vertical: Vertical; phrase: string; title: string; landing_slug: string | null; service_code: string | null; lead_kind?: string | null;
  /** REQ-1512: the landing page that is this term's page for Toronto */
  landing_path?: string | null }
/** REQ-572 (migration 5930): the other names of a place, [] when it has none or before the migration. */
export const getPlaceAltNames = cache(async (slug: string) => {
  try { return (((await rpc('place_alt_names', { p_slug: slug }, { role: 'service_role' })) ?? []) as unknown as string[]).filter((x) => typeof x === 'string'); } catch { return [] as string[]; }
});
/** REQ-572: slug to other names, for the site search index. */
export const getPlaceAltIndex = cache(async () => {
  try { return new Map((((await rpc('place_alt_name_index', {}, { role: 'service_role' })) ?? []) as unknown as Array<{ slug: string; names: string[] }>).map((x) => [x.slug, x.names] as const)); } catch { return new Map<string, string[]>(); }
});
export const getTerms = cache(async () => todaysPage(((await rpc('place_terms_public', {})) ?? []) as unknown as TermRow[]));
/** The place of each landing page that has one (a landing page links to its place pages only once the place is loaded). */
export const landingPlaces = cache(async () => new Map((await getSeoLinks()).flatMap((l) => (l.place_slug ? [[l.slug, { slug: l.place_slug, landing_slug: l.slug }] as const] : []))));
