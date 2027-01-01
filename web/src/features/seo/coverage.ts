// The index coverage report (release 28, B7; web/scripts/gsc-coverage.mjs, migration 0564): which bucket a Search
// Console coverage state falls in, what kind of page an address is, and the sample of addresses a run inspects. Pure.

import { CA_CODES, MX_CODES, US_CODES, deletedPlace, oldModelYear } from '../../lib/edge/scraper-guard.ts';

export type Bucket = 'indexed' | 'crawled' | 'discovered' | 'unknown' | 'other';
/** Search Console's coverageState words, in five buckets (1103: "URL is unknown to Google" is its own bucket, not "not
 *  indexed"; an indexed state is any state that says indexed and not "not indexed"). The verdict PASS is indexed too. */
export function coverageBucket(state: string, verdict?: string | null): Bucket {
  if (verdict === 'PASS') return 'indexed';
  if (/crawled\W+currently not indexed/i.test(state)) return 'crawled';
  if (/discovered\W+currently not indexed/i.test(state)) return 'discovered';
  if (/unknown to google/i.test(state)) return 'unknown';
  if (/indexed/i.test(state) && !/not indexed/i.test(state)) return 'indexed';
  return 'other';
}
export const emptyBuckets = (): Record<Bucket, number> => ({ indexed: 0, crawled: 0, discovered: 0, unknown: 0, other: 0 });

/** 1103: the shares the Admin card shows: indexed of the addresses Google knows (as Search Console counts), and of all
 *  inspected; the sample's long tail is mostly unknown to Google, which made 172K indexed read as 1%. */
export function coverageShares(b: Record<Bucket, number>): { inspected: number; known: number; indexedOfKnown: number | null; indexedOfAll: number | null } {
  const inspected = b.indexed + b.crawled + b.discovered + b.unknown + b.other;
  const known = inspected - b.unknown;
  return { inspected, known, indexedOfKnown: known ? b.indexed / known : null, indexedOfAll: inspected ? b.indexed / inspected : null };
}

