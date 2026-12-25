// The scrapers of November 6, 2026 (hotfix r27b, docs/changes/2026-11-06-r27b-load-texts-emails.md). Workers
// Observability, two hours: 165,000 invocations, 138,000 of them from no verified bot, led by "browsers" (Windows Chrome
// 150 to 154) from RapidSeedbox Ltd (21,000 invocations, 6,300 s of CPU, about a third of the Worker's time) and a
// residential proxy pool in 40 countries, each asking for the same long-tail place pages about 12 times an hour, over
// http:// and https:// alike. Their renders kept the database's 20 connections busy: the staff's Text button and the
// Admin pages timed out (504, React error 441). Search and AI engines are never touched here: a verified bot
// (Cloudflare's verifiedBotCategory) always passes, and so does every person on a residential or mobile network.
// No imports but page-cache.ts: it runs in the Worker entry and in Node for the unit test.

import { PLACE_PAGE, PROGRAMMATIC } from './page-cache.ts';

/** Hosting and proxy networks (Cloudflare's asOrganization) that no visitor browses from. Not the clouds the site's own
 *  checks and the search engines use (Google, Microsoft, Amazon, Apple), and not OVH (the database server is there). */
export const HOSTING_NETWORK = /RapidSeedbox|M247|Datacamp|Zenlayer|HostRoyale|Psychz|ColoCrossing|GTHost|Clouvider|Contabo|Hetzner|Choopa|Vultr|Leaseweb|Hostinger|Alibaba|Tencent|Huawei Cloud|DigitalOcean|Akamai Connected Cloud|Linode|Scaleway|Aeza|Stark Industries|FranTech|PacketHub|Tzulo|xTom|Kamatera|IPXO|HostPapa|Serverion|WorldStream|Hydra Communications|Cloud Innovation|Byteplus|Oracle Cloud/i;

export interface CfLike { asOrganization?: unknown; verifiedBotCategory?: unknown; botManagement?: { verifiedBot?: unknown } }

/** A crawler Cloudflare verified (Googlebot, Bingbot, GPTBot, ClaudeBot, Applebot and the others): never limited here. */
export function verifiedBot(cf: CfLike | undefined): boolean {
  return (typeof cf?.verifiedBotCategory === 'string' && cf.verifiedBotCategory !== '') || cf?.botManagement?.verifiedBot === true;
}

/** A public page that multiplies (place and term pages, the vehicle tree, for sale, the term trees). */
export function longTail(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  // r48: the tracker's pages are a handful of product pages people land on from ads and answers, never a tree that multiplies
  if (/^\/trackers(\/|$)/.test(p)) return false;
  return PLACE_PAGE.test(p) || PROGRAMMATIC.test(p);
}

/** r48 (the traffic drop, docs/changes/2026-11-20-r48-seo.md): a visit that follows a result of a search engine or an AI
 *  answer engine (its Referer) is a person we want on the page at once. Until now a first visit to a place or vehicle page
 *  got the "One moment" check page (200, noindex, a reload): a slower first paint for exactly the visitors search sends,
 *  and an empty page for the fetchers of answer engines that do not name themselves and keep no cookies. */
