import { cache } from 'react';
import { rpc, sharedRead } from '@/lib/db/repo';
import type { CarRow } from '@/lib/types';
import { deliveryFrom } from '@/lib/delivery';
import { getFacts, getFleet, getStudioCovers } from '@/lib/site';
import { pinnedFirst } from '@/features/fleet/pinned';
import { todaysPage } from '@/lib/pay-words';
import { withStudio } from '@/lib/studio-covers';
import type { Faq } from './copy';

// The public reads of migration 0061: landing pages, articles and the footer's links.
export interface SeoLink { slug: string; kind: 'location' | 'use'; name: string; path: string;
  /** REQ-1512: the place this landing page is about */
  place_slug?: string | null }
export interface Counts { car_count: number; real_cars: number; min_daily_cents: number | null; min_weekly_cents: number | null; min_monthly_cents: number | null; min_delivery_cents: number | null }
export interface SeoPageRow extends SeoLink, Counts { h1: string; summary: string; indexable: boolean; lastmod: string }
export interface SeoPage extends SeoLink, Counts {
  copy: { seo_title: string; meta_description: string; h1: string; intro: string; sections: Array<{ heading: string; body: string }>; faq: Faq[] };
  facts: Record<string, unknown>; indexable: boolean; lastmod: string; cars: CarRow[];
  airport: { code: string; name: string; surcharge_cents: number | null } | null; delivery_per_km_cents: number; distance_km: number | null;
  nearby: SeoLink[]; other: SeoLink[];
}
export interface ArticleRow { slug: string; title: string; description: string; summary: string | null; topic: string | null; path: string; published_at: string; updated_at: string }
export interface Article extends ArticleRow { seo_title: string | null; body_md: string; faq: Faq[]; links: Array<{ href: string; label: string }>; author_name: string | null; related: Array<{ slug: string; title: string; path: string }> }

export const getSeoLinks = cache(async () => ((await rpc('seo_links', {})) ?? []) as unknown as SeoLink[]);
/** 0124: the footer's popular hubs (makes, models, cities, services), from the priority list: every page links to them,
 *  so discovery does not depend on the sitemaps alone. Kept per Worker for 5 minutes; none when the read fails. */
export interface HubLinks { makes: HubLink[]; models: HubLink[]; places: HubLink[]; services: HubLink[] }
export interface HubLink { path: string; name: string }
const NO_HUBS: HubLink[] = [];
export const getHubLinks = cache(async (): Promise<HubLinks> => {
  try {
    const h = ((await sharedRead('seo_hub_links', () => rpc('seo_hub_links', {}))) ?? {}) as Partial<HubLinks>;
    const ok = (l: unknown): HubLink[] => (Array.isArray(l) ? l.filter((x): x is HubLink => !!x && typeof x.path === 'string' && x.path.startsWith('/') && typeof x.name === 'string' && !!x.name).slice(0, 12) : NO_HUBS);
    return { makes: ok(h.makes), models: ok(h.models), places: ok(h.places), services: ok(h.services) };
  } catch {
    return { makes: NO_HUBS, models: NO_HUBS, places: NO_HUBS, services: NO_HUBS };
  }
});
export const getSeoPages = cache(async () => todaysPage(((await rpc('seo_pages_public', {})) ?? []) as unknown as SeoPageRow[]));
export const getSeoPage = cache(async (slug: string) => {
  const [raw, covers, f] = await Promise.all([rpc('seo_page', { p_slug: slug }) as unknown as Promise<SeoPage | null>, getStudioCovers(), getFacts()]);
  // a car with no delivery fee of its own costs the delivery minimum, never $0 (lib/delivery)
  const p = raw && { ...raw, min_delivery_cents: raw.min_delivery_cents === null ? null : deliveryFrom(raw.min_delivery_cents, f.delivery_min_cents) || null, ...(raw.copy ? { copy: todaysPage(raw.copy) } : {}) };
  // r48 (3040): a card with a sample photo shows real studio covers of the cars on the page in turn
  // REQ-1402: a pinned car in the page's list stands first (the fleet read is shared with the page's tokens)
  return p && Array.isArray(p.cars) ? { ...p, cars: pinnedFirst(withStudio(p.cars, covers), await getFleet().catch(() => [])) } : p;
});
export const getArticles = cache(async () => todaysPage(((await rpc('articles_public', {})) ?? []) as unknown as ArticleRow[]));
export const getArticle = cache(async (slug: string) => todaysPage((await rpc('article', { p_slug: slug })) as unknown as Article | null));

/** Paragraphs of a copy field (blank lines between them). */
export const paras = (s: string) => s.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
