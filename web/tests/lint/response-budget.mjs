// REQ-318: the response budget (docs/perf/response-budget.json), measured. A page's p75 of 5 loads must be within its budget.
// The live site, public pages, first byte only, every night (audits.yml, job budget):
//   BASE_URL=https://carmacars.ca node --experimental-strip-types tests/lint/response-budget.mjs
// The portal pages on the local stack (they need a session), in a browser as a phone: 375 px wide, 4 times slower CPU, fast
// 4G; first byte and first paint, as the person who uses the page (audits.yml, each crawl job measures its own roles):
//   BASE_URL=http://localhost:3000 node --experimental-strip-types tests/lint/response-budget.mjs --portals [--roles admin,va_cs] [--out reports/budget.json]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { overBudget, p75 } from '../../src/lib/response-budget.ts';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const PORTALS = process.argv.includes('--portals');
const base = (process.env.BASE_URL || (PORTALS ? 'http://localhost:3000' : 'https://carmacars.ca')).replace(/\/$/, '');
const tries = Number(process.env.TRIES || 5);
const B = JSON.parse(fs.readFileSync(new URL('../../../docs/perf/response-budget.json', import.meta.url), 'utf8'));
const measured = {}; // first byte
const paint = {};    // first paint (portals)
const detail = {};   // what --out keeps: largest paint and the end of the page's answer too

async function askPublic(list) {
  for (const p of list) {
    measured[p.path] = [];
    for (let i = 0; i < tries; i++) {
      const t0 = performance.now();
      const r = await fetch(base + p.path, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) carmacars-budget-check' } });
      measured[p.path].push(Math.round(performance.now() - t0)); // headers in: the first byte
      await r.body?.cancel();
    }
    console.log(`${p.path}: first byte p75 ${p75(measured[p.path])} ms, budget ${p.ttfb_ms} ms`);
  }
}

/** The site's pages compressed, as Caddy sends them on the live server (infra/vps/web/site.caddy): the local entry does not,
 *  and a 600 KB page over a phone's line would measure the missing compression. */
async function compressed() {
  const to = new URL(base);
  const srv = http.createServer((req, res) => {
    const headers = { ...req.headers, host: to.host };
    if (headers.origin) headers.origin = to.origin;
    const up = http.request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers }, (r) => {
      const zip = /text|javascript|json|svg/.test(r.headers['content-type'] ?? '') && !/event-stream/.test(r.headers['content-type']) && !r.headers['content-encoding'] && req.method === 'GET';
      if (!zip) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return; }
      const h = { ...r.headers, 'content-encoding': 'gzip' }; delete h['content-length'];
      res.writeHead(r.statusCode, h); res.flushHeaders();
      const z = zlib.createGzip({ flush: zlib.constants.Z_SYNC_FLUSH });
      r.pipe(z).pipe(res);
    });
    up.on('error', () => res.destroy()); res.on('close', () => up.destroy());
    req.pipe(up);
  });
  await new Promise((ok) => srv.listen(0, ok));
  return { url: `http://${to.hostname}:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

async function portals() {
  const { chromium } = await import('@playwright/test');
  const { default: postgres } = await import('postgres');
  const { HOME, pick, signIn } = await import('./role-accounts.mjs');
  const sql = postgres(process.env.DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:54322/carmacars', { max: 1, onnotice: () => {} });
  const via = await compressed();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const only = arg('--roles')?.split(',');
  const pages = B.pages.filter((p) => p.portal !== 'public' && (!only || only.includes(p.as)));
  const open = {}; // one signed-in phone for each role
  const phone = async (as) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    const page = await ctx.newPage();
    const who = await pick(sql, as);
    await signIn(page, base, who, HOME[as]);
    await page.addInitScript(() => { new PerformanceObserver((l) => { window.__lcp = l.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    return { page, who };
  };
  // a booking page is measured on a booking the person can open: the newest one on the road
  const real = async (p, who) => {
    if (!p.path.includes(':booking')) return p.path;
    const [b] = await sql`select b.booking_number from bookings b where b.status in ('on_rent', 'confirmed', 'returned', 'closed')
      and (${p.as} <> 'renter' or b.renter_id in (select r.id from renters r where r.user_id = ${who.id})) order by b.status = 'on_rent' desc, b.created_at desc limit 1`;
    if (!b) throw new Error(`${p.path}: no booking to open`);
    return p.path.replace(':booking', b.booking_number);
  };
  const ask = async (list) => {
    for (const p of list) {
      const { page, who } = (open[p.as] ??= await phone(p.as));
      const url = await real(p, who);
      measured[p.path] = []; paint[p.path] = []; detail[p.path] = [];
      for (let i = 0; i <= tries; i++) {
        const r = await page.goto(via.url + url, { waitUntil: 'load' });
        const at = new URL(page.url());
        if (!r || r.status() !== 200 || at.pathname + at.search !== url) throw new Error(`${p.path} as ${p.as}: answered ${r?.status()} at ${at.pathname}${at.search}`);
        await page.waitForTimeout(1200); // the largest paint after the streamed part
        const t = await page.evaluate(() => {
          const n = performance.getEntriesByType('navigation')[0];
          return { ttfb: n.responseStart, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0, lcp: window.__lcp ?? 0, end: n.responseEnd, kb: n.encodedBodySize / 1024, load: n.loadEventEnd };
        });
        if (!i) continue; // the first load fills the phone's copy of the scripts and styles, as on a person's second page
        for (const k in t) t[k] = Math.round(t[k]);
        measured[p.path].push(t.ttfb); paint[p.path].push(t.fcp); detail[p.path].push(t);
      }
      const q = (k) => p75(detail[p.path].map((t) => t[k]));
      console.log(`${p.as} ${p.path}: first byte p75 ${q('ttfb')} ms (budget ${p.ttfb_ms}), first paint ${q('fcp')} ms (budget ${p.fcp_ms}), largest paint ${q('lcp')} ms, answer whole ${q('end')} ms, ${q('kb')} KB`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${p.as}${p.path.replace(/[^a-z]+/g, '_')}.png` });
    }
  };
  return { pages, ask, done: async () => { await browser.close(); via.close(); await sql.end(); } };
}

const { pages, ask, done } = PORTALS ? await portals() : { pages: B.pages.filter((p) => p.portal === 'public'), ask: askPublic, done: async () => {} };
if (!pages.length) throw new Error('no page of the budget to measure');
const over = () => [...overBudget(pages, measured), ...(PORTALS ? overBudget(pages, paint, 'fcp_ms') : [])];
await ask(pages);
// a page over its budget is asked again a minute later: a busy moment (793 ms on Dec 25, 290 ms after it) is not a slow page
const slow = over().map((b) => b.path);
if (slow.length && !process.env.ONCE) { await new Promise((r) => setTimeout(r, PORTALS ? 15_000 : 60_000)); await ask(pages.filter((p) => slow.includes(p.path))); }
const bad = over();
if (arg('--out')) { fs.mkdirSync(path.dirname(arg('--out')), { recursive: true }); fs.writeFileSync(arg('--out'), JSON.stringify(detail, null, 1)); }
for (const b of bad) console.log(`::error title=response budget::${b.path} ${b.what} p75 ${b.p75} ms, over its budget of ${b.budget} ms (docs/perf/response-budget.json)`);
await done();
process.exit(bad.length ? 1 : 0);
