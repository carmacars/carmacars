import 'server-only';
import { rpc } from '@/lib/db/repo';
import { absPhoto } from '@/features/seo/meta';
import { siteUrl } from '@/lib/site';
import { env } from '@/lib/env';
import { inCrawlScope } from '@/lib/edge/crawl-scope';
import { PRIVATE_PATHS } from './crawlers';
import { withEpoch } from './lastmod';
import { coreScope, memo, strongScope } from './scope';
import { TRACKER_PATHS } from '@/features/trackers/pages';
import { noteSitemapRows } from '@/server/notes';
import { busyReason, familiesOf, FIXED, languagesFile, laterIndex, listedPlaceFile, ownFileCount, ownFileRows, pagePaths, SOFTWARE_PATH, tierFileCount, tierFileRows, type TierLists } from './sitemap-paths';
import { trackerOn } from '@/features/services/data';
import { PARTNER_PLACES_PER_FILE, partnerFileCount, partnerFileUrls } from '@/features/partner-pages/content';

// The sitemaps read as the server (public paths only), not as a visitor: a file walks thousands of pages, which the
// visitor's 2.5 s limit (0106) cut off (/sitemap.xml and /sitemap-vehicles/makes.xml answered 500, Oct 22).
const SR = { role: 'service_role' as const };

// The sitemaps (docs/blueprint/14-seo.md section 9, migration 0061): an index, then the fixed pages with the model
// pages, the cars with their photos, the landing pages and the guides. lastmod only where the date is the content's
// own (Google uses it only when it is reliably accurate); no priority or changefreq (Google ignores them).
type Row = { path: string; kind: string; lastmod: string | null; images: Array<{ loc: string; title: string | null; width?: number | null }> | null };
// 0102: 'hubs', the model pages of the cars on the site (/cars/<make>/<model>, sitemap_all's model_hub rows). They were left
// to the vehicle sitemaps of 0097, which list nothing while the vehicle catalog is not loaded (live, Oct 22: none), so the
// 47 model pages were in no sitemap. 0128: without the model pages the vehicle sitemaps list, and with the fleet's make pages.
// 0115: 'priority', first in the index: the pages most worth crawling first (the fleet's cars, the landing pages, the
// make pages, the popular models from the newest years, the place pages nearest us for the first terms), at most 50,000.
// 0128: without the cars and landing pages, which are in their own files (each address in one sitemap file).
// release 36 (2004): 'families', the new page families (events, airports, the GPS tracker, renting vs owning), and
// 'languages', each ready language's versions with their hreflang alternates (xhtml:link), both with their own dates.
// REQ-079: 'recrawl', the pages Google still holds an old error for that answer now (some are in another file too), with the
// day they answered again; listed in the index only while there is one.
export const SITEMAPS = ['priority', 'pages', 'cars', 'landing', 'guides', 'notes', 'hubs', 'families', 'languages', 'recrawl'] as const;
export type SitemapName = (typeof SITEMAPS)[number];

