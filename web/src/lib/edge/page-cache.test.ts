// The edge copy of the public pages and the cron tick's question (src/lib/edge/page-cache.ts, cron-gate.ts).
//   node --test --experimental-strip-types src/lib/edge/page-cache.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EDGE_GEN_KEY, STORE_MARGIN_MS, bumpGeneration, deploymentOf, edgeKeep, edgeKey as keyOf, edgeMatch, edgeTtl, gatedSitemap, isProbe, keptCopyFresh, keptSitemap, readGeneration, readyRefreshMs, readyTtl, sitemapCopyFresh, SITEMAP_TTL_S, tagsTouchPublic } from './page-cache.ts';
import { jobsToRun } from './cron-gate.ts';

const req = (url: string, h: Record<string, string> = {}, method = 'GET') => ({ method, url, headers: new Headers(h) });
const edgeKey = (r: ReturnType<typeof req>) => keyOf(r, 'v1');

test('only plain public GETs (and cached RSC answers by their segment) have a key', () => {
  assert.equal(edgeKey(req('https://carmacars.ca/cars/porsche-911')), 'https://edge.cache/v1/carmacars.ca/cars/porsche-911');
  assert.equal(edgeKey(req('https://carmacars.ca/cars/porsche-911/')), 'https://edge.cache/v1/carmacars.ca/cars/porsche-911');
  assert.equal(edgeKey(req('https://carmacars.ca/')), 'https://edge.cache/v1/carmacars.ca/');
  assert.equal(edgeKey(req('https://carmacars.ca/sitemap-cars.xml')), 'https://edge.cache/v1/carmacars.ca/sitemap-cars.xml');
  for (const u of ['/admin', '/admin/audit', '/account/bookings/1', '/owner', '/staff', '/staff-restore', '/suspended-pay', '/api/health', '/staff/field', '/investor', '/files/x/y', '/_next/static/a.js', '/two-step', '/sign/driver/t'])
    assert.equal(edgeKey(req('https://carmacars.ca' + u)), null, u);
  assert.equal(edgeKey(req('https://carmacars.ca/cars', {}, 'POST')), null);
  assert.equal(edgeKey(req('https://carmacars.ca/cars', {}, 'HEAD')), null);
  assert.equal(edgeKey(req('https://carmacars.ca/cars?from=2026-11-01')), null, 'a query string goes to the app');
  assert.equal(edgeKey(req('https://carmacars.ca/cars?_rsc=abc')), null, '_rsc without the rsc header');
  assert.equal(edgeKey(req('https://carmacars.ca/cars', { 'next-action': 'x' })), null);
  assert.equal(edgeKey(req('https://carmacars.ca/cars', { 'x-prerender-revalidate': 'x' })), null);
  assert.equal(edgeKey(req('https://carmacars.ca/cars', { cookie: 'a=1; __prerender_bypass=1' })), null);
  assert.equal(edgeKey(req('https://carmacars.ca/cars?_rsc=abc', { rsc: '1' })), 'https://edge.cache/v1/carmacars.ca/cars?rsc=1&seg=');
  assert.equal(edgeKey(req('https://carmacars.ca/cars?_rsc=def', { rsc: '1', 'next-router-segment-prefetch': '/_tree', 'next-router-state-tree': '%5B%5D' })),
    'https://edge.cache/v1/carmacars.ca/cars?rsc=1&seg=%2F_tree');
  // a signed-in visitor gets the same public page (OpenNext serves the page cache whatever the cookies)
  assert.equal(edgeKey(req('https://carmacars.ca/cars', { cookie: 'sb-x-auth-token=abc' })), 'https://edge.cache/v1/carmacars.ca/cars');
});

test('a copy belongs to one deployment', () => {
  assert.equal(keyOf(req('https://carmacars.ca/cars'), 'a1b2'), 'https://edge.cache/a1b2/carmacars.ca/cars');
  assert.notEqual(keyOf(req('https://carmacars.ca/cars'), 'a1b2'), keyOf(req('https://carmacars.ca/cars'), 'c3d4'));
  assert.equal(deploymentOf({ CF_VERSION_METADATA: { id: 'ver-1', tag: '' } }), 'ver-1');
  assert.equal(deploymentOf({}), null, 'without the version id no copy is used');
  assert.equal(deploymentOf({ CF_VERSION_METADATA: { id: '' } }), null);
});

