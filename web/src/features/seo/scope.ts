import 'server-only';
import { rpc, sharedRead } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { keptInSearch } from './sitemap-paths';

const SR = { role: 'service_role' as const };
// The site's own sitemap rows and the place file list are the same for every request: kept per Worker for 5 minutes
// (sharedRead). Google fetched hundreds of index files at once on Oct 23, each reading both again, and the busy
// database made many of them pass Google's time limit ("Couldn't fetch").
// The local stack (DATA_BACKEND=local: next dev and the end-to-end tests) reads them every time, as the anon shared
// reads already do (src/lib/db/repo.ts), so an Admin switch shows in the sitemaps at once; the database's own stored
// lists follow a switch at once too (0119).
export const memo = (key: string, load: () => Promise<unknown>) => (env().DATA_BACKEND === 'local' ? load() : sharedRead(key, load));

/** R23: the search scope (program_settings.search_scope, the owner's switch): full, every page; strong (REQ-1522), only the strong pages are
 *  offered (the list is in migration 7936), and a page outside it opens but says noindex; core, the crawl scope of
 *  src/lib/edge/crawl-scope.ts. */
const searchScope = async (): Promise<string> => { try { return String(await memo('search_scope', () => rpc('search_scope', {}, SR))); } catch { return 'full'; } };
export const coreScope = async (): Promise<boolean> => (await searchScope()) === 'core';
export const strongScope = async (): Promise<boolean> => (await searchScope()) === 'strong';
/** REQ-1522: whether a page is in search. `listed`: what the switches say of its kind. While only the strong pages are offered, a page that
 *  people found in Google is in too. A list that cannot be read keeps the page in. */
export async function inSearch(path: string, listed: (strong: boolean) => boolean): Promise<boolean> {
  const strong = await strongScope();
  if (!strong || listed(strong)) return listed(strong);
  const earned = (await memo('search_earned_paths', () => rpc('search_earned_paths', {}, SR)).catch(() => null)) as string[] | null;
  return keptInSearch(path, earned);
}