// 1100: the content epoch, when every programmatic page's content last changed together (the facts all pages show, the
// templates); a lastmod is the later of the page's own date and it, so a page's lastmod moves when its content does.
let epochMs = 0;
async function loadEpoch(): Promise<void> {
  try { const e = (await memo('seo_content_epoch', () => rpc('seo_content_epoch', {}, SR))) as unknown as string | null; epochMs = e ? Date.parse(e) || 0 : 0; } catch { /* keep the last */ }
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const iso = (d: string | null) => withEpoch(d, epochMs);
/** A date as it is (the guides and careers pages: no programmatic section). */
const own = (d: string | null) => (d ? new Date(d).toISOString() : null);

// 5430 (REQ-148): the lists the job stores every 10 minutes with the rows (app.sitemap_rows_refresh), one keyed read each.
// sitemap_families read every Ontario city's distance on each call (over the 8 s limit on production volume: the
// timeouts of /sitemap.xml and every /sitemap-index-<n>.xml on Nov 29). Not stored yet (the migration stores them, so only
// if the store is emptied): the fallback, which is cheap for the index (a file listed with no date, or none); a single
// file reads its list live where that is fast, and the families file answers 503 at once (its live read takes seconds).
// The local stack reads live.
async function storedOr<T>(name: string, live: () => Promise<T>, fallback: () => Promise<T> = live): Promise<T> {
  if (env().DATA_BACKEND === 'local') return live();
  const v = (await (memo(`stored_${name}`, () => rpc('sitemap_read', { p_name: name }, SR)) as Promise<unknown>).catch(() => null)) as T | null;
  return v != null ? v : fallback();
}
async function rows(): Promise<Row[]> {
  await loadEpoch();
  // 5321 (REQ-148): the rows the job stores every 10 minutes, not sitemap_all, which builds every car's photos on each call
  // (1.5 to 3.1 s, past the 8 s limit when many Workers start at once after a deploy); live on the local stack and while
  // 5321 is not applied yet
  const all = ((await memo('sitemap_all', () => (env().DATA_BACKEND === 'local' ? rpc('sitemap_all', {}, SR) : rpc('sitemap_all_stored', {}, SR).catch(() => rpc('sitemap_all', {}, SR))))) ?? []) as unknown as Row[];
  // 0173: the careers page and each open role, only while a role is open (in the pages file)
  const roles = ((await memo('hiring_roles_public', () => rpc('hiring_roles_public', {}, SR)).catch(() => [])) ?? []) as unknown as Array<{ slug: string; posted_on: string | null }>;
  const careers: Row[] = roles.length ? [{ path: '/careers', kind: 'careers', lastmod: null, images: null }, ...roles.map((r) => ({ path: `/careers/${r.slug}`, kind: 'careers', lastmod: r.posted_on, images: null }))] : [];
  // REQ-824: the quiet blog's posts (kind 'note'; they are in their own file, sitemap-notes.xml)
  const notes = await memo('notes_rows', () => noteSitemapRows()).catch(() => []) as unknown as Row[];
  return [...all, ...careers, ...notes];
}

/** 0324: the month's crawler guard (Program settings crawler_guard_usd): crawlers that are not search or answer crawlers
 *  keep to the crawl scope while it is on. */
export async function crawlerGuard(): Promise<boolean> {
  try { return (await memo('crawler_guard', () => rpc('crawler_guard', {}, SR))) === true; } catch { return false; }
}

/** R23: the landing pages' addresses (robots.txt allows them by name under /car-rental/, src/lib/edge/crawl-scope.ts). */
export async function landingPaths(): Promise<string[]> {
  return (await rows()).filter((r) => r.kind === 'landing').map((r) => r.path);
}

type Prio = Array<{ path: string; lastmod: string | null }>;
async function priorityRows(): Promise<Prio> {
  try { return ((await memo('sitemap_priority', () => rpc('sitemap_priority', {}, SR))) ?? []) as unknown as Prio; } catch { return []; }
}
// 0128: the hubs file is the model pages of the fleet's cars the vehicle sitemaps do not list, and the make pages of the
// fleet's makes the catalog does not cover (/cars/bmw); before 0128 is applied, the model pages as sitemap_all lists them
async function hubRows(all: Row[], index = false): Promise<Prio> {
  const fromRows = all.filter((r) => r.kind === 'model_hub');
  try { return ((await storedOr<unknown>('sitemap_hubs', () => memo('sitemap_hubs', () => rpc('sitemap_hubs', {}, SR)), index ? async () => fromRows : undefined)) ?? []) as unknown as Prio; }
  catch { return fromRows; }
}

// a list that cannot be read leaves the file out of the index for now (and the file itself answers 503)
const recrawlRows = async (): Promise<Prio> => ((await memo('sitemap_recrawl', () => rpc('sitemap_recrawl', {}, SR))) ?? []) as unknown as Prio;

type Entry = { loc: string; lastmod: string | null; images?: string[]; alternates?: Array<[string, string]> };
type Fam = Prio;
type Langs = { languages: Array<{ code: string; hreflang: string }>; pages: Prio };
// r50 hotfix 2: a failed read throws (guarded answers 503 with Retry-After, and Google tries again). It answered an
// empty file before: Search Console showed /sitemap-families.xml with an error and 0 addresses (Nov 26), so the tracker
// pages were in no sitemap. The tracker's own pages are in the pages file now (familiesOf), only its install pages here.
async function familyRows(index = false): Promise<Fam> {
  const fam = ((await storedOr<unknown>('sitemap_families', () => memo('sitemap_families', () => rpc('sitemap_families', {}, SR)),
    async () => { if (index) return []; throw new Error('sitemap_families is not stored yet (5430)'); })) ?? []) as unknown as Fam;
  if (!fam.some((r) => r.path === '/trackers')) return familiesOf(fam, []);
  const l = await tierLists();
  return familiesOf(fam, l?.installs ? l.places.map(([slug]) => ({ slug })) : []);
}
// REQ-1422: the lists the car-in-a-place and the renting and owning files are made from (./sitemap-paths.ts), one keyed read
// for every file; null while they are not stored yet (the index then lists the other files)
const tierLists = () => storedOr<TierLists | null>('vehicle_tier_lists', () => rpc('vehicle_tier_lists', {}, SR) as Promise<unknown> as Promise<TierLists>, async () => null);
const NO_LANGS: Langs = { languages: [], pages: [] };
const languagesRead = (index = false) => storedOr<unknown>('sitemap_languages', () => memo('sitemap_languages', () => rpc('sitemap_languages', {}, SR)), index ? async () => NO_LANGS : undefined) as Promise<Langs>;
async function languageRows(index = false): Promise<Langs> {
  try { return (await languagesRead(index)) ?? NO_LANGS; } catch { return NO_LANGS; }
}
/** The language versions: each ready language's page, with every version (English, x-default and each language) as its alternates. */
export function languageEntries(l: Langs, base: string, lastmod: (d: string | null) => string | null): Entry[] {
  if (!l.languages.length) return [];
  return l.pages.flatMap((p) => {
    const alts: Array<[string, string]> = [['en-CA', base + p.path], ['x-default', base + p.path], ...l.languages.map((x) => [x.hreflang, `${base}/${x.code}${p.path}`] as [string, string])];
    return l.languages.map((x) => ({ loc: `${base}/${x.code}${p.path}`, lastmod: lastmod(p.lastmod), alternates: alts }));
  }).slice(0, 50_000);
}

function entries(name: SitemapName, all: Row[], prio: Prio = [], hubs: Prio = [], core = false, fam: Fam = [], langs: Langs = { languages: [], pages: [] }, trackers = false, again: Prio = []): Entry[] {
  const base = siteUrl();
  const url = (p: string) => base + (p === '/' ? '' : p);
  switch (name) {
    // the model pages are in the vehicle sitemaps (0097: /cars/<make>/<model> replaced the model hubs)
    case 'pages': { const careers = all.filter((r) => r.kind === 'careers');
      return [...pagePaths({ trackers, careers: [] }).map((p) => ({ loc: url(p), lastmod: null })), ...careers.map((r) => ({ loc: url(r.path), lastmod: own(r.lastmod) }))]; }
    // 0128: each address in one sitemap file. The priority list leaves out the addresses of the site's own files (the
    // fleet's cars, the landing pages, the fixed pages, the guides and the hubs: listed right after it, at the top of
    // the index); it keeps its own selection (the makes, the popular models, the place pages nearest us).
    case 'priority': {
      const seen = new Set<string>([...FIXED, ...TRACKER_PATHS, SOFTWARE_PATH, ...all.filter((r) => r.kind !== 'model_hub').map((r) => r.path), ...hubs.map((r) => r.path)]);
      // R23, Core: only addresses in the crawl scope (the place pages and the trees below the trim are out)
      const landing = new Set(all.filter((r) => r.kind === 'landing').map((r) => r.path));
      return prio.filter((r) => (!core || inCrawlScope(r.path, landing)) && !seen.has(r.path) && !!seen.add(r.path)).slice(0, 50_000).map((r) => ({ loc: url(r.path), lastmod: iso(r.lastmod) }));
    }
    case 'cars': return all.filter((r) => r.kind === 'car').map((r) => ({ loc: url(r.path), lastmod: iso(r.lastmod), images: (r.images ?? []).map((i) => absPhoto({ path: i.loc, width: i.width, alt: i.title })) }));
    case 'landing': return all.filter((r) => r.kind === 'landing').map((r) => ({ loc: url(r.path), lastmod: iso(r.lastmod) }));
    case 'guides': return all.filter((r) => r.kind === 'article').map((r) => ({ loc: url(r.path), lastmod: own(r.lastmod) }));
    case 'notes': return all.filter((r) => r.kind === 'note').map((r) => ({ loc: url(r.path), lastmod: own(r.lastmod) }));
    case 'hubs': return hubs.filter((r) => !core || inCrawlScope(r.path, new Set())).map((r) => ({ loc: url(r.path), lastmod: iso(r.lastmod) }));
    case 'families': return fam.map((r) => ({ loc: url(r.path), lastmod: own(r.lastmod) }));
    case 'languages': return languageEntries(langs, base, own);
    case 'recrawl': return again.filter((r) => !PRIVATE_PATHS.some((x) => !x.includes('?') && r.path.startsWith(x)) && (!core || inCrawlScope(r.path, new Set(all.filter((x) => x.kind === 'landing').map((x) => x.path))))).map((r) => ({ loc: url(r.path), lastmod: own(r.lastmod) }));
  }
}

// 0124: kept by the CDN and the edge copy for 6 hours and served stale for a day while it is read again, so a crawler's
// burst of sitemap fetches is answered at the edge (Googlebot fetches faster from a site that answers fast).
const XML = { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400' };

// 0124: every sitemap file at the site's root. Google reads a sitemap index only for files "in the same directory as the
// sitemap index file, or lower" (developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps), and a
// sitemap not submitted in Search Console "affects only descendants of the parent directory" (the sitemaps.org location
// rule Bing follows too). /sitemap-index/2.xml listed /sitemap-vehicles/*.xml, which is outside /sitemap-index/: Search
// Console showed 0 discovered pages for all 480 of them. The public names are now /sitemap-index-<n>.xml,
// /sitemap-priority-<n>.xml, /sitemap-vehicles-<file>.xml and /sitemap-places-<file>.xml (next.config.ts rewrites them
// to the handlers under /sitemap-files/); the old addresses answer 301 to the new ones.
export const sitemapUrl = {
  index: (n: number) => `${siteUrl()}${n <= 1 ? '/sitemap.xml' : `/sitemap-index-${n}.xml`}`,
  priority: (n: number) => `${siteUrl()}/sitemap-priority-${n}.xml`,
  vehicles: (file: string) => `${siteUrl()}/sitemap-vehicles-${file}.xml`,
  places: (file: string) => `${siteUrl()}/sitemap-places-${file}.xml`,
  // REQ-825: the partner pages of every province, state and larger city
  partners: (n: number) => `${siteUrl()}/sitemap-partners-${n}.xml`
};
/** 0124: the priority sitemap in files of 10,000 addresses (fetched and reported one by one in Search Console). */
export const PRIORITY_CHUNK = 10_000;

/** A sitemap that cannot be read now (the database busy): 503 with Retry-After, never a 500 (a crawler slows down and
 *  comes back; a 500 counts against the site's crawl rate and is reported as an error). */
export function busyXml(retryAfter = 120, reason?: string): Response {
  return new Response('Busy, try again shortly', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(retryAfter),
    ...(reason ? { 'x-carmacars-reason': reason } : {}) } });
}
// REQ-148: a sitemap that cannot be made answers 503 (Google tries again) and is logged with its reason in the site's
// errors (server_error_log, as instrumentation.ts logs a page): before, the 503 of /sitemap.xml left no trace.
export async function guarded(make: () => Promise<Response>, path = '/sitemap'): Promise<Response> {
  try { return await make(); } catch (e) {
    const reason = busyReason(e);
    await rpc('server_error_log', { p: { path: path.slice(0, 200), message: `GET sitemap ${path}: ${reason}: ${String((e as Error)?.message ?? e)}`.replace(/\s+/g, ' ').slice(0, 500) } }, { ...SR, skipViewAs: true })
      .catch(() => {});
    return busyXml(120, reason);
  }
}
/** An old sitemap address (before 0124), moved for good to its root name. */
export const moved = (to: string) => new Response(null, { status: 301, headers: { location: to, 'cache-control': 'public, max-age=86400' } });

