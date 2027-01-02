// The addresses of the site's own sitemap files that do not come from a database list (r50 hotfix 2). Pure, relative
// imports only (the unit test runs it in Node): src/features/seo/sitemap-paths.test.ts.
import { TRACKER_PATHS } from '../trackers/pages.ts';
import { ACCIDENT_PATHS } from '../accident-help/content.ts';
import { CHAUFFEUR_PATHS, OWNER_PATHS } from '../chauffeur-owner/content.ts';
import { TURO_PATHS } from '../turo-pages/content.ts';
import { PARTNER_HUB, PARTNER_PATHS } from '../partner-pages/content.ts';

// The sitemaps (docs/blueprint/14-seo.md section 9, migration 0061): the fixed pages of the pages file.
export const FIXED = ['/', '/cars', '/car-rental', '/guides', '/how-it-works', '/requirements', '/credit-card-rental-coverage', '/delivery', '/chauffeur', '/faq', '/contact', '/about', '/list-your-car', '/services', '/detailing', '/body-shop', '/partners/body-shops', '/partners/tow-trucks', PARTNER_HUB, '/place-data', '/places', '/makes', '/terms', '/privacy', '/cancellation-policy', '/delete-account', '/gift-cards'];

/** The white-label software page for rental companies: indexable and in the pages file, linked from no menu. */
export const SOFTWARE_PATH = '/rental-software';

/** The pages file: the fixed pages, the tracker's own pages while the product is on (listed here, so a slow read of the
 *  families never leaves them out: /sitemap-families.xml answered an empty file and Search Console showed it with an
 *  error, Nov 26), the software page and the open roles. */
export function pagePaths(o: { trackers: boolean; careers: string[] }): string[] {
  return [...FIXED, ...(o.trackers ? TRACKER_PATHS : []), SOFTWARE_PATH, ...ACCIDENT_PATHS, ...CHAUFFEUR_PATHS, ...OWNER_PATHS, ...TURO_PATHS, ...PARTNER_PATHS, ...o.careers];
}

/** The families file: the database's list without the tracker's own pages (in the pages file) and the renting and owning
 *  pages of a car (in their own files, ownFileRows): each address in one file. With the tracker's install page of every place. */
export function familiesOf<T extends { path: string; lastmod: string | null }>(fam: T[], places: Array<{ slug: string }>): Array<{ path: string; lastmod: string | null }> {
  return [...fam.filter((r) => !TRACKER_PATHS.includes(r.path) && !r.path.startsWith('/rent-vs-own/')), ...places.map((x) => ({ path: `/trackers/install/${x.slug}`, lastmod: null }))];
}

/** REQ-148 (Nov 28: the live /sitemap.xml answered 503 with nothing in the site's errors): why a sitemap could not be
 *  made, in one word, for the answer's x-carmacars-reason header (the deploy self-check prints it) and the error log.
 *  timeout: the database's statement timeout or a call that gave up; database: another database error; error: the rest. */
export function busyReason(e: unknown): 'timeout' | 'database' | 'error' {
  const x = e as { message?: unknown; code?: unknown } | null;
  const m = String(x?.message ?? e ?? '');
  if (x?.code === '57014' || /statement timeout|canceling statement|gave up|timed? ?out|did not answer in time/i.test(m)) return 'timeout';
  if (typeof x?.code === 'string' && /^([0-9A-Z]{5}|PGRST\d+)$/.test(x.code)) return 'database';
  return 'error';
}

/** REQ-167: a place sitemap file ("rental.car-rental.1.xml") answers only while the database lists it (place_sitemap_files). */
export const listedPlaceFile = (files: Array<{ file: string }>, name: string): boolean => files.some((f) => `${f.file}.xml` === name);

/** REQ-167: the languages sitemap's read. Its value when it lists something; null (the file answers 404) when the read
 *  worked and lists nothing; a failed read throws (the route answers 503 and Google tries again). */
export async function languagesFile<T>(read: () => Promise<T>, count: (v: T) => number): Promise<T | null> {
  const v = await read();
  return count(v) > 0 ? v : null;
}

/** REQ-1522: a page outside the strong list stays in search when it is one that people found in Google; with no list to read, it stays. */
export const keptInSearch = (path: string, earned: string[] | null): boolean => !Array.isArray(earned) || earned.includes(path);

/** REQ-1422: the lists the big sitemap files are made from (public.vehicle_tier_lists, stored every half hour): the model
 *  years with a page [path, date], every Ontario place [slug, date, is it a city], and every model year with a
 *  renting and owning page ('make/model/year') and whether the tracker's install pages are in search. A file is one slice of (model year, place) pairs, worked out from
 *  its number: no database read for a file. */
export type TierLists = { years: Array<[string, string | null]>; places: Array<[string, string | null, boolean]>; own: string[]; installs: boolean };
/** REQ-1540: /sitemap.xml holds the strong files alone (the site's own, the place pages, the makes, models and years), so a crawler is done
 *  with them before the tens of thousands of files of cars by place, which are in index 2 and on: the owning files (`own` of
 *  them), then the vehicle files after the first `head`. What index n (from 2) takes of each: nothing is in two indexes. */
export function laterIndex(n: number, o: { own: number; head: number; size: number }): { own: [number, number]; offset: number; limit: number } {
  const from = (n - 2) * o.size;
  const own: [number, number] = [Math.min(from, o.own), Math.min(from + o.size, o.own)];
  return { own, offset: o.head + Math.max(0, from - o.own), limit: o.size - (own[1] - own[0]) };
}
type PathRow = { path: string; lastmod: string | null };
export const PAIRS_PER_FILE = 50_000;
const filesOf = (pairs: number): number => Math.ceil(pairs / PAIRS_PER_FILE);
/** Pairs of file n (from 1) of a list of a x b, or null when there is no such file. */
function pairsOf<A, B>(a: A[], b: B[], n: number, row: (x: A, y: B) => PathRow): PathRow[] | null {
  const total = a.length * b.length;
  if (!Number.isInteger(n) || n < 1 || n > filesOf(total)) return null;
  const from = (n - 1) * PAIRS_PER_FILE;
  return Array.from({ length: Math.min(PAIRS_PER_FILE, total - from) }, (_, k) => row(a[Math.floor((from + k) / b.length)]!, b[(from + k) % b.length]!));
}
const later = (x: string | null, y: string | null) => (x && y ? (Date.parse(x) >= Date.parse(y) ? x : y) : x ?? y);

/** Every model year in every place: how many files a tree has, and the addresses of one. */
export const tierFileCount = (l: TierLists): number => filesOf(l.years.length * l.places.length);
export const tierFileRows = (l: TierLists, n: number): PathRow[] | null =>
  pairsOf(l.years, l.places, n, ([path, a], [slug, b]) => ({ path: `${path}/${slug}`, lastmod: later(a, b) }));

/** Renting and owning: every model year, on its own and in every city. */
const ownWhere = (l: TierLists): string[] => ['', ...l.places.filter((p) => p[2]).map((p) => `/${p[0]}`)];
export const ownFileCount = (l: TierLists): number => filesOf(l.own.length * ownWhere(l).length);
export const ownFileRows = (l: TierLists, n: number): PathRow[] | null =>
  pairsOf(l.own, ownWhere(l), n, (car, where) => ({ path: `/rent-vs-own/${car}${where}`, lastmod: null }));
