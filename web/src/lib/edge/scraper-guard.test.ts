import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPage, httpsRedirect, knownBrowser, longTail, scraperGuard, tooMany, verifiedBot } from './scraper-guard.ts';

const place = '/car-rental/cars-for-hire/valle-el-coriejo-mex';
test('a hosting network gets only kept copies of the long-tail pages; people and verified bots always pass', () => {
  assert.equal(scraperGuard('GET', place, { asOrganization: 'RapidSeedbox Ltd' }), 'copy-only');
  assert.equal(scraperGuard('GET', '/buy/cars-for-sale/rancho-el-fresno-gua', { asOrganization: 'Hetzner Online GmbH' }), 'copy-only');
  assert.equal(scraperGuard('GET', place, { asOrganization: 'RapidSeedbox Ltd', verifiedBotCategory: 'AI Crawler' }), 'pass', 'a verified bot');
  assert.equal(scraperGuard('GET', place, { asOrganization: 'Google LLC', verifiedBotCategory: 'Search Engine Crawler' }), 'pass');
  for (const org of ['Rogers Communications Canada Inc.', 'Bell Canada', 'Virgin Media Limited', 'Microsoft Corporation', 'OVH SAS', 'Apple Inc.', 'Anthropic, PBC', 'Amazon.com, Inc.']) {
    assert.equal(scraperGuard('GET', place, { asOrganization: org }), 'pass', org);
  }
  assert.equal(scraperGuard('GET', '/', { asOrganization: 'RapidSeedbox Ltd' }), 'pass', 'not a long-tail page');
  assert.equal(scraperGuard('GET', '/cars', { asOrganization: 'RapidSeedbox Ltd' }), 'pass');
  assert.equal(scraperGuard('POST', place, { asOrganization: 'RapidSeedbox Ltd' }), 'pass');
  assert.equal(scraperGuard('GET', place, undefined), 'pass');
  assert.ok(longTail('/cars/bmw/x5/2021/xdrive40i/black') && longTail('/detailing/hand-car-wash/la-providencia-tenancingo-mex') && !longTail('/guides/winter-tires'));
  assert.ok(verifiedBot({ botManagement: { verifiedBot: true } }) && !verifiedBot({ verifiedBotCategory: '' }));
});

test('http on the site\'s hosts redirects to https; other hosts and https do not', () => {
  assert.equal(httpsRedirect('http://carmacars.ca/car-rental/x/y?a=1'), 'https://carmacars.ca/car-rental/x/y?a=1');
  assert.equal(httpsRedirect('http://www.carmacars.ca/'), 'https://www.carmacars.ca/');
  assert.equal(httpsRedirect('https://carmacars.ca/'), null);
  assert.equal(httpsRedirect('http://localhost:3000/'), null);
  assert.equal(httpsRedirect('http://carmacars.ca.example.test/'), null);
});