test('only a page cache HIT (or a sitemap) is kept, for the time OpenNext calls it fresh, at most a day', () => {
  const h = (o: Record<string, string>) => new Headers(o);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=2768, stale-while-revalidate=2592000' })), 2768);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=31536000, stale-while-revalidate=2592000' })), 86400);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=5, stale-while-revalidate=2592000' })), 0, 'about to go stale');
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'STALE', 'cache-control': 's-maxage=1, stale-while-revalidate=2592000' })), 0);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'MISS', 'cache-control': 's-maxage=3600' })), 0);
  assert.equal(edgeTtl('/cars', 200, h({ 'cache-control': 's-maxage=3600' })), 0, 'a render, not a cache answer');
  assert.equal(edgeTtl('/cars', 404, h({ 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=3600' })), 0);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=3600', 'set-cookie': 'a=1' })), 0);
  assert.equal(edgeTtl('/cars', 200, h({ 'x-opennext-cache': 'HIT', 'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate' })), 0);
  assert.equal(edgeTtl('/sitemap.xml', 200, h({ 'cache-control': 'public, max-age=0, s-maxage=3600' })), 3600);
  assert.equal(edgeTtl('/robots.txt', 200, h({ 'cache-control': 'public, max-age=0, s-maxage=3600' })), 3600);
  assert.equal(edgeTtl('/sitemap.xml', 500, h({ 'cache-control': 'public, max-age=0, s-maxage=3600' })), 0);
  // 0124: the sitemaps at the site's root are kept too (the old addresses only redirect)
  for (const p of ['/sitemap-index-2.xml', '/sitemap-priority-1.xml', '/sitemap-vehicles-t-car-hire-toyota-years.xml', '/sitemap-places-rental.car-rental.12.xml'])
    assert.equal(edgeTtl(p, 200, h({ 'cache-control': 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400' })), 21600, p);
  assert.equal(edgeTtl('/sitemap-index/2.xml', 301, h({ 'cache-control': 'public, max-age=86400' })), 0);
});

test('a rebuild of a public page moves the generation; a portal rebuild does not', () => {
  assert.equal(tagsTouchPublic(['_N_T_/layout']), true);
  assert.equal(tagsTouchPublic(['_N_T_/cars/porsche-911']), true);
  assert.equal(tagsTouchPublic([{ tag: '_N_T_/cars/[slug]/page' }]), true);
  assert.equal(tagsTouchPublic(['_N_T_/']), true);
  assert.equal(tagsTouchPublic(['custom-tag']), true);
  assert.equal(tagsTouchPublic(['_N_T_/admin/settings/layout', '_N_T_/account/notifications', '_N_T_/owner', '_N_T_/va/addons']), false);
  assert.equal(tagsTouchPublic(['_N_T_/admin/settings/site', '_N_T_/sitemap.xml']), true);
});

function fakeCache() {
  const m = new Map<string, Response>();
  return { m, cache: async () => ({ match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => { m.set(k, new Response(await r.arrayBuffer(), r)); } }) };
}
function fakeKv(init?: string) {
  const m = new Map<string, string>(init ? [[EDGE_GEN_KEY, init]] : []);
  return { m, kv: { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } } };
}
const page = (body = '<html>car</html>') => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=2000, stale-while-revalidate=2592000', etag: '"e"', vary: 'RSC, Next-Url' } });

test('kept, served again with the original headers, and not after a rebuild', async () => {
  const c = fakeCache(); const k = fakeKv(); let now = 1_000_000_000;
  const waits: Promise<unknown>[] = [];
  const d = { cache: c.cache, env: { NEXT_TAG_CACHE_KV: k.kv }, now: () => now, waitUntil: (p: Promise<unknown>) => { waits.push(p); } };
  const key = 'https://edge.cache/v1/carmacars.ca/cars/porsche-911';
  assert.equal(await edgeMatch(key, d), null);
  const out = edgeKeep(key, '/cars/porsche-911', page(), d);
  assert.equal(await out.text(), '<html>car</html>', 'the visitor still gets the body');
  await Promise.all(waits);
  const stored = c.m.get(key)!;
  assert.equal(stored.headers.get('cache-control'), 'public, max-age=2000');
  assert.equal(stored.headers.get('x-edge-stored'), String(now - STORE_MARGIN_MS));
  assert.equal(stored.headers.get('vary'), null, 'the stored copy has no Vary');
  const hit = await edgeMatch(key, d);
  assert.ok(hit);
  assert.equal(await hit!.text(), '<html>car</html>');
  assert.equal(hit!.headers.get('cache-control'), 's-maxage=2000, stale-while-revalidate=2592000', 'the original cache-control');
  assert.equal(hit!.headers.get('x-edge-cache'), 'HIT');
  assert.equal(hit!.headers.get('x-opennext-cache'), 'HIT');
  assert.equal(hit!.headers.get('x-edge-stored'), null);
  assert.equal(hit!.headers.get('vary'), 'RSC, Next-Url', 'the browser gets the Vary back');
  // a rebuild a moment ago (inside the tag store's minute): not served
  now += 10_000;
  await bumpGeneration(d.env, now - 5_000);
  assert.equal(await edgeMatch(key, d), null);
  // kept again after it: served
  edgeKeep(key, '/cars/porsche-911', page('<html>new</html>'), { ...d, now: () => now + STORE_MARGIN_MS + 1 });
  await Promise.all(waits);
  assert.equal(await (await edgeMatch(key, d))!.text(), '<html>new</html>');
});

test('a render, a STALE answer or Set-Cookie is not kept; an unreadable generation serves nothing', async () => {
  const c = fakeCache(); const waits: Promise<unknown>[] = [];
  const d = { cache: c.cache, env: { NEXT_TAG_CACHE_KV: fakeKv().kv }, waitUntil: (p: Promise<unknown>) => { waits.push(p); } };
  edgeKeep('k1', '/cars', new Response('x', { headers: { 'cache-control': 's-maxage=3600' } }), d);
  edgeKeep('k2', '/cars', new Response('x', { headers: { 'x-opennext-cache': 'STALE', 'cache-control': 's-maxage=1' } }), d);
  edgeKeep('k3', '/cars', new Response('x', { headers: { 'x-opennext-cache': 'HIT', 'cache-control': 's-maxage=3600', 'set-cookie': 'a=b' } }), d);
  await Promise.all(waits);
  assert.equal(c.m.size, 0);
  edgeKeep('k4', '/cars', page(), d); await Promise.all(waits);
  const broken = { ...d, env: { NEXT_TAG_CACHE_KV: { get: async () => { throw new Error('kv down'); }, put: async () => {} } } };
  assert.equal(await edgeMatch('k4', broken), null);
  assert.ok(await edgeMatch('k4', { ...d, env: {} }), 'no tag store (pages served as built): served');
});

test('the generation in D1 when there is no KV', async () => {
  const rows = new Map<string, number>(); let created = false;
  const db = { prepare: (q: string) => {
    const run = async (...v: unknown[]) => { if (/CREATE TABLE/.test(q)) created = true; else if (/INSERT/.test(q)) rows.set(String(v[0]), Number(v[1])); return {}; };
    const first = async (...v: unknown[]) => { if (!created) throw new Error('D1_ERROR: no such table: edge_generation'); return rows.has(String(v[0])) ? { v: rows.get(String(v[0])) } : null; };
    return { bind: (...v: unknown[]) => ({ run: () => run(...v), first: () => first(...v) }), run: () => run(), first: () => first() };
  } };
  assert.equal(await readGeneration({ NEXT_TAG_CACHE_D1: db }), 0, 'before the first bump');
  await bumpGeneration({ NEXT_TAG_CACHE_D1: db }, 123);
  assert.equal(await readGeneration({ NEXT_TAG_CACHE_D1: db }), 123);
});

test('scanners are answered without the app; real pages are not', () => {
  for (const p of ['/wp-login.php', '/wp-admin/setup-config.php', '/.env', '/.git/config', '/xmlrpc.php', '/index.php', '/cgi-bin/x', '/backup.sql', '/a/b.aspx', '/vendor/phpunit/x'])
    assert.equal(isProbe(p), true, p);
  for (const p of ['/', '/cars', '/cars/porsche-911', '/sitemap.xml', '/robots.txt', '/.well-known/security.txt', '/guides/environment', '/rent/php-car'])
    assert.equal(isProbe(p), false, p);
});

test('cron tick: asks the database once; runs everything when it cannot tell', async () => {
  const env = { DATA_BACKEND: 'supabase', NEXT_PUBLIC_SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
  const calls: string[] = [];
  const f = (body: string, status = 200) => (async (url: string | URL | Request, init?: RequestInit) => { calls.push(String(url) + ' ' + (init?.headers as Record<string, string>).authorization); return new Response(body, { status }); }) as typeof fetch;
  assert.deepEqual(await jobsToRun(env, f('{"listing":false,"seo":false,"pdf":false,"phone":false,"agreements":false}')), { listing: false, seo: false, pdf: false, phone: false, turo: false, agreements: false, reviews: false, crm: false, deposits: true, ads: false, interviews: false, car_values: false, cpu_guard: false, cached_only: false, search_core: false, place_foreign: false, checked: true });
  assert.equal(calls[0], 'https://p.supabase.co/rest/v1/rpc/server_jobs_due Bearer svc');
  assert.equal((await jobsToRun(env, f('{"reviews":true}'))).reviews, true, 'the Google reviews sync only when the database says it is due (0146)');
  // 0147: a partner CRM link due
  assert.equal((await jobsToRun(env, f('{"listing":false,"seo":false,"pdf":false,"phone":false,"crm":true}'))).crm, true);
  // 0155: the deposit guard runs unless the database says nothing is due (money: in doubt, it runs)
  assert.equal((await jobsToRun(env, f('{"deposits":false}'))).deposits, false);
  // 0167: the ads job only when the database says so
  assert.equal((await jobsToRun(env, f('{"ads":true}'))).ads, true);
  assert.deepEqual(await jobsToRun(env, f('{"listing":true,"seo":false}')), { listing: true, seo: false, pdf: true, phone: true, turo: false, agreements: true, reviews: false, crm: false, deposits: true, ads: false, interviews: false, car_values: false, cpu_guard: false, cached_only: false, search_core: false, place_foreign: false, checked: true });
  // 2350: the market flag: a region outside Canada on
  assert.equal((await jobsToRun(env, f('{"place_foreign":true}'))).place_foreign, true);
  // 2402: the regions that are on and the oldest model year, for the edge 404s; absent or malformed, left out
  const mk = await jobsToRun(env, f('{"place_market":1,"vpage_min_year":2005}'));
  assert.equal(mk.place_market, 1);
  assert.equal(mk.vpage_min_year, 2005);
  assert.equal((await jobsToRun(env, f('{"place_market":0}'))).place_market, 0, 'every region off is a mask too');
  const bad = await jobsToRun(env, f('{"place_market":"x","vpage_min_year":-1}'));
  assert.equal('place_market' in bad || 'vpage_min_year' in bad, false);
  assert.deepEqual(await jobsToRun(env, f('{"message":"function not found"}', 404)), { listing: true, seo: true, pdf: true, phone: true, turo: true, agreements: true, reviews: false, crm: true, deposits: true, ads: false, interviews: true, checked: false });
  assert.deepEqual(await jobsToRun(env, (async () => { throw new TypeError('fetch failed'); }) as typeof fetch), { listing: true, seo: true, pdf: true, phone: true, turo: true, agreements: true, reviews: false, crm: true, deposits: true, ads: false, interviews: true, checked: false });
  assert.deepEqual(await jobsToRun({ ...env, SUPABASE_SERVICE_ROLE_KEY: undefined }, f('{}')), { listing: true, seo: true, pdf: true, phone: true, turo: true, agreements: true, reviews: false, crm: true, deposits: true, ads: false, interviews: true, checked: false });
  assert.deepEqual(await jobsToRun({ ...env, DATA_BACKEND: 'local' }, f('{}')), { listing: true, seo: true, pdf: true, phone: true, turo: true, agreements: true, reviews: false, crm: true, deposits: true, ads: false, interviews: true, checked: false });
  // 0380: the AI interviews job only when the database says something waits
  assert.equal((await jobsToRun(env, f('{"interviews":true}'))).interviews, true);
  assert.equal((await jobsToRun(env, f('{}'))).interviews, false);
  // R23: the CPU guard flag only when the database says so
  assert.equal((await jobsToRun(env, f('{"cpu_guard":true}'))).cpu_guard, true);
  assert.equal((await jobsToRun(env, f('{"cached_only":true}'))).cached_only, true);
  assert.equal((await jobsToRun(env, f('{"search_scope":"core"}'))).search_core, true);
  // r37 (2303): the Google Meet job only when a call waits for its event
  assert.equal((await jobsToRun(env, f('{"meet":true}'))).meet, true);
  assert.equal((await jobsToRun(env, f('{}'))).meet, undefined);
});

test('the fleet signature changes when a car is published, taken off, deleted or its slug or model page changes', async () => {
  const { signatureOf, fleetSignature } = await import('./fleet-sig.ts');
  const a = [{ slug: 'toyota-corolla', model_hub_path: '/rent/toyota-corolla' }, { slug: 'honda-civic', model_hub_path: '/rent/honda-civic' }];
  const base = signatureOf(a);
  assert.equal(signatureOf([...a].reverse()), base, 'order does not matter');
  assert.notEqual(signatureOf([...a, { slug: '2022-toyota-corolla-grey', model_hub_path: '/rent/toyota-corolla' }]), base, 'published');
  assert.notEqual(signatureOf(a.slice(1)), base, 'taken off or deleted');
  assert.notEqual(signatureOf([{ ...a[0]!, slug: '2023-toyota-corolla-white' }, a[1]!]), base, 'slug changed');
  assert.notEqual(signatureOf([{ ...a[0]!, model_hub_path: '/rent/toyota' }, a[1]!]), base, 'model page changed');
  assert.notEqual(signatureOf([]), 0, 'never 0 (0 means none kept)');
  const env = { DATA_BACKEND: 'supabase', NEXT_PUBLIC_SUPABASE_URL: 'https://p.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' };
  let called = '';
  const f = (async (u: string | URL | Request, init?: RequestInit) => { called = `${String(u)} ${String(init?.body)}`; return new Response(JSON.stringify(a)); }) as typeof fetch;
  assert.equal(await fleetSignature(env, f), base);
  assert.equal(called, 'https://p.supabase.co/rest/v1/rpc/fleet {"p_filters":{}}');
  assert.equal(await fleetSignature(env, (async () => new Response('x', { status: 503 })) as typeof fetch), null);
  assert.equal(await fleetSignature({ ...env, DATA_BACKEND: 'local' }, f), null);
});

test('numbers in the tag store: the fleet signature beside the generation', async () => {
  const { readNumber, writeNumber } = await import('./page-cache.ts');
  const m = new Map<string, string>();
  const env = { NEXT_TAG_CACHE_KV: { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } } };
  assert.equal(await readNumber(env, 'carmacars/fleet-sig'), 0);
  await writeNumber(env, 'carmacars/fleet-sig', 123456);
  assert.equal(await readNumber(env, 'carmacars/fleet-sig'), 123456);
  assert.equal(await readNumber(env, EDGE_GEN_KEY), 0, 'the generation is a different key');
});

test('the programmatic vehicle pages: no ISR entry, kept at the edge for 6 hours whatever Next.js says, public for crawlers', async () => {
  const { PROGRAMMATIC, PROGRAMMATIC_TTL_S } = await import('./page-cache.ts');
  const h = (o: Record<string, string>) => new Headers(o);
  for (const p of ['/cars/volkswagen/jetta', '/cars/volkswagen/jetta/2020/sportline/port-credit/black', '/buy/volkswagen', '/t/car-hire/volkswagen/jetta/2020/sportline/streetsville'])
    assert.ok(PROGRAMMATIC.test(p), p);
  for (const p of ['/makes', '/places', '/places/3']) assert.ok(PROGRAMMATIC.test(p), p);
  // r37 (2302): the language versions of the vehicle and per-car service pages
  for (const p of ['/fr/cars/volkswagen/jetta/2020/sportline', '/fr/cars/volkswagen/jetta/2020/sportline/toronto/grey', '/pa/t/car-detailing/volkswagen/jetta/2020/sportline']) assert.ok(PROGRAMMATIC.test(p), p);
  // release 36: the new page families and the language versions
  for (const p of ['/events', '/events/tiff', '/airport-car-rental/yyz', '/rent-vs-own/toyota/camry/2022/mississauga', '/trackers', '/trackers/kill-switch-for-car', '/trackers/install/mississauga', '/fr', '/fr/car-rental/mississauga', '/pa/events/tiff'])
    assert.ok(PROGRAMMATIC.test(p), p);
  for (const p of ['/xx/car-rental/a', '/fr/admin/x', '/events/a/b']) assert.ok(!PROGRAMMATIC.test(p), p);
  for (const p of ['/cars', '/cars/porsche-911', '/buy', '/t', '/admin/x']) assert.ok(!PROGRAMMATIC.test(p), p);
  // REQ-931: a term's list of makes is a long-tail page too (kept copy, render gate), as /buy/<make> is
  assert.ok(PROGRAMMATIC.test('/t/car-hire'));
  assert.equal(edgeTtl('/cars/volkswagen/jetta/2020', 200, h({ 'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate' })), PROGRAMMATIC_TTL_S);
  assert.equal(edgeTtl('/buy/volkswagen', 200, h({ 'cache-control': 'private, no-store', 'set-cookie': 'a=1' })), 0);
  assert.equal(edgeTtl('/t/car-hire/volkswagen', 404, h({})), 0);
});

test('place pages (0095): rendered on demand, kept in the edge copy only, a short public browser cache', async () => {
  const html = (x: Record<string, string> = {}) => new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate', ...x });
  for (const p of ['/car-rental/port-credit-mississauga-on', '/car-rental/suv-rental/gta', '/buy/used-cars/buffalo-ny', '/detailing/ceramic-coating/toronto', '/body-shop/collision-repair/oakville']) {
    assert.equal(edgeTtl(p, 200, html()), 86400, p);
  }
  assert.equal(edgeTtl('/car-rental/suv-rental/gta', 404, html()), 0);
  assert.equal(edgeTtl('/car-rental/suv-rental/gta', 200, html({ 'set-cookie': 'a=b' })), 0);
  assert.equal(edgeTtl('/cars/x', 200, html()), 0, 'other dynamic pages are not kept');
  const puts: Array<[string, Response]> = [];
  const res = edgeKeep('k', '/car-rental/suv-rental/gta', new Response('<html></html>', { headers: html() }), { cache: async () => ({ match: async () => undefined, put: async (k: string, r: Response) => { puts.push([k, r]); } }), env: {}, waitUntil: (p) => { void p; } });
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(puts.length, 1);
  assert.equal(puts[0]![1].headers.get('cache-control'), 'public, max-age=86400');
});

test('r50 hotfix 2 (dbbusy): on the server a long-tail page answers from a copy this build kept, within the Worker edge time', () => {
  const start = 1_000_000, hour = 3_600_000;
  // a place page and a programmatic page, kept after this process started: fresh for a day
  assert.equal(keptCopyFresh('/car-rental/suv/toronto-on', start + 1, start, start + hour), true);
  assert.equal(keptCopyFresh('/t/car-dealership/toyota/corolla/2020/le/acton-on', start + 1, start, start + 23 * hour), true);
  assert.equal(keptCopyFresh('/t/car-dealership/toyota/corolla/2020/le/acton-on', start + 1, start, start + 25 * hour), false);
  // a copy from before this process (an earlier build's script files) never answers as fresh
  assert.equal(keptCopyFresh('/car-rental/suv/toronto-on', start - 1, start, start + 60_000), false);
  // REQ-318: the pages most visits start on answer from a copy of the last minute (the server renders them again every 30 s)
  for (const p of ['/', '/cars', '/book']) {
    assert.equal(keptCopyFresh(p, start + 1, start, start + 60_000), true, p);
    assert.equal(keptCopyFresh(p, start + 1, start, start + 61_000), false, p);
    assert.equal(keptCopyFresh(p, start - 1, start, start + 1_000), false, p);
  }
  // a copy asked for before a public page changed (an Admin saved a setting, a price, a listing) no longer answers; one from after does
  assert.equal(keptCopyFresh('/', start + 5, start, start + 100, start + 5), false);
  assert.equal(keptCopyFresh('/', start + 6, start, start + 100, start + 5), true);
  // the fixed pages: ten minutes, and never a copy from before a change
  assert.equal(keptCopyFresh('/about', start + 1, start, start + 600_000), true);
  assert.equal(keptCopyFresh('/about', start + 1, start, start + 601_000), false);
  assert.equal(keptCopyFresh('/about', start + 5, start, start + 100, start + 5), false);
  assert.equal(readyRefreshMs('/about', 599_000), 0);
  assert.equal(readyRefreshMs('/about', 601_000), 60_000);
  assert.equal(readyTtl('/sign-in'), 0);
  // a car's page: half an hour, never from before a change (a price, a photo, a car taken off)
  assert.equal(keptCopyFresh('/cars/honda-civic', start + 1, start, start + 1_800_000), true);
  assert.equal(keptCopyFresh('/cars/honda-civic', start + 1, start, start + 1_801_002), false);
  assert.equal(keptCopyFresh('/cars/honda-civic', start + 5, start, start + 100, start + 5), false);
  assert.equal(readyRefreshMs('/cars/honda-civic', 1_801_000), 60_000);
  // sign-in is never from a copy while the app answers
  for (const p of ['/sign-in', '/gift-cards']) assert.equal(keptCopyFresh(p, start + 1, start, start + 60_000), false, p);
});

test('REQ-561: sitemap files are kept 6 hours by this process; robots.txt and pages are not', () => {
  const start = 1_000_000, hour = 3_600_000;
  // REQ-1422: made in memory, about a hundred thousand of them: never kept
  for (const p of ['/sitemap-vehicles-t-wax-tiers-1873.xml', '/sitemap-vehicles-tiers-601.xml', '/sitemap-vehicles-own-3.xml']) assert.deepEqual([keptSitemap(p), gatedSitemap(p)], [false, true], p);
  assert.equal(gatedSitemap('/robots.txt'), false);
  assert.equal(keptSitemap('/sitemap-vehicles-toyota-years.xml'), true);
  assert.equal(keptSitemap('/sitemap-places-on-2.xml'), true);
  assert.equal(keptSitemap('/sitemap.xml'), true);
  assert.equal(keptSitemap('/robots.txt'), false);
  assert.equal(keptSitemap('/car-rental/suv/toronto-on'), false);
  assert.equal(sitemapCopyFresh('/sitemap-vehicles-toyota-years.xml', start + 1, start, start + 5 * hour), true);
  assert.equal(sitemapCopyFresh('/sitemap-vehicles-toyota-years.xml', start + 1, start, start + 1 + SITEMAP_TTL_S * 1000), false);
  assert.equal(sitemapCopyFresh('/sitemap-vehicles-toyota-years.xml', start - 1, start, start + hour), false, 'a copy from an earlier process');
  assert.equal(sitemapCopyFresh('/robots.txt', start + 1, start, start + hour), false);
});
