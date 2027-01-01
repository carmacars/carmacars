import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { KeptRedirects, RenderGate, WindowLimiter, crawlerVerifier, geoCode, geoCookie, geoFromHeaders, keptCopies } from './node-edge.ts';

const from = (h: Record<string, string>) => (n: string) => h[n] ?? null;

test('geo: Cloudflare headers give country, region, city and a rounded position', () => {
  const g = geoFromHeaders(from({ 'cf-ipcountry': 'ca', 'cf-region-code': 'on', 'cf-ipcity': 'Toronto', 'cf-iplatitude': '43.65321', 'cf-iplongitude': '-79.38318' }));
  assert.deepEqual(g, { country: 'CA', region: 'ON', city: 'Toronto', lat: 43.65, lon: -79.38 });
  assert.equal(geoCode(g), 'CA-ON');
});

test('geo: no country header, Tor or unknown means nothing at all (a request that did not come through Cloudflare)', () => {
  for (const h of [{}, { 'cf-ipcountry': 'XX' }, { 'cf-ipcountry': 'T1' }, { 'cf-ipcity': 'Toronto', 'cf-region-code': 'ON' }, { 'cf-ipcountry': 'Canada' }]) {
    const g = geoFromHeaders(from(h as Record<string, string>));
    assert.deepEqual(g, { country: null, region: null, city: null, lat: null, lon: null });
    assert.equal(geoCode(g), null);
  }
});

test('geo: a city sent as UTF-8 bytes is read as text; a bad region or position is dropped', () => {
  const bytes = Array.from(new TextEncoder().encode('Montréal'), (b) => String.fromCharCode(b)).join('');
  const g = geoFromHeaders(from({ 'cf-ipcountry': 'CA', 'cf-ipcity': bytes, 'cf-region-code': 'not a code', 'cf-iplatitude': '900', 'cf-iplongitude': 'x' }));
  assert.equal(g.city, 'Montréal');
  assert.equal(g.region, null);
  assert.equal(g.lat, null);
  assert.equal(g.lon, null);
  assert.equal(geoCode(g), 'CA');
});

test('the cc_geo cookie is set once a day and not again while the browser has the same value', () => {
  const g = { country: 'CA', region: 'ON' };
  assert.equal(geoCookie(g, null, true), 'cc_geo=CA-ON; Path=/; Max-Age=86400; SameSite=Lax; Secure');
  assert.equal(geoCookie(g, 'a=1; cc_geo=CA-ON', true), null);
  assert.equal(geoCookie(g, 'cc_geo=CA-QC', false), 'cc_geo=CA-ON; Path=/; Max-Age=86400; SameSite=Lax');
  assert.equal(geoCookie({ country: null, region: null }, null, true), null);
});

test('the limiter lets 60 through in a minute, then refuses until the next minute', () => {
  const l = new WindowLimiter(60, 60_000);
  let ok = 0;
  for (let i = 0; i < 100; i++) if (l.take('bytespider', 1_000 + i)) ok++;
  assert.equal(ok, 60);
  assert.equal(l.take('other', 1_500), true);
  assert.equal(l.take('bytespider', 61_001), true);
});