test('429 with Retry-After, never cached', () => {
  const r = tooMany(3600);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '3600');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('a browser-looking agent without our cookies is checked on long-tail pages; crawlers, scripts and known browsers are not', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36';
  const isp = { asOrganization: 'Virgin Media Limited' };
  assert.equal(scraperGuard('GET', place, isp, chrome, null), 'check');
  assert.equal(scraperGuard('GET', place, isp, chrome, 'cc_geo=CA-ON'), 'pass', 'a browser that keeps our cookies');
  assert.equal(scraperGuard('GET', place, isp, chrome, 'cc_h=1'), 'pass');
  assert.equal(scraperGuard('GET', place, isp, chrome, null, true), 'pass', 'the router');
  assert.equal(scraperGuard('GET', place, { ...isp, verifiedBotCategory: 'AI Search' }, chrome, null), 'pass');
  for (const ua of ['Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'Mozilla/5.0 (compatible; Claude-User/1.0)', 'curl/8.5.0', 'CarmaCars warm-up (cron)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0 Safari/537.36', '']) assert.equal(scraperGuard('GET', place, isp, ua, null), 'pass', ua);
  // r48: a person who follows a search or an AI answer result is never shown the check page; any other referrer still is
  for (const ref of ['https://www.google.com/', 'https://www.google.ca/search?q=car+rental', 'https://www.bing.com/search?q=x', 'https://duckduckgo.com/', 'https://chatgpt.com/', 'https://www.perplexity.ai/search/abc', 'https://gemini.google.com/app', 'https://copilot.microsoft.com/'])
    assert.equal(scraperGuard('GET', place, isp, chrome, null, false, ref), 'pass', ref);
  for (const ref of ['https://example.com/', 'https://google.com.evil.example/', 'https://notgoogle.com/', '', null])
    assert.equal(scraperGuard('GET', place, isp, chrome, null, false, ref), 'check', String(ref));
  assert.equal(scraperGuard('GET', place, { asOrganization: 'RapidSeedbox Ltd' }, chrome, null, false, 'https://www.google.com/'), 'copy-only', 'a hosting network is not let through by a referrer');
  assert.equal(scraperGuard('GET', '/trackers', isp, chrome, null), 'pass', 'the tracker pages are product pages, never checked');
  assert.equal(scraperGuard('GET', '/trackers/install/mississauga', isp, chrome, null), 'pass');
  assert.equal(scraperGuard('GET', '/', isp, chrome, null), 'pass', 'home is never checked');
  assert.equal(scraperGuard('GET', '/cars/bmw', isp, chrome, null), 'pass');
  assert.ok(knownBrowser('a=1; sb-abc123-auth-token=x') && !knownBrowser('cc_geox=1'));
  const r = checkPage();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

import { BUSY_TRIP, BUSY_WINDOW_MS, BusyMeter, USAGE_CACHED_KEY, renderFailed, tailServing } from './scraper-guard.ts';
test('cached-only mode trips after repeated failed renders within a minute, at most once a minute per isolate', () => {
  const m = new BusyMeter();
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < BUSY_TRIP - 1; i++) assert.equal(m.failed(t0 + i), false);
  assert.equal(m.failed(t0 + 10), true);
  assert.equal(m.failed(t0 + 20), false, 'not again within the minute');
  const late = new BusyMeter();
  for (let i = 0; i < BUSY_TRIP; i++) assert.equal(late.failed(t0 + i * BUSY_WINDOW_MS), false, 'spread out: never');
  assert.ok(renderFailed(503, null) && renderFailed(200, 'slow') && renderFailed(200, 'error 502; age=3') && !renderFailed(200, null) && !renderFailed(404, null));
});

test('1860: cached-only serving by usage: copy first, render on a miss; busy mode still wins', () => {
  assert.equal(tailServing(false, false), 'render');
  assert.equal(tailServing(false, true), 'copy-or-render');
  assert.equal(tailServing(true, false), 'copy-or-busy');
  assert.equal(tailServing(true, true), 'copy-or-busy');
  // 2350: a verified search engine is never given the 503 busy page for a normal page
  assert.equal(tailServing(true, false, true), 'copy-or-render');
  assert.equal(tailServing(false, false, true), 'render');
  assert.match(USAGE_CACHED_KEY, /^carmacars\//);
});

// 2350: the market (place pages outside Canada answer 404 at the edge while every region outside Canada is off)
import { foreignPlacePage, outOfMarket, verifiedSearchEngine } from './scraper-guard.ts';
test('2350: US and Mexican term-and-place pages are out of market; Canadian places, landing pages and the vehicle tree are not', () => {
  for (const p of ['/detailing/clear-bra/toddsville-ny', '/body-shop/exhaust-repair/villa-del-mar-ciudad-del-carmen-cam', '/buy/used-cars-for-sale/centerville-itawamba-county-ms',
    '/car-rental/suv-rental/austin-tx', '/car-rental/suv-rental/guadalajara-jal']) assert.ok(foreignPlacePage(p), p);
  for (const p of ['/car-rental/debit-card-car-rental/wynndel-bc', '/car-rental/rideshare-car-rental/saskatchewan', '/car-rental/suv-rental/markham-on',
    '/car-rental/car-rental-near-me', '/car-rental/toronto', '/buy/ford/f-150-ca', '/buy/honda/civic', '/car-rental/suv-rental/yyz-airport', '/cars/bmw/x5/2021/xdrive40i/austin-tx',
    '/detailing/clear-bra/kingston-on', '/car-rental/suv-rental/st-louis-qc']) assert.equal(foreignPlacePage(p), false, p);
  const r = outOfMarket();
  assert.equal(r.status, 410);
  assert.match(r.headers.get('cache-control') ?? '', /max-age=86400/);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.ok(verifiedSearchEngine({ verifiedBotCategory: 'Search Engine Crawler' }));
  assert.equal(verifiedSearchEngine({ verifiedBotCategory: 'AI Crawler' }), false);
  assert.equal(verifiedSearchEngine(undefined), false);
});

// 2402: the market by region (Ontario only by default) and the oldest model year, answered at the edge
import { CA_CODES, MARKET_DEFAULT, MARKET_MX_BIT, MARKET_US_BIT, marketOf, marketStored, offMarketPlace, oldModelYear, oldYearGone, placeRegionBit, vehiclePageYear } from './scraper-guard.ts';
test('2402: a place page of any region that is off answers 404 at the edge; Ontario stays on', () => {
  const ontario = 1;
  for (const p of ['/car-rental/suv-rental/wynndel-bc', '/car-rental/suv-rental/st-louis-qc', '/detailing/ceramic-coating/calgary-ab', '/body-shop/collision-repair/halifax-ns',
    '/fr/car-rental/suv-rental/gatineau-qc', '/car-rental/suv-rental/austin-tx', '/car-rental/suv-rental/guadalajara-jal', '/buy/used-cars/regina-sk']) assert.ok(offMarketPlace(p, ontario), p);
  for (const p of ['/car-rental/suv-rental/markham-on', '/detailing/clear-bra/kingston-on', '/body-shop/dent-repair/the-annex-toronto-on', '/car-rental/suv-rental/yyz-airport',
    '/car-rental/car-rental-near-me', '/car-rental/toronto', '/buy/ford/f-150-ca', '/cars/bmw/x5/2021/xdrive40i/austin-tx',
    '/car-rental/suv-rental/toronto-on-3fa9c']) assert.equal(offMarketPlace(p, ontario), false, p);
  assert.ok(offMarketPlace('/car-rental/rideshare-car-rental/saskatchewan', ontario), 'a province page is its region too');
  assert.equal(placeRegionBit('/car-rental/suv-rental/markham-on'), 0);
  assert.equal(placeRegionBit('/car-rental/suv-rental/st-louis-qc'), CA_CODES.indexOf('qc'));
  assert.equal(placeRegionBit('/car-rental/suv-rental/austin-tx'), MARKET_US_BIT);
  assert.equal(placeRegionBit('/car-rental/suv-rental/guadalajara-jal'), MARKET_MX_BIT);
  assert.equal(placeRegionBit('/cars/toyota/camry'), null);
  // an Admin switches Quebec on: its places pass to the app, the others stay 404
  const withQc = ontario | (1 << CA_CODES.indexOf('qc'));
  assert.equal(offMarketPlace('/car-rental/suv-rental/st-louis-qc', withQc), false);
  assert.ok(offMarketPlace('/car-rental/suv-rental/wynndel-bc', withQc));
  assert.equal(offMarketPlace('/car-rental/suv-rental/austin-tx', ontario | (1 << MARKET_US_BIT)), false);
  // stored plus one: a key never written (0) is Ontario only
  assert.equal(marketOf(0), MARKET_DEFAULT);
  assert.equal(marketOf(null), MARKET_DEFAULT);
  assert.equal(marketOf(marketStored(0)), 0, 'every region off');
  assert.equal(marketOf(marketStored(withQc)), withQc);
});
test('2402: a vehicle page of a model year below the oldest one answers 404 at the edge, in every tree', () => {
  for (const p of ['/cars/honda/civic/2004', '/cars/honda/civic/1999/lx', '/cars/honda/civic/2001/lx/markham-on/black', '/buy/honda/civic/2003', '/t/car-detailing/honda/civic/2004/ex',
    '/fr/cars/honda/civic/2002/lx', '/fr/t/car-detailing/honda/civic/2002/lx']) assert.ok(oldModelYear(p, 2005), p);
  for (const p of ['/cars/honda/civic/2005', '/cars/honda/civic', '/cars/honda', '/buy/used-cars/markham-on', '/t/car-detailing/honda/civic/2019/ex', '/rent-vs-own/honda/civic/2003',
    '/cars/honda-civic-2004-abc', '/car-rental/suv-rental/markham-on']) assert.equal(oldModelYear(p, 2005), false, p);
  assert.equal(oldModelYear('/cars/honda/civic/2004', 0), false, 'not known yet: never');
  assert.equal(vehiclePageYear('/t/car-detailing/honda/civic/2019/ex'), 2019);
  const r = oldYearGone();
  assert.equal(r.status, 410);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
});
test('2402: province, territory and country pages follow their region (the /car-rental hub links, every place tree)', () => {
  const ontario = 1;
  for (const p of ['/car-rental/quebec', '/car-rental/british-columbia', '/car-rental/new-brunswick-nouveau-brunswick', '/car-rental/nunavut', '/car-rental/united-states',
    '/car-rental/mexico', '/fr/car-rental/quebec', '/car-rental/suv-rental/alberta', '/detailing/car-detailing/manitoba', '/body-shop/collision-repair/mexico',
    '/buy/used-cars/united-states', '/body-shop/collision-repair/villa-del-mar-ciudad-del-carmen-cam', '/buy/car-financing/austin-tx', '/buy/pre-owned-cars/houston-tx',
    '/buy/cash-for-cars/dallas-tx']) assert.ok(offMarketPlace(p, ontario), p);
  for (const p of ['/car-rental/ontario', '/car-rental/canada', '/car-rental/gta', '/car-rental/suv-rental/ontario', '/buy/toyota/mexico', '/car-rental/quebec-city-qc-extra/x/y'])
    assert.equal(offMarketPlace(p, ontario), false, p);
  assert.equal(offMarketPlace('/car-rental/quebec', ontario | (1 << CA_CODES.indexOf('qc'))), false, 'switched on: the app answers');
  assert.equal(offMarketPlace('/car-rental/united-states', ontario | (1 << MARKET_US_BIT)), false);
});

test('r50 hotfix 2: a vehicle tree page of a place outside the market answers 404 before the app (the crawl of Nov 25)', () => {
  const on = MARKET_DEFAULT;
  assert.equal(offMarketPlace('/t/auto-detailing/nissan/rogue/2019/sv/hanover-junction-pa/white', on), true);
  assert.equal(offMarketPlace('/t/car-dealership/kia/forte/2020/gt/el-salto-mic-79245', on), true);
  assert.equal(offMarketPlace('/buy/ford/f-150/2021/lariat/garvey-melton-pa/brown', on), true);
  assert.equal(offMarketPlace('/t/car-hire/kia/soul/2022/ex-plus/mario-segura-coa', on), true);
  assert.equal(offMarketPlace('/car-rental/uber-rental-car/el-salto-mic-79245', on), true, 'a place slug with a number after its code');
  // Ontario, the GTA and the trees without a place stay
  assert.equal(offMarketPlace('/t/car-dealership/kia/sportage/2023/ex-tech/mississauga-on', on), false);
  assert.equal(offMarketPlace('/t/turo-alternative/ram/1500/2022/big-horn/battersea-on/gold', on), false);
  assert.equal(offMarketPlace('/t/paint-touch-up/kia/forte/2021/gt-line/gta', on), false);
  assert.equal(offMarketPlace('/t/car-dealership/kia/forte/2021/gt/colour/gold', on), false);
  assert.equal(offMarketPlace('/cars/kia/soul/2022/ex-plus', on), false);
});

import { deletedPlace } from './scraper-guard.ts';
test('REQ-680: a place outside Ontario is gone; Ontario places, the provinces, the USA and Mexico are not', () => {
  for (const p of ['/body-shop/car-inspection/piedra-ancha-mex', '/car-rental/suv-rental/st-louis-qc', '/buy/used-cars/austin-tx',
    '/detailing/car-wash/el-salto-mic-79245', '/t/auto-detailing/nissan/rogue/2019/sv/hanover-junction-pa/white']) assert.ok(deletedPlace(p), p);
  for (const p of ['/car-rental/suv-rental/markham-on', '/car-rental/quebec', '/detailing/car-wash/quebec', '/car-rental/united-states',
    '/body-shop/auto-repair/mexico', '/car-rental/toronto', '/buy/honda/civic', '/car-rental/van-rental/downtown-yonge-toronto-on']) assert.equal(deletedPlace(p), false, p);
});

import { liveTermKeys, movedTo, removedPageTarget } from './scraper-guard.ts';
test('REQ-858: a removed page moves in one hop to its closest live page, never to another removed page', () => {
  const live = liveTermKeys([{ vertical: 'rental', term: 'car-rental' }, { vertical: 'rental', term: 'suv-rental' }, { vertical: 'detailing', term: 'car-wash' }, { vertical: 'sale', term: 'used-cars' }]);
  const all = (1 << 15) - 1;
  const cases: Array<[string, string | null]> = [
    ['/car-rental/suv-rental/st-louis-qc', '/car-rental/suv-rental/quebec'],
    ['/buy/used-cars/austin-tx', '/buy/used-cars/united-states'],
    ['/detailing/car-wash/el-salto-mic-79245', '/detailing/car-wash/mexico'],
    ['/fr/car-rental/suv-rental/austin-tx', '/fr/car-rental/suv-rental/united-states'],
    ['/car-rental/convertible-rental/austin-tx', '/car-rental/united-states'],
    ['/body-shop/car-inspection/piedra-ancha-mex', '/body-shop'],
    ['/t/auto-detailing/nissan/rogue/2019/sv/hanover-junction-pa/white', '/cars/nissan/rogue'],
    ['/cars/honda/civic/1998', '/cars/honda/civic'],
  ];
  for (const [from, to] of cases) {
    assert.equal(removedPageTarget(from, live, all), to, from);
    // one hop: the target is never itself a removed page or an old model year
    assert.equal(deletedPlace(to!), false, to!);
    assert.equal(oldModelYear(to!, 2005), false, to!);
  }
  // no live target (term list not read, the root region off): the 410 stays
  assert.equal(removedPageTarget('/car-rental/suv-rental/austin-tx', null, all), null);
  assert.equal(removedPageTarget('/car-rental/suv-rental/austin-tx', live, all & ~(1 << MARKET_US_BIT)), null);
  const r = movedTo('/cars/honda/civic');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/cars/honda/civic');
});

import { listedPlaceNames, unlistedSitemap } from './scraper-guard.ts';
test('BR-488, REQ-1422: a place sitemap file the index does not list answers 404 before the gate; every vehicle file passes', () => {
  const names = listedPlaceNames([{ file: 'bodyshop.collision-repair.1' }, { file: 'rental.car-rental.1' }]);
  for (const p of ['/sitemap-places-bodyshop.collision-centre.9.xml', '/sitemap-places-bodyshop.collision-repair.4.xml']) assert.ok(unlistedSitemap(p, names), p);
  for (const p of ['/sitemap-vehicles-tiers-99.xml', '/sitemap-vehicles-buy-tiers-4.xml', '/sitemap-vehicles-t-used-cars-toyota-years.xml', '/sitemap-vehicles-makes.xml', '/sitemap-vehicles-toyota-years.xml', '/sitemap-places-bodyshop.collision-repair.1.xml', '/sitemap.xml', '/sitemap-priority-1.xml']) assert.equal(unlistedSitemap(p, names), false, p);
  // before the list is read, place files go to the app (it checks them itself)
  assert.equal(unlistedSitemap('/sitemap-places-bodyshop.collision-centre.9.xml', null), false);
});

import { familiesOf, keptInSearch, ownFileCount, ownFileRows, PAIRS_PER_FILE, tierFileCount, tierFileRows, type TierLists } from '../../features/seo/sitemap-paths.ts';
test('REQ-1522: outside the strong list only a page people found stays in search, and a list that cannot be read takes nothing out', () => {
  assert.deepEqual([keptInSearch('/buy/audi', ['/buy/audi']), keptInSearch('/buy/bmw', ['/buy/audi']), keptInSearch('/buy/bmw', []), keptInSearch('/buy/bmw', null)], [true, false, false, true]);
});
test('REQ-1422: the big sitemap files hold every page once, 50,000 at most, and no file past the last', () => {
  const l: TierLists = {
    years: Array.from({ length: 301 }, (_, i) => [`/cars/m/x${i}/2020`, '2026-01-02T00:00:00+00:00']),
    places: Array.from({ length: 401 }, (_, i) => [`p${i}`, i ? '2026-01-01T00:00:00+00:00' : '2026-03-01T00:00:00+00:00', i < 3]),
    own: Array.from({ length: 20_001 }, (_, i) => `m/x${i}/2020`),
    installs: true
  };
  for (const [count, rows, total] of [[tierFileCount(l), tierFileRows, 301 * 401], [ownFileCount(l), ownFileRows, 20_001 * 4]] as const) {
    assert.equal(count, Math.ceil(total / PAIRS_PER_FILE));
    const files = Array.from({ length: count }, (_, i) => rows(l, i + 1)!);
    assert.ok(files.every((f) => f.length > 0 && f.length <= PAIRS_PER_FILE));
    assert.equal(new Set(files.flat().map((r) => r.path)).size, total);
    for (const n of [0, count + 1, 1.5]) assert.equal(rows(l, n), null);
  }
  assert.deepEqual(tierFileRows(l, 1)!.slice(0, 2), [{ path: '/cars/m/x0/2020/p0', lastmod: '2026-03-01T00:00:00+00:00' }, { path: '/cars/m/x0/2020/p1', lastmod: '2026-01-02T00:00:00+00:00' }]);
  assert.deepEqual(ownFileRows(l, 1)!.slice(0, 2).map((r) => r.path), ['/rent-vs-own/m/x0/2020', '/rent-vs-own/m/x0/2020/p0']);
  assert.equal(tierFileCount({ years: [], places: l.places, own: [], installs: true }), 0);
  // the families file leaves the renting and owning pages of a car to those files
  assert.deepEqual(familiesOf([{ path: '/rent-vs-own', lastmod: null }, { path: '/rent-vs-own/m/x/2020', lastmod: null }], [{ slug: 'p0' }]).map((r) => r.path), ['/rent-vs-own', '/trackers/install/p0']);
});