// The vehicle pages (migration 0097): files per tree ("" renting, "buy-" for sale, "t-<term>-" each search term): the
// makes, one per make and level (toyota-years, split in parts of 45,000 when bigger), and the place and colour files
// tiers-1, tiers-2... (ranges of (trim, place) pairs, at most 50,000 addresses each). Only indexed pages. The index is
// split every 50,000 sitemaps: /sitemap.xml, then /sitemap-index/2.xml..., all named in robots.txt. Every list comes from
// the database's own numbering (no page is rendered, no address counted for the index).
export const INDEX_SIZE = 50_000;
const BASE_FILE = /^(makes|(?:tiers|own)-\d+|[a-z0-9]+(-[a-z0-9]+)*-(models|years|trims)(-\d+)?)$/;
type VIndex = { total: number; files: Array<{ file: string; lastmod: string | null }> };
// 0110: the numbering of app.vpage_index_page, done here from the stored shape (the level files, the place and colour
// files per tree, the trees) instead of 50,000 rows built in SQL on every request (7 to 12 s, past the 8 s limit).
type Shape = { base: Array<{ file: string; lastmod: string | null }>; tiers: number; trees: string[] };
// R23, Core (crawl scope): only the renting tree's level files (makes, models, years, trims); the place and colour files,
// the for-sale tree and the search term trees are out of every sitemap. Full: every file, as before.
export const scopedShape = (sh: Shape): Shape => ({ base: sh.base, tiers: 0, trees: (sh.trees ?? []).filter((t) => t === '') });
// REQ-1422 (the owner: offer every single page; ends REQ-851's short list): every tree with all its files. The place files hold
// real pages only (years x places, tierFileCount), about a fifth of the files the database's own numbering has, which counts
// the gaps between place ids.
const shape = async (): Promise<Shape> => {
  const sh = await (memo('vehicle_sitemap_shape', () => rpc('vehicle_sitemap_shape', {}, SR)) as Promise<Shape>);
  if (await coreScope()) return scopedShape(sh);
  const l = sh.tiers ? await tierLists() : null;
  return { ...sh, tiers: l ? tierFileCount(l) : 0 };
};