/** The kind of page an address is: cars, places (the place and term pages), vehicle pages, guides, other. */
export function pageKind(path: string): 'car' | 'place' | 'vehicle' | 'guide' | 'other' {
  if (/^\/cars\/[^/]+/.test(path)) return 'car';
  if (/^\/(car-rental|rent|buy|detailing|body-shop|places)\//.test(path)) return 'place';
  if (/^\/(makes|vehicles?|models?)\b/.test(path)) return 'vehicle';
  if (/^\/guides\//.test(path)) return 'guide';
  return 'other';
}

/** REQ-1512: the next k of a list for run number `run`, so the runs in turn cover all of it. */
export function rotate(list: string[], k: number, run: number): string[] {
  const n = Math.min(Math.max(k, 0), list.length);
  // a run is every third hour: the run's own number, not the hour, moves the window
  const at = n ? (Math.floor(run / 3) * n) % list.length : 0;
  return Array.from({ length: n }, (_, i) => list[(at + i) % list.length]!);
}

/** The run's sample: a third from the priority list, the rest from the long tail, each part rotating by `seed` so every
 *  run looks at another slice; each address once. */
export function pickSample(priority: string[], tail: string[], n: number, seed: number): string[] {
  const take = (list: string[], k: number) => {
    if (!list.length || k <= 0) return [];
    const step = Math.max(1, Math.floor(list.length / k));
    const start = (seed * 31) % list.length;
    const out: string[] = [];
    for (let i = 0; out.length < Math.min(k, list.length) && i < list.length * 2; i++) {
      const u = list[(start + i * step) % list.length]!;
      if (!out.includes(u)) out.push(u);
    }
    return out;
  };
  const p = take(priority, Math.ceil(n / 3));
  const t = take(tail.filter((u) => !p.includes(u)), n - p.length);
  const rest = t.length < n - p.length ? take(priority.filter((u) => !p.includes(u)), n - p.length - t.length) : [];
  return [...p, ...t, ...rest].slice(0, n);
}

// r50 hotfix 2: the pages Google already shows in search (Search Analytics, the gsc workflow's pages file) checked on
// the live site. The sample above inspects sitemap addresses, which the site itself lists, so it never met a page that
// had gone; Search Console's own error report has no API. A known page that answers 404 or 410 (or 5xx twice) is stored
// as an error (app.gsc_url_inspection), where the self-healing checks find it (4800: a car page gets its redirect).
/** The most shown pages of the pages file, as paths, at most n. */
export function knownPages(rows: Array<{ kind: string; key: string; impressions?: number }>, n: number): string[] {
  return rows.filter((r) => r.kind === 'page' && /^\/[a-z0-9/._-]*$/.test(r.key) && !r.key.startsWith('/api/'))
    .sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0)).slice(0, Math.max(0, n)).map((r) => r.key);
}
/** 7404: the stored 404s as app.gsc_missing_paths answers them (sb.sh prints rows: [{"v": [...]}]), as clean site paths. */
export function missingPaths(text: string): string[] {
  try {
    const j = JSON.parse(text) as unknown;
    const v = Array.isArray(j) && j[0] && typeof j[0] === 'object' ? (j[0] as { v?: unknown }).v : j;
    return (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && /^\/[a-z0-9/._-]*$/.test(x));
  } catch { return []; }
}
// only the page families whose last segment is a place (a /cars/ or /about page ending in -co or -me is a real 404)
const PLACE_FAMILY = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:car-rental|t|body-shop|buy|detailing|rent-vs-own|in|accident-help)\/[^/]+/;
const FOREIGN_END = new RegExp(`-(${CA_CODES.filter((c) => c !== 'on').join('|')}|${US_CODES}|${MX_CODES})(?:-\\d+)?/?$`);
/** REQ-785 (Dec 6): a page gone on purpose: a place outside Ontario (REQ-680 deleted them; a term-and-place page answers 410,
 *  a bare place hub 404) or a model year below 2005 (REQ-678). Not an error for the self-healing. */
export function goneOnPurpose(path: string): boolean {
  return deletedPlace(path) || oldModelYear(path, 2005) || (PLACE_FAMILY.test(path) && FOREIGN_END.test(path.split('/').pop() ?? '')) || offMarketHub(path);
}
// Ontario places end in -on; the province and country hubs and Ontario's airports are the other places we serve
const SERVED_PLACE = /^(?:.+-on(?:-\d+)?|ontario|canada|gta|(?:yyz|ytz|yhm|ykf|yow|yxu|yqg|ysb|yts|yam|yqt|yyb|yqa|ygk|ypq|yoo)-airport)$/;
const TERM_PLACE = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:car-rental|body-shop|detailing)\/[a-z0-9-]+\/([a-z0-9-]+)\/?$/;
/** REQ-785 (Dec 6, #457): a term page of a place we do not serve (a province, a territory, an airport outside Ontario:
 *  /car-rental/electric-car-rental/manitoba, /car-rental/g2-driver-car-rental/ywg-airport) answers 404 on purpose. */
export function offMarketHub(path: string): boolean {
  const m = TERM_PLACE.exec(path);
  return !!m && !SERVED_PLACE.test(m[1]!);
}
/** The stored state of a known page from its answer (null: fine, a redirect included). A 410 is always the site's own
 *  "Gone" (outOfMarket, oldYearGone), so it is never stored; a 404 of a page gone on purpose neither (REQ-785). */
export function knownPageState(status: number, path = ''): { state: string; bucket: 'other' } | null {
  if (status === 410 || (status === 404 && goneOnPurpose(path))) return null;
  if (status === 404) return { state: `Not found (${status}), seen by the site check`, bucket: 'other' };
  if (status >= 500) return { state: `Server error (5xx), seen by the site check`, bucket: 'other' };
  return null;
}