test('last good copies: kept, read back, not rewritten while fresh, gone after a week, pruned to the cap', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'copies-'));
  try {
    const c = await keptCopies(dir, { maxFiles: 2 });
    const t0 = Date.parse('2026-11-12T12:00:00Z');
    assert.equal(await c.get('https://edge.stale/a', t0), null);
    await c.put('https://edge.stale/a', Buffer.from('<html>one</html>'), t0);
    assert.equal((await c.get('https://edge.stale/a', t0))?.body.toString(), '<html>one</html>');
    // fresh: the second write within ten minutes is skipped
    await c.put('https://edge.stale/a', Buffer.from('<html>two</html>'), t0 + 60_000);
    assert.equal((await c.get('https://edge.stale/a', t0 + 60_000))?.body.toString(), '<html>one</html>');
    // REQ-318: a page the site renders again every 30 s is written again when its caller gives a shorter time
    await c.put('https://edge.stale/a', Buffer.from('<html>front</html>'), t0 + 60_000, 15_000);
    assert.equal((await c.get('https://edge.stale/a', t0 + 60_000))?.body.toString(), '<html>front</html>');
    await c.put('https://edge.stale/a', Buffer.from('<html>three</html>'), t0 + 11 * 60_000);
    assert.equal((await c.get('https://edge.stale/a', t0 + 11 * 60_000))?.body.toString(), '<html>three</html>');
    assert.equal(await c.get('https://edge.stale/a', t0 + 8 * 86_400_000), null);
    await c.put('https://edge.stale/b', Buffer.from('b'), t0 + 20 * 60_000);
    await c.put('https://edge.stale/c', Buffer.from('c'), t0 + 30 * 60_000);
    assert.equal(await c.prune(t0 + 40 * 60_000), 1);
    assert.equal(await c.get('https://edge.stale/a', t0 + 40 * 60_000), null);
    assert.equal((await c.get('https://edge.stale/c', t0 + 40 * 60_000))?.body.toString(), 'c');
    assert.equal(await c.prune(t0 + 9 * 86_400_000), 2);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('r50 hotfix 2: the render gate lets max renders through, queues the next and refuses past the queue or the wait', async () => {
  const g = new RenderGate(2, 1);
  const a = await g.enter(50), b = await g.enter(50);
  assert.ok(a && b);
  assert.equal(g.inUse, 2);
  const queued = g.enter(1000);
  assert.equal(await g.enter(50), null, 'the queue is full: no turn');
  a!();
  a!();
  const c = await queued;
  assert.ok(c, 'the queued request gets the turn given back');
  assert.equal(g.inUse, 2, 'a turn given back twice counts once');
  const g2 = new RenderGate(1, 5);
  await g2.enter(10);
  assert.equal(await g2.enter(20), null, 'no turn within the wait');
  b!(); c!();
  assert.equal(g.inUse, 0);
});

test('REQ-667: only a Google or Bing crawler whose reverse name resolves back to its address is verified, kept a day', async () => {
  let calls = 0;
  const names: Record<string, string[]> = { '66.249.66.1': ['crawl-66-249-66-1.googlebot.com'], '157.55.39.1': ['msnbot-157-55-39-1.search.msn.com'], '1.2.3.4': ['crawl.googlebot.com.evil.example'], '5.6.7.8': ['crawl-5.googlebot.com'], '3.3.3.3': ['bot-3.search.brave.app'] };
  const back: Record<string, string[]> = { 'crawl-66-249-66-1.googlebot.com': ['66.249.66.1'], 'msnbot-157-55-39-1.search.msn.com': ['157.55.39.1'], 'crawl-5.googlebot.com': ['66.249.66.9'], 'bot-3.search.brave.app': ['3.3.3.3'] };
  const v = crawlerVerifier({
    reverse: async (ip) => { calls++; if (ip === '9.9.9.9') throw Object.assign(new Error('x'), { code: 'ETIMEOUT' }); return names[ip] ?? []; },
    lookup: async (h) => (back[h] ?? []).map((address) => ({ address })),
  });
  const gb = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  assert.equal(await v('66.249.66.1', gb, 0), true, 'Googlebot from Google');
  assert.equal(await v('157.55.39.1', 'Mozilla/5.0 (compatible; bingbot/2.0)', 0), true, 'Bingbot from Bing');
  assert.equal(await v('3.3.3.3', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; BraveSearchBot/1.0; +https://search.brave.com/help/brave-search-crawler) Chrome/153.0.0.0 Safari/537.36', 0), true, 'REQ-1540: Brave\'s crawler from Brave gets the crawler lane');
  assert.equal(await v('1.2.3.4', gb, 0), false, 'a look-alike name');
  assert.equal(await v('5.6.7.8', gb, 0), false, 'a name that resolves to another address');
  assert.equal(await v('66.249.66.1', 'Mozilla/5.0 Chrome/120', 0), false, 'a browser is never checked');
  assert.equal(await v(null, gb, 0), false, 'no address');
  const before = calls;
  assert.equal(await v('66.249.66.1', gb, 1000), true);
  assert.equal(calls, before, 'kept: no second lookup within the day');
  assert.equal(await v('9.9.9.9', gb, 0), false, 'a DNS failure is not verified');
  await v('9.9.9.9', gb, 30_000);
  assert.equal(calls, before + 1, 'a DNS failure is kept a minute');
  await v('9.9.9.9', gb, 61_000);
  assert.equal(calls, before + 2, 'then looked up again');
  const [x, y] = await Promise.all([v('157.55.39.2', 'bingbot', 0), v('157.55.39.2', 'bingbot', 0)]);
  assert.equal(x, y);
  assert.equal(calls, before + 3, 'two requests at once share one lookup');
});

// REQ-834 (zero server errors through a deploy, Dec 12): the server's entry opens its port only once the app answers (the
// old one answered 502 "Starting" meanwhile), and on SIGTERM finishes the requests in flight before it stops
test('vps-server: no port before the app answers; a request in flight finishes after SIGTERM, new ones are refused', { timeout: 30_000 }, async () => {
  const { spawn } = await import('node:child_process');
  const net = await import('node:net');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vps-drain-'));
  await fs.writeFile(path.join(dir, 'server.js'), `const http = require('http');
setTimeout(() => http.createServer((q, r) => setTimeout(() => { r.writeHead(200); r.end('ok'); }, q.url.startsWith('/slow') ? 1500 : 5))
  .listen(Number(process.env.PORT), '127.0.0.1'), 1500);`);
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const child = spawn(process.execPath, ['--no-warnings', path.resolve(import.meta.dirname, '../../../scripts/vps-server.mjs')],
    { env: { ...process.env, PORT: String(port), INNER_PORT: String(port + 1), NEXT_STANDALONE_DIR: dir, KEPT_COPIES: '0', CRON_ENABLED: '0' }, stdio: 'ignore' });
  const open = () => new Promise<boolean>((ok) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    await sleep(500);
    assert.equal(await open(), false, 'no port while the app starts');
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { await sleep(250); up = await open(); }
    assert.ok(up, 'the port opens once the app answers');
    const inFlight = fetch(`http://127.0.0.1:${port}/slow`, { headers: { host: 'localhost' } });
    await sleep(300);
    const exited = new Promise((r) => child.once('exit', r));
    child.kill('SIGTERM');
    const r = await inFlight;
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'ok');
    await sleep(200);
    assert.equal(await open(), false, 'no new connection while it stops');
    await exited;
  } finally { child.kill('SIGKILL'); await fs.rm(dir, { recursive: true, force: true }); }
});

// REQ-1014 / REQ-1075: after a restart or a deploy the server did not yet know which regions are on, treated every place outside
// Ontario as off and answered 410 for pages the sitemap lists; the deploy's live check failed twice on Dec 11 and 12 (train 4s).
// A removal by region is allowed only once the market has been read.
test('REQ-1014: vps-server answers 410 for an off region only after the market is read', () => {
  const src = readFileSync(new URL('../../../scripts/vps-server.mjs', import.meta.url), 'utf8');
  const uses = src.split('\n').filter((l) => l.includes('offMarketPlace(') && !/function offMarketPlace|const offMarketPlace/.test(l));
  assert.ok(uses.length >= 1, 'the server decides removal by region');
  for (const l of uses) assert.match(l, /flags\.marketKnown\s*&&/, `offMarketPlace is used without marketKnown: ${l.trim()}`);
  assert.match(src, /marketKnown\s*=\s*true/, 'the first read of the market sets marketKnown');
});

test('KeptRedirects (REQ-1059): a 301/308 is kept an hour per address, nothing else is, the oldest go first', () => {
  const k = new KeptRedirects(3_600_000, 2);
  k.put('a', 308, '/cars/chevrolet', 0);
  k.put('b', 200, '/x', 0); k.put('c', 302, '/x', 0); k.put('d', 301, undefined, 0);
  assert.deepEqual(k.get('a', 1000), { status: 308, location: '/cars/chevrolet' });
  assert.equal(k.get('b', 1000), null); assert.equal(k.get('c', 1000), null); assert.equal(k.get('d', 1000), null);
  assert.equal(k.get('a', 3_600_001), null, 'an hour later the app is asked again');
  k.put('a', 301, '/1', 0); k.put('e', 301, '/2', 0); k.put('f', 301, '/3', 0);
  assert.equal(k.size, 2); assert.equal(k.get('a', 1), null, 'the oldest left first');
  // a page asked for with a slash at the end is sent to its own address: kept, it would redirect to itself (Dec 23)
  const at = (x: string) => `https://edge.stale/carmacars.ca${x}`;
  k.put(at('/cars'), 308, '/cars', 0); k.put(at('/book'), 308, 'https://carmacars.ca/book', 0);
  assert.equal(k.get(at('/cars'), 1), null); assert.equal(k.get(at('/book'), 1), null);
  k.put(at('/cars/honda-civic-2020'), 301, '/cars', 0);
  assert.equal(k.get(at('/cars/honda-civic-2020'), 1)?.location, '/cars', 'a move to another page is kept');
  // the entry answers it before any gate or render, and keeps only the app's answers without cookies
  const src = readFileSync(new URL('../../../scripts/vps-server.mjs', import.meta.url), 'utf8');
  assert.ok(src.indexOf('keptRedirects.get(sKey') < src.indexOf('tailGate.enter('));
  assert.match(src, /if \(sKey && !cookies\.length\) keptRedirects\.put\(sKey, status, r\.headers\.location/);
});