export function numberFiles(sh: Shape, offset: number, limit: number): VIndex {
  const nb = sh.base.length;
  const per = nb + (sh.tiers ?? 0);
  const total = per * sh.trees.length;
  const files: VIndex['files'] = [];
  for (let n = offset + 1; n <= Math.min(offset + Math.max(limit, 0), total); n++) {
    const r = (n - 1) % per;
    const tree = sh.trees[Math.floor((n - 1) / per)]!;
    files.push(r < nb ? { file: tree + sh.base[r]!.file, lastmod: sh.base[r]!.lastmod } : { file: `${tree}tiers-${r - nb + 1}`, lastmod: null });
  }
  return { total, files };
}
const vIndex = async (offset: number, limit: number): Promise<VIndex> => numberFiles(await shape(), offset, Math.min(limit, INDEX_SIZE));

// the place pages (0095): one file per term and range of places, listed by the database without reading the pages
type PlaceFile = { file: string; vertical: string; term: string; page: number; lastmod: string | null };
const placeFilesRead = (index = false) => storedOr<unknown>('place_sitemap_files', () => memo('place_sitemap_files', () => rpc('place_sitemap_files', {}, SR)), index ? async () => [] : undefined);
async function placeFiles(index = false): Promise<PlaceFile[]> {
  try { return ((await placeFilesRead(index)) ?? []) as unknown as PlaceFile[]; } catch { return []; }
}
// REQ-825: the partner place pages, PARTNER_PLACES_PER_FILE places (times every intent) to a file
const partnerFiles = async (): Promise<number> => { if (await strongScope()) return 0; try { return partnerFileCount(Number(await memo('partner_place_count', () => rpc('server_partner_place_count', {}, SR)))); } catch { return 0; } };
export async function partnerSitemapFile(n: number): Promise<Response> {
  if (!Number.isInteger(n) || n < 1 || n > (await partnerFiles())) return NOT_FOUND();
  await loadEpoch();
  const places = ((await rpc('server_partner_places', { p_page: n, p_size: PARTNER_PLACES_PER_FILE }, SR)) ?? []) as unknown as Array<{ slug: string; lastmod: string | null }>;
  const base = siteUrl();
  const body = partnerFileUrls(places).map((x) => `<url><loc>${esc(base + x.path)}</loc>${iso(x.lastmod) ? `<lastmod>${iso(x.lastmod)!.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`, { headers: XML });
}
const lastOf = (e: Array<{ lastmod: string | null }>) => e.map((x) => x.lastmod).filter(Boolean).sort().pop();
const sm = (loc: string, last: string | null | undefined) => `<sitemap><loc>${esc(loc)}</loc>${last ? `<lastmod>${last}</lastmod>` : ''}</sitemap>`;
/** The site's own sitemaps (the priority list in files of PRIORITY_CHUNK) and the place files (at most 45,000), first in
 *  the index. */
async function siteEntries(): Promise<string[]> {
  // R23, Core: no place files (the place pages are out of the crawl scope; the landing pages have their own file)
  const core = await coreScope();
  const [all, places, prio, fam, langs, partners, again] = await Promise.all([rows(), core ? Promise.resolve([] as PlaceFile[]) : placeFiles(true), priorityRows(), familyRows(true), languageRows(true), partnerFiles(), recrawlRows().catch(() => [] as Prio)]);
  const hubs = await hubRows(all, true);
  return [...SITEMAPS.flatMap((name) => {
    const e = entries(name, all, prio, hubs, core, fam, langs, false, again);
    if ((name === 'languages' || name === 'recrawl') && !e.length) return [];
    if (name === 'priority') return chunk(e, PRIORITY_CHUNK).map((c, i) => sm(sitemapUrl.priority(i + 1), lastOf(c)));
    return [sm(`${siteUrl()}/sitemap-${name}.xml`, lastOf(e))];
  }), ...places.slice(0, 45_000).map((f) => sm(sitemapUrl.places(f.file), iso(f.lastmod))),
    ...Array.from({ length: Math.min(partners, 1000) }, (_, i) => sm(sitemapUrl.partners(i + 1), null))];
}
/** The list in parts of n (at least one part, so an empty priority list is still one valid, empty file). */
export function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out.length ? out : [[]];
}

/** robots.txt (0102): every index file, then each child sitemap of the first index (the site's own files and the place
 *  files, at most 1,000 lines), so a crawler reading robots.txt alone finds them too. */
export async function robotsSitemaps(): Promise<string[]> {
  const [site, n] = await Promise.all([siteEntries(), indexCount().catch(() => 2)]);
  const children = site.map((x) => /<loc>([^<]+)<\/loc>/.exec(x)?.[1]?.replace(/&amp;/g, '&') ?? '').filter(Boolean).slice(0, 1000);
  return [sitemapUrl.index(1), ...Array.from({ length: n - 1 }, (_, i) => sitemapUrl.index(i + 2)), ...children];
}

/** What the indexes after /sitemap.xml hold: the renting and owning files, then the vehicle files past the renting tree's makes, models and years. */
async function laterFiles(): Promise<{ own: number; head: number; total: number }> {
  const [sh, scoped] = await Promise.all([shape(), Promise.all([coreScope(), strongScope()])]);
  const limited = scoped.some(Boolean), lists = limited ? null : await tierLists();
  // a list that cannot be read is a 503 (guarded), never an index without its files that is kept for hours
  if (!limited && !lists) throw new Error('vehicle_tier_lists is not stored');
  return { own: lists ? ownFileCount(lists) : 0, head: sh.trees.length ? sh.base.length : 0, total: numberFiles(sh, 0, 0).total };
}
/** How many index files there are (robots.txt names each). */
export async function indexCount(): Promise<number> {
  const l = await laterFiles();
  return 1 + Math.ceil((l.own + l.total - l.head) / INDEX_SIZE);
}
/** Index file n (1 is /sitemap.xml): the site's sitemaps, the place files and the renting tree's makes, models and years; the rest in the
 *  later ones (laterIndex). */
export async function sitemapIndex(n = 1): Promise<Response> {
  const site = n === 1 ? await siteEntries() : [];
  let at = { own: [0, 0], offset: 0, limit: 0 };
  if (n === 1) { const sh = await shape(); at.limit = sh.trees.length ? sh.base.length : 0; }
  else { const l = await laterFiles(); at = laterIndex(n, { own: l.own, head: l.head, size: INDEX_SIZE }); }
  for (let i = at.own[0]!; i < at.own[1]!; i++) site.push(sm(sitemapUrl.vehicles(`own-${i + 1}`), null));
  const files = (await vIndex(at.offset, at.limit)).files.map((f) => sm(sitemapUrl.vehicles(f.file), iso(f.lastmod)));
  if (!site.length && !files.length) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${site.join('')}${files.join('')}</sitemapindex>\n`, { headers: XML });
}

export async function sitemapFile(name: Exclude<SitemapName, 'priority'>): Promise<Response> {
  const all = await rows();
  // REQ-167: the languages file answers 404 only when the read worked and no language is ready (the index leaves it out
  // too); a failed read throws, and guarded answers 503 so Google comes back (a 404 is kept by the CDN for 10 minutes)
  const langs = name === 'languages' ? await languagesFile(() => languagesRead(),
    (l) => languageEntries(l ?? { languages: [], pages: [] }, siteUrl(), own).length) : undefined;
  if (langs === null) return NOT_FOUND();
  const fam = name === 'families' ? await familyRows() : [];
  const list = entries(name, all, [], name === 'hubs' ? await hubRows(all) : [], await coreScope(), fam, langs, name === 'pages' && await trackerOn(), name === 'recrawl' ? await recrawlRows() : []);
  // REQ-1522: /buy is listed with its tree's makes; with the tree out of the sitemaps, here
  if (name === 'pages' && (await strongScope())) list.push({ loc: `${siteUrl()}/buy`, lastmod: null });
  // REQ-1422: the pages of the place directory
  else if (name === 'pages') for (const d of ((await rpc('place_directory_index', {}, SR)) ?? []) as unknown as Array<{ page: number }>) list.push({ loc: `${siteUrl()}/places/${d.page}`, lastmod: null });
  return urlset(list, name === 'cars');
}
/** Part n of the priority sitemap (/sitemap-priority-<n>.xml, 0124); 404 past the last part. */
export async function prioritySitemapFile(n: number): Promise<Response> {
  const [all, prio] = await Promise.all([rows(), priorityRows()]);
  const parts = chunk(entries('priority', all, prio, await hubRows(all), await coreScope()), PRIORITY_CHUNK);
  if (!Number.isInteger(n) || n < 1 || n > parts.length) return NOT_FOUND();
  return urlset(parts[n - 1]!, false);
}
function urlset(e: Entry[], img: boolean): Response {
  const alt = e.some((x) => x.alternates?.length);
  const body = e.map((x) => `<url><loc>${esc(x.loc)}</loc>${x.lastmod ? `<lastmod>${x.lastmod}</lastmod>` : ''}${(x.images ?? []).map((i) => `<image:image><image:loc>${esc(i)}</image:loc></image:image>`).join('')}${(x.alternates ?? []).map(([h, u]) => `<xhtml:link rel="alternate" hreflang="${esc(h)}" href="${esc(u)}"/>`).join('')}</url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${img ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}${alt ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ''}>\n${body}\n</urlset>\n`, { headers: XML });
}

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=600' } });
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
const url = (base: string, r: { path: string; lastmod: string | null }) => `<url><loc>${esc(base + r.path)}</loc>${iso(r.lastmod) ? `<lastmod>${iso(r.lastmod)}</lastmod>` : ''}</url>\n`;

/** A file name's tree and its base file: "t-car-hire-toyota-years" is the car-hire tree's "toyota-years". */
export function splitFile(file: string, terms: string[]): { prefix: string; base: string; to: (p: string) => string } | null {
  const tries: Array<[string, (p: string) => string]> = [['', (p) => p], ['buy-', (p) => `/buy${p.slice(5)}`], ...terms.map((t) => [`t-${t}-`, (p: string) => `/t/${t}${p.slice(5)}`] as [string, (p: string) => string])];
  for (const [prefix, to] of tries.sort((a, b) => b[0].length - a[0].length)) {
    if (file.startsWith(prefix) && BASE_FILE.test(file.slice(prefix.length))) return { prefix, base: file.slice(prefix.length), to };
  }
  return null;
}

/** One vehicle sitemap (/sitemap-vehicles/<file>.xml); 404 for a file that does not exist or a tree switched off. A place
 *  file and a renting and owning file are worked out from the stored lists (./sitemap-paths.ts), with no read of their own. */
export async function vehicleSitemapFile(file: string): Promise<Response> {
  if (!/^[a-z0-9-]{1,120}$/.test(file)) return NOT_FOUND();
  await loadEpoch();
  const terms = (((await memo('vehicle_tiers_sitemap', () => rpc('vehicle_tiers', {}, SR))) as unknown as { terms?: Array<{ slug: string }> } | null)?.terms ?? []).map((t) => t.slug);
  const f = splitFile(file, terms);
  // R23, Core: the renting tree's level files only (crawl scope)
  if (!f || ((await coreScope()) && (f.prefix !== '' || /^(tiers|own)-/.test(f.base))) || !(await memo(`vehicle_sitemap_tree_${f.prefix}`, () => rpc('vehicle_sitemap_tree', { p_prefix: f.prefix }, SR)))) return NOT_FOUND();
  const base = siteUrl();
  // the renting tree alone has the renting and owning files (own-<n>)
  const big = /^(tiers|own)-(\d+)$/.exec(f.base);
  if (big) {
    const n = Number(big[2]), l = await tierLists();
    if (!l) throw new Error('vehicle_tier_lists is not stored yet (7792)');
    const list = big[1] === 'own' ? (f.prefix === '' && !(await strongScope()) ? ownFileRows(l, n) : null) : (await shape()).tiers ? tierFileRows(l, n) : null;
    return list ? new Response(HEAD + list.map((r) => url(base, { path: big[1] === 'own' ? r.path : f.to(r.path), lastmod: r.lastmod })).join('') + '</urlset>\n', { headers: XML }) : NOT_FOUND();
  }
  const rowsV = ((await rpc('vehicle_sitemap', { p_file: f.base }, SR)) ?? []) as unknown as Array<{ path: string; lastmod: string | null }>;
  if (!rowsV.length) return NOT_FOUND();
  // the tree's own first page (/buy, /t/<term>); the renting tree's /cars is in the pages file
  if (f.base === 'makes' && f.prefix) rowsV.unshift({ path: '/cars', lastmod: null });
  return new Response(HEAD + rowsV.map((r) => url(base, { path: f.to(r.path), lastmod: r.lastmod })).join('') + '</urlset>\n', { headers: XML });
}

/** One file of place pages: /sitemap-places/<vertical>.<term>.<page>.xml (a primary key range of places, 0095). R23, Core:
 *  the place pages are out of the crawl scope (src/lib/edge/crawl-scope.ts), so every place file answers 404. */
export async function placeSitemapFile(file: string): Promise<Response> {
  const m = /^(rental|sale|detailing|bodyshop)\.([a-z0-9-]+)\.(\d{1,6})\.xml$/.exec(file);
  if (!m || (await coreScope())) return NOT_FOUND();
  // REQ-167: a file the index no longer lists (a term or vertical switched off, a range of places in regions that are off)
  // answers 404, so Google drops it, instead of an empty list it keeps reading
  // (a failed read of the list checks nothing: the database busy is not a reason to drop a file)
  const listed = await (placeFilesRead() as Promise<unknown>).catch(() => null) as Array<{ file: string }> | null;
  if (listed && !listedPlaceFile(listed, file)) return NOT_FOUND();
  await loadEpoch();
  const rowsP = ((await rpc('place_sitemap', { p_vertical: m[1]!, p_term: m[2]!, p_page: Number(m[3]) }, SR)) ?? []) as unknown as Array<{ path: string; lastmod: string | null }>;
  const base = siteUrl();
  const body = rowsP.map((x) => `<url><loc>${esc(base + x.path)}</loc>${iso(x.lastmod) ? `<lastmod>${iso(x.lastmod)!.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`, { headers: XML });
}