export const FROM_ENGINE = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:google\.[a-z]{2,3}(?:\.[a-z]{2})?|bing\.com|duckduckgo\.com|yahoo\.(?:com|ca|co\.[a-z]{2})|search\.brave\.com|ecosia\.org|startpage\.com|qwant\.com|kagi\.com|chatgpt\.com|chat\.openai\.com|perplexity\.ai|copilot\.microsoft\.com|claude\.ai|you\.com|meta\.ai)(?:[/:?#]|$)/i;
export const fromEngine = (referer: string | null | undefined): boolean => !!referer && referer.length < 2000 && FROM_ENGINE.test(referer);

/** The cookie a browser gets from the check page (and the site's own cookies, which only a browser that keeps cookies sends). */
export const CHECK_COOKIE = 'cc_h';
const SELF_AGENT = /bot\b|bot\/|crawler|spider|slurp|compatible;|-User\b|Fetcher|externalhit|WhatsApp|Slack|Discord|Telegram|LinkedIn|Google|Bing|Yahoo|Yandex|Baidu|Applebot|Mediapartners|CarmaCars|HeadlessChrome|Playwright|curl|wget|python|node|Go-http|okhttp|axios|undici/i;
/** True when the request carries a cookie of ours: the check page's, the geo notice's (every HTML page sets it) or a session. */
export function knownBrowser(cookie: string | null | undefined): boolean {
  return /(^|;\s*)(cc_h|cc_geo|cc-view-as)=|(^|;\s*)sb-[a-z0-9]+-auth-token/.test(cookie ?? '');
}

export type Guard = 'pass' | 'copy-only' | 'check';
/** 'copy-only': a page from a hosting network that is not a verified bot gets the page's kept copy (up to a week old) or
 *  429, never a render. */
/** 'check': an agent that says it is a browser, on a long-tail page, with none of our cookies: its kept copy, else a tiny
 *  page that sets a cookie and reloads (a person sees it for a moment, once), never a render. Scrapers that pose as
 *  browsers and keep no cookies (the residential proxy pool of November 6) stop there. Crawlers that name themselves,
 *  verified bots, scripts and the site's own checks are never asked. */
export function scraperGuard(method: string, pathname: string, cf: CfLike | undefined, ua?: string | null, cookie?: string | null, rsc = false, referer?: string | null): Guard {
  if (method !== 'GET' && method !== 'HEAD') return 'pass';
  if (!longTail(pathname) || verifiedBot(cf)) return 'pass';
  const org = typeof cf?.asOrganization === 'string' ? cf.asOrganization : '';
  if (org && HOSTING_NETWORK.test(org)) return 'copy-only';
  if (!ua || SELF_AGENT.test(ua) || !/Mozilla\//.test(ua) || rsc || knownBrowser(cookie) || fromEngine(referer)) return 'pass';
  return 'check';
}

/** The check page: sets the cookie for a day and reloads, once (REQ-1343: a browser whose cookie does not reach us looped); without JavaScript a link does the same after the cookie. */
export function checkPage(headers: Record<string, string> = {}): Response {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>CarmaCars</title><style>body{margin:0;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#f7f7f5;color:#1b1b1b}</style></head>'
    + '<body><main><p>One moment, loading the page.</p><noscript><p>Turn on JavaScript, or <a href="">open the page</a>.</p></noscript></main>'
    + `<script>document.cookie="${CHECK_COOKIE}=1; Path=/; Max-Age=86400; SameSite=Lax; Secure";var k="cc-check",seen=1;try{seen=Date.now()-(Number(sessionStorage.getItem(k))||0)<600000;sessionStorage.setItem(k,String(Date.now()))}catch(e){}if(document.cookie.indexOf("${CHECK_COOKIE}=")>-1&&!seen)location.reload();else document.querySelector("main p").innerHTML='Allow cookies for carmacars.ca, then <a href="">open the page</a>.'</script></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers } });
}

/** http:// on the site's own hosts: the https address (301), before anything renders; null otherwise. */
export function httpsRedirect(url: string): string | null {
  const u = new URL(url);
  if (u.protocol !== 'http:' || !/(^|\.)carmacars\.ca$/i.test(u.hostname)) return null;
  u.protocol = 'https:';
  return u.toString();
}

/** The answer when a page cannot be rendered for this requester now. */
export function tooMany(retryAfterS: number, headers: Record<string, string> = {}): Response {
  return new Response('Too many requests. Try again later.', { status: 429, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(retryAfterS), ...headers } });
}

// ------------------------------------------------------------------ cached-only mode (r27b, the owner: "this can't happen again")
// When the site cannot render (the database busy: answers 5xx or slower than 4 s), every Worker switches the long-tail
// pages to their kept copies for BUSY_MS: no render, no database query, until the server has room again. A Worker trips
// it after BUSY_TRIP failures within BUSY_WINDOW_MS (its own count); the flag is a time in the tag store, so it ends by
// itself. People and crawlers get the kept copy, or the busy page (503 with Retry-After, which search engines read as
// "come back later"); signed-in staff and the portals are never affected.
export const BUSY_KEY = 'carmacars/busy-until';
export const BUSY_MS = 10 * 60_000;
/** 1860: cached-only serving by usage. The tag store holds 1 while the month's Worker requests or CPU time are at the Program
 *  setting usage_cached_pct (70) of the allowance (the five-minute tick writes it from the database's answer, cron-gate.ts
 *  cached_only); the vehicle and SEO pages then come from the kept copy only. A page with no copy yet is rendered once (its
 *  copy then serves the rest), where busy mode answers 503: a search engine is never told to go away because of the bill. */
export const USAGE_CACHED_KEY = 'carmacars/usage-cached';
export type TailServing = 'render' | 'copy-or-busy' | 'copy-or-render';
/** How a long-tail page of a visitor without a session is served: busy mode (the database failing) wins over the usage line. */
export function tailServing(busy: boolean, usageCached: boolean, searchEngine = false): TailServing {
  // 2350: a verified search engine crawler (Googlebot, Bingbot) is never told to go away from a normal page: in busy mode
  // it gets the kept copy or a render, never the 503 busy page (Search Console listed hundreds of place pages as 5xx)
  return busy ? (searchEngine ? 'copy-or-render' : 'copy-or-busy') : usageCached ? 'copy-or-render' : 'render';
}

/** 2350: a crawler Cloudflare verified as a search engine (its verifiedBotCategory), not an AI or other bot. */
export function verifiedSearchEngine(cf: CfLike | undefined): boolean {
  return cf?.verifiedBotCategory === 'Search Engine Crawler';
}

// ------------------------------------------------------------------ the market (2350)
// The place pages keep to our market: the regions of the United States and Mexico are off (place_regions.is_enabled,
// migration 2350). A place slug ends with its region's code (gazetteer.ts: kingston-on, toddsville-ny, ...-cam), and no
// code of a US state or a Mexican state is a Canadian one, so while every region outside Canada is off (the tick's
// place_foreign flag) the Worker answers a term-and-place address of a US or Mexican place 404 before the app loads.
// The one-segment /car-rental/<slug> is left to the database (a landing page slug such as ...-near-me could end like one).
export const US_CODES = 'ny|mi|oh|pa|vt|nh|me|ma|ct|ri|nj|de|md|dc|va|wv|nc|sc|ga|fl|al|ms|tn|ky|in|il|wi|mn|ia|mo|ar|la|tx|ok|ks|ne|sd|nd|mt|wy|co|nm|az|ut|id|nv|ca|or|wa|ak|hi|pr|vi|gu|as|mp';
export const MX_CODES = 'agu|bcn|bcs|cam|chp|chh|coa|col|cmx|dur|gua|gro|hid|jal|mex|mic|mor|nay|nle|oax|pue|que|roo|slp|sin|son|tab|tam|tla|ver|yuc|zac';
const FOREIGN_PLACE = new RegExp(`^(?:/[a-z]{2,3})?/(?:car-rental|detailing|body-shop|buy)/([a-z0-9-]+)/[a-z0-9-]+-(?:${US_CODES}|${MX_CODES})/?$`);
/** The buying help terms (/buy/<term>/<place>); any other /buy/<a>/<b> is the vehicle tree (a make and a model). */
const SALE_TERM = /(sale|loan|financ|lease|leasing|credit|dealer|trade|sell|buy|used|owned|second-hand|cash-for|new-cars|certified|rent-to-own)/;
export const PLACE_FOREIGN_KEY = 'carmacars/place-foreign';
export function foreignPlacePage(pathname: string): boolean {
  const m = FOREIGN_PLACE.exec(pathname);
  if (!m) return false;
  return !/\/buy\//.test(pathname) || SALE_TERM.test(m[1]!);
}
/** The answer to a place page outside our market: 410 Gone (REQ-680, Dec 4: these pages are deleted, and Google drops a
 *  410 from its index sooner than a 404), kept a day by every cache. */
export function outOfMarket(headers: Record<string, string> = {}): Response {
  return new Response('Gone: CarmaCars serves Toronto and the Greater Toronto Area.', { status: 410, headers: {
    'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400', 'x-robots-tag': 'noindex', ...headers } });
}

// ------------------------------------------------------------------ the market by region (2402)
// Release 40 keeps the place pages to Ontario: every other province and territory is off too. The tick stores the regions
// that are on (app.place_market_mask: a bit for each Canadian province and territory in CA_CODES order, MARKET_US_BIT for
// any US state, MARKET_MX_BIT for any Mexican state), and the Worker answers a term-and-place address of a region that is
// off 404 before the app loads. The tag store reads 0 for a key never written, so the mask is stored plus one.
export const CA_CODES = ['on', 'qc', 'bc', 'ab', 'mb', 'sk', 'ns', 'nb', 'nl', 'pe', 'yt', 'nt', 'nu'] as const;
export const MARKET_US_BIT = 13;
export const MARKET_MX_BIT = 14;
export const PLACE_MARKET_KEY = 'carmacars/place-market';
/** Until the tick has written the mask: Ontario only (the market since release 40). */
export const MARKET_DEFAULT = 1;
const US_SET = new Set(US_CODES.split('|'));
// r50 hotfix 2: a place slug may end with a number after its region code when two places share a name (el-salto-mic-79245)
const REGION_PLACE = new RegExp(`^(?:/[a-z]{2,3})?/(?:car-rental|detailing|body-shop|buy)/([a-z0-9-]+)/[a-z0-9-]+-(${CA_CODES.join('|')}|${US_CODES}|${MX_CODES})(?:-\\d+)?/?$`);
/** r50 hotfix 2 (Nov 25: crawlers on /t/auto-detailing/nissan/rogue/2019/sv/hanover-junction-pa/white and the like): the
 *  place of a vehicle tree page, /cars, /buy or /t/<term> then make, model, year, trim, place and an optional colour. */
const VEHICLE_PLACE = new RegExp(`^(?:/[a-z]{2,3})?/(?:buy|t/[a-z0-9-]+)/[a-z0-9-]+/[a-z0-9-]+/(?:19|20)\\d\\d/[a-z0-9-]+/[a-z0-9-]+?-(${CA_CODES.join('|')}|${US_CODES}|${MX_CODES})(?:-\\d+)?(?:/[a-z0-9-]+)?/?$`);
/** The pages of a whole province, territory or country (no region code in the slug): /car-rental/quebec, the term pages
 *  in it (/detailing/<term>/quebec), and the countries (/car-rental/united-states). Ontario and Canada are not here: they
 *  stay on (Canada's page says we operate in Ontario). */
export const REGION_ROOTS: Record<string, number> = { quebec: 1, 'british-columbia': 2, alberta: 3, manitoba: 4, saskatchewan: 5, 'nova-scotia': 6,
  'new-brunswick-nouveau-brunswick': 7, 'new-brunswick': 7, 'newfoundland-and-labrador': 8, 'prince-edward-island': 9, yukon: 10, 'northwest-territories': 11, nunavut: 12,
  'united-states': MARKET_US_BIT, mexico: MARKET_MX_BIT };
const REGION_ROOT_PAGE = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/(?:car-rental\/([a-z0-9-]+)|(?:car-rental|detailing|body-shop|buy)\/([a-z0-9-]+)\/([a-z0-9-]+))\/?$/;
/** The market bit of a term-and-place address (its place slug ends with its region's code, or is a province, territory or
 *  country of REGION_ROOTS), or null for any other address. */
export function placeRegionBit(pathname: string): number | null {
  const r = REGION_ROOT_PAGE.exec(pathname);
  if (r) {
    const slug = r[1] ?? r[3]!;
    if (Object.prototype.hasOwnProperty.call(REGION_ROOTS, slug) && (!/\/buy\//.test(pathname) || SALE_TERM.test(r[2]!))) return REGION_ROOTS[slug]!;
  }
  const v = VEHICLE_PLACE.exec(pathname);
  const m = v ? null : REGION_PLACE.exec(pathname);
  if (!v && !m) return null;
  // /buy/<a>/<b> is the vehicle tree (a make and a model) unless <a> is a buying help term
  if (m && /\/buy\//.test(pathname) && !SALE_TERM.test(m[1]!)) return null;
  const code = v ? v[1]! : m![2]!;
  const ca = (CA_CODES as readonly string[]).indexOf(code);
  return ca >= 0 ? ca : US_SET.has(code) ? MARKET_US_BIT : MARKET_MX_BIT;
}
/** REQ-680 (5491): every place outside Ontario is deleted but the provinces, the USA and Mexico (their own pages, no
 *  region code in the slug). True for a term-and-place or vehicle-tree address of a place with another region's code:
 *  it answers 410 whatever the region switches say. */
export function deletedPlace(pathname: string): boolean {
  const r = REGION_ROOT_PAGE.exec(pathname);
  if (r && Object.prototype.hasOwnProperty.call(REGION_ROOTS, r[1] ?? r[3]!)) return false;
  const b = placeRegionBit(pathname);
  return b !== null && b !== 0;
}
/** The stored value of a mask (plus one: 0 is "never written"), and the mask a stored value stands for. */
export const marketStored = (mask: number) => mask + 1;
export const marketOf = (stored: number | null | undefined) => (stored && stored > 0 ? stored - 1 : MARKET_DEFAULT);
/** True when the address is a place page of a region that is off. */
export function offMarketPlace(pathname: string, mask: number): boolean {
  const b = placeRegionBit(pathname);
  return b !== null && (mask & (1 << b)) === 0;
}

// ------------------------------------------------------------------ model years (2402)
// Cars from vpage_min_year (Program setting, 2005) on: an older model year has no vehicle page in any tree. The tick stores
// the year; the Worker answers a year, trim, place or colour page of an older year 404 before the app loads.
export const VPAGE_MIN_YEAR_KEY = 'carmacars/vpage-min-year';
const VEHICLE_YEAR = /^(?:\/[a-z]{2,3})?\/(?:cars|buy|t\/[a-z0-9-]+)\/[a-z0-9-]+\/[a-z0-9-]+\/((?:19|20)\d\d)(?:\/|$)/;
/** The model year of a vehicle page address (/cars, /buy, /t/<term>, with a language), or null. */
export function vehiclePageYear(pathname: string): number | null {
  const m = VEHICLE_YEAR.exec(pathname);
  return m ? Number(m[1]) : null;
}
/** True when the address is a vehicle page of a model year below the oldest one with pages (0: not known yet, never). */
export function oldModelYear(pathname: string, minYear: number): boolean {
  const y = vehiclePageYear(pathname);
  return y !== null && minYear > 0 && y < minYear;
}
/** The answer to a vehicle page of an older model year: 410 Gone (REQ-678: no page below 2005 exists), kept a day. */
export function oldYearGone(headers: Record<string, string> = {}): Response {
  return new Response('Gone: CarmaCars has pages for newer model years.', { status: 410, headers: {
    'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400', 'x-robots-tag': 'noindex', ...headers } });
}
// ------------------------------------------------------------------ removed pages redirect (REQ-858)
// owner Dec 11: a removed, merged or cut page never just answers 410 or 404: it moves (one hop, permanent) to its closest
// live page, so its links and history count for that page. A deleted place's term page goes to the same term at its
// country or province ("coming soon" page); a vehicle page of a deleted place or an older model year goes to the model's
// renting page. With no live target (the region of the root is off, the term list not read yet) it stays 410.
const ROOT_OF_CODE: Record<string, string> = { qc: 'quebec', bc: 'british-columbia', ab: 'alberta', mb: 'manitoba', sk: 'saskatchewan', ns: 'nova-scotia',
  nb: 'new-brunswick-nouveau-brunswick', nl: 'newfoundland-and-labrador', pe: 'prince-edward-island', yt: 'yukon', nt: 'northwest-territories', nu: 'nunavut' };
const MX_SET = new Set(MX_CODES.split('|'));
/** The country or province page slug of a region code (Ontario has none: its places are live). */
export function rootOfCode(code: string): string | null {
  return US_SET.has(code) ? 'united-states' : MX_SET.has(code) ? 'mexico' : ROOT_OF_CODE[code] ?? null;
}
const VERTICAL_PATH: Record<string, string> = { rental: 'car-rental', sale: 'buy', detailing: 'detailing', bodyshop: 'body-shop' };
/** The live place terms as "<path>/<term>" ("detailing/ceramic-coating", "car-rental/car-rental") from the stored list of
 *  place sitemap files (sitemap_read('place_sitemap_files')). */
export function liveTermKeys(files: unknown): Set<string> | null {
  if (!Array.isArray(files) || !files.length) return null;
  const out = new Set<string>();
  for (const f of files as Array<{ vertical?: unknown; term?: unknown }>) {
    const p = VERTICAL_PATH[String(f?.vertical)];
    if (p && typeof f?.term === 'string') out.add(`${p}/${f.term}`);
  }
  return out.size ? out : null;
}
const LANG = '(\\/[a-z]{2,3}(?:-[a-z]{2,4})?)?';
const TERM_PLACE = new RegExp(`^${LANG}\\/(car-rental|detailing|body-shop|buy)\\/([a-z0-9-]+)\\/[a-z0-9-]+?-(${CA_CODES.join('|')}|${US_CODES}|${MX_CODES})(?:-\\d+)?\\/?$`);
const VEHICLE_MODEL = new RegExp(`^${LANG}\\/(?:cars|buy|t\\/[a-z0-9-]+)\\/([a-z0-9-]+)\\/([a-z0-9-]+)\\/(?:19|20)\\d\\d(?:\\/|$)`);
/** Where a removed page (deletedPlace, offMarketPlace or oldModelYear said so) moves, or null to keep the 410. */
export function removedPageTarget(pathname: string, liveTerms: Set<string> | null, mask: number): string | null {
  const v = VEHICLE_MODEL.exec(pathname);
  if (v) return `${v[1] ?? ''}/cars/${v[2]}/${v[3]}`;
  const m = TERM_PLACE.exec(pathname);
  if (!m || !liveTerms) return null;
  const [, lang = '', path, term, code] = m;
  const root = rootOfCode(code!);
  const bit = root ? REGION_ROOTS[root] : undefined;
  if (!root || bit === undefined || (mask & (1 << bit)) === 0) return null;
  if (liveTerms.has(`${path}/${term}`)) return `${lang}/${path}/${term}/${root}`;
  return path === 'car-rental' ? `${lang}/car-rental/${root}` : `${lang}/${path}`;
}
/** The one permanent hop to the closest live page, kept a day by every cache. */
export function movedTo(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 301, headers: { location, 'cache-control': 'public, max-age=86400', ...headers } });
}
// ------------------------------------------------------------------ sitemap focus (REQ-851)
// The sitemaps list the renting tree's level files only (src/features/seo/sitemap.ts). A vehicle sitemap file the focused
// index no longer lists (a place and colour file, the for-sale or a search term tree) answers 404 before any database
// read or a turn at the sitemap gate, so Google drops it; so does a place sitemap file the stored list does not name
// (a merged term, a range past the last place: BR-488, crawlers got 503 "Busy" on those while the gate was full).
export const SITEMAP_FOCUS = true;
export const unlistedVehicleFile = (file: string) => SITEMAP_FOCUS && /^(buy-|t-|tiers-)/.test(file);
/** The names of the listed place sitemap files ("bodyshop.car-inspection.1") from the stored list, or null. */
export function listedPlaceNames(files: unknown): Set<string> | null {
  if (!Array.isArray(files) || !files.length) return null;
  const out = new Set((files as Array<{ file?: unknown }>).map((f) => f?.file).filter((f): f is string => typeof f === 'string'));
  return out.size ? out : null;
}
/** True when a sitemap file address is one the index no longer lists (answer 404 at once). */
export function unlistedSitemap(pathname: string, placeNames: Set<string> | null): boolean {
  const v = /^\/sitemap-vehicles-([a-z0-9-]{1,120})\.xml$/.exec(pathname);
  if (v) return unlistedVehicleFile(v[1]!);
  const p = /^\/sitemap-places-([a-z0-9.-]{1,160})\.xml$/.exec(pathname);
  return !!p && !!placeNames && !placeNames.has(p[1]!);
}
export const BUSY_TRIP = 5;
export const BUSY_WINDOW_MS = 60_000;

/** One isolate's count of failed renders; true when this failure should switch cached-only mode on. */
export class BusyMeter {
  private fails: number[] = [];
  private tripped = 0;
  failed(now: number): boolean {
    this.fails = this.fails.filter((t) => now - t < BUSY_WINDOW_MS);
    this.fails.push(now);
    if (this.fails.length < BUSY_TRIP || now - this.tripped < BUSY_WINDOW_MS) return false;
    this.tripped = now;
    return true;
  }
}
/** Whether an answer counts as a failed render: a 5xx, or the kept copy or busy page served because the site was slow or failing. */
export function renderFailed(status: number, staleHeader: string | null): boolean {
  return status >= 500 || /^(busy|slow|error)/.test(staleHeader ?? '');
}
