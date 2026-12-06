// The addresses of the site's own sitemap files that do not come from a database list (r50 hotfix 2). Pure, relative
// imports only (the unit test runs it in Node): src/features/seo/sitemap-paths.test.ts.
import { TRACKER_PATHS } from '../trackers/pages.ts';
import { ACCIDENT_PATHS } from '../accident-help/content.ts';
import { CHAUFFEUR_PATHS, OWNER_PATHS } from '../chauffeur-owner/content.ts';
import { TURO_PATHS } from '../turo-pages/content.ts';
import { PARTNER_HUB, PARTNER_PATHS } from '../partner-pages/content.ts';

// The sitemaps (docs/blueprint/14-seo.md section 9, migration 0061): the fixed pages of the pages file.
export const FIXED = ['/', '/cars', '/car-rental', '/guides', '/how-it-works', '/requirements', '/credit-card-rental-coverage', '/delivery', '/chauffeur', '/faq', '/contact', '/about', '/list-your-car', '/services', '/detailing', '/body-shop', '/partners/body-shops', '/partners/tow-trucks', PARTNER_HUB, '/place-data', '/places', '/makes', '/terms', '/privacy', '/cancellation-policy', '/gift-cards'];

/** The white-label software page for rental companies: indexable and in the pages file, linked from no menu. */
export const SOFTWARE_PATH = '/rental-software';

/** The pages file: the fixed pages, the tracker's own pages while the product is on (listed here, so a slow read of the
 *  families never leaves them out: /sitemap-families.xml answered an empty file and Search Console showed it with an
 *  error, Nov 26), the software page and the open roles. */
export function pagePaths(o: { trackers: boolean; careers: string[] }): string[] {
  return [...FIXED, ...(o.trackers ? TRACKER_PATHS : []), SOFTWARE_PATH, ...ACCIDENT_PATHS, ...CHAUFFEUR_PATHS, ...OWNER_PATHS, ...TURO_PATHS, ...PARTNER_PATHS, ...o.careers];
}

/** The families file: the database's list without the tracker's own pages (in the pages file: each address in one
 *  file), with the tracker's install pages of the places we reach. */
export function familiesOf<T extends { path: string; lastmod: string | null }>(fam: T[], places: Array<{ slug: string }>): Array<{ path: string; lastmod: string | null }> {
  return [...fam.filter((r) => !TRACKER_PATHS.includes(r.path)), ...places.map((x) => ({ path: `/trackers/install/${x.slug}`, lastmod: null }))];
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
