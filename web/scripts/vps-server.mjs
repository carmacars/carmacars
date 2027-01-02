// Release 42: the site's entry on the company's server (docs/hosting/off-cloudflare.md, infra/vps/web). It starts the
// standalone Next.js server (`npm run build:node`, .next/standalone) on an inner port and stands in front of it, doing
// what the Worker entry (custom-worker.ts) does on Cloudflare with the same modules:
//   - scanners and unused framework paths answered 404, the crawler shield, the place and model-year 404s;
//   - a write from another site refused, an Admin viewing as someone kept read only, the Admin portal marked;
//   - the Supabase session refreshed before the app reads it;
//   - the security headers on every response, and on HTML a fresh nonce on every <script> with the matching policy;
//   - the notices due asked for right after a write, and, with CRON_ENABLED=1, the minute tick of the job routes;
//   - r48: with DATABASE_LISTEN_URL, one long-lived LISTEN on the database (src/lib/platform/db-listen.ts): a text, an
//     email, a push or a notice queued by anyone (the site, a timer, a webhook in SQL) is sent within a second or two;
//   - inbound email: POST /api/inbound/email from the free Email Worker (infra/cloudflare/email-forwarder), signed;
//     it runs what the Worker entry's email() runs (src/lib/platform/inbound-email.ts);
//   - Bytespider paced (60 pages a minute), and the scraper guard's check for an agent posing as a browser on a
//     long-tail page (SCRAPER_GUARD=0 turns it off). The hosting-network rule needs Cloudflare's network data, which
//     the free plan does not send to a server: not here;
//   - the last good copy of each public page on disk (COPIES_DIR; KEPT_COPIES=0 turns it off): served when the app
//     answers 5xx, cannot be reached or takes more than 4 seconds, and to the scraper guard;
//   - the cookie notice's region cookie (cc_geo) from the headers of Cloudflare's free proxy (src/lib/platform/node-edge.ts).
// Not here: the edge copies per data centre (Next.js keeps its own page cache on disk; Cloudflare's free proxy caches
// the static files), cached-only mode by usage (nothing is billed by CPU time on the server).
// TLS, http to https and compression are Caddy's (infra/vps/web/site.caddy).
//
//   PORT=3000 node scripts/vps-server.mjs        (Node 22.18 or later: the .ts modules below load as they are)
//   ENV_FILE=.env.local                          optional: NAME=value lines read into the environment (names already set win)
import fs from 'node:fs';
import http from 'node:http';
import { Readable } from 'node:stream';
import dns from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';
import { addNonce, nonceRewriter } from '../src/lib/security/nonce-stream.ts';
import { cssOnce } from '../src/lib/edge/css-once.ts';
import { drawn404 } from '../src/lib/edge/drawn-404.ts';
import { callPage, cspHeader, embeddable, mediaOrigins, newNonce, securityHeaders, voicePage } from '../src/lib/security/csp.ts';
import { ADMIN_AREA_HEADER, adminThemselves, viewAsRefusal, viewAsWriteRefused } from '../src/lib/security/view-as-guard.ts';
import { crossSiteRefusal, crossSiteWriteRefused, unusedFrameworkPath } from '../src/lib/security/request-guard.ts';
import { refreshSession } from '../src/lib/auth/edge-refresh.ts';
import { emailLinkCookie } from '../src/lib/track/shared.ts';
import { SCHEMA_HEADER, SCHEMA_MARKER } from '../src/lib/schema-marker.ts';
import { EDGE_HEADER, FIXED_PAGES, FRONT_PAGES, ORIGIN_WAIT_MS, SITEMAP_BROWSER_CC, STALE_HEADER, busyPage, gatedSitemap, hasSession, isCarPage, isProbe, keptCopyFresh, keptSitemap, readyRefreshMs, readyTtl, sitemapCopyFresh, staleKey, staleWorthy } from '../src/lib/edge/page-cache.ts';
import { checkPage, deletedPlace, fromEngine, listedPlaceNames, liveTermKeys, longTail, marketOf, marketStored, movedTo, offMarketPlace, oldModelYear, oldYearGone, outOfMarket, placeRegionBit, removedPageTarget, scraperGuard, unlistedSitemap, tooMany, vehiclePageYear } from '../src/lib/edge/scraper-guard.ts';
import { RATE_LIMITED_BOT, keptToScope, shield, shieldResponse } from '../src/lib/edge/bot-shield.ts';
import { hostAction } from '../src/lib/edge/canonical-host.ts';
import { kioskHold, PATH_HEADER, portalPathHeader, portalSignIn } from '../src/lib/edge/portal-gate.ts';
import { jobsToRun, pushWaiting } from '../src/lib/edge/cron-gate.ts';
import { kickNow, notifyKick, tickPlan } from '../src/lib/edge/notify-kick.ts';
import { askApp } from '../src/lib/platform/app-link.ts';
import { cronEnabled, jobsForTick, tickStarts } from '../src/lib/platform/cron-plan.ts';
import { LISTEN_CHANNEL, createKicker, createListener, listenUrl } from '../src/lib/platform/db-listen.ts';
import { INBOUND_PATH, MAX_INBOUND_BYTES, MAX_RECEIPT_BYTES, SIGNATURE_HEADER, STREAM_HEADER, inboundSecret, isFilesAddress, routeInbound, verifyInbound, verifyInboundStream } from '../src/lib/platform/inbound-email.ts';
import { KeptRedirects, RenderGate, WindowLimiter, crawlerVerifier, geoCookie, geoFromHeaders, keptCopies } from '../src/lib/platform/node-edge.ts';
import { replyMime } from '../src/features/auto-reply/faq.ts';
import { AiBotWatch, CrawlWatch, Rewarm, aiBot, answerBot, crawlEngine, safePath } from '../src/lib/platform/crawl-watch.ts';
import { keepAssets } from '../src/lib/platform/kept-assets.ts';

if (process.env.ENV_FILE) {
  for (const line of fs.readFileSync(process.env.ENV_FILE, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.replace(/\s+#.*$/, '').trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const INNER = Number(process.env.INNER_PORT || PORT + 100);
const STANDALONE = process.env.NEXT_STANDALONE_DIR || path.join(WEB, '.next', 'standalone');
const env = { ...process.env, HOSTING_TARGET: 'node', INTERNAL_ORIGIN: process.env.INTERNAL_ORIGIN || `http://127.0.0.1:${INNER}` };
const log = (m) => console.log(`[web] ${m}`);

// REQ-422: earlier builds' script and style files stay beside this build's for 8 days (KEPT_ASSETS_DIR, a volume)
try {
  const k = keepAssets(path.join(STANDALONE, '.next', 'static'), process.env.KEPT_ASSETS_DIR, Number(process.env.KEEP_ASSET_DAYS || 8));
  if (k) log(`static files: ${k.kept} of this build, ${k.restored} of earlier builds kept, ${k.removed} older than the window removed`);
} catch (e) { log(`static files of earlier builds not kept: ${e instanceof Error ? e.message : e}`); }

// ------------------------------------------------------------------ the app
const app = spawn(process.execPath, [path.join(STANDALONE, 'server.js')], { cwd: STANDALONE, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...env, PORT: String(INNER), HOSTNAME: '127.0.0.1' } });
app.on('exit', (code) => { log(`the app stopped (${code}); stopping`); process.exit(code || 1); });
// REQ-318: when a public page last changed (src/instrumentation.ts): the front pages' copies from before it no longer answer, and new
// ones are made at once
let publicChangedAt = 0, frontTimer = null;
app.on('message', (m) => {
  if (!(m?.publicChangedAt > 0)) return;
  publicChangedAt = Math.max(publicChangedAt, m.publicChangedAt);
  frontTimer ??= setTimeout(() => { frontTimer = null; askFront(); }, 1000).unref();
});
let ready = false;
// r50 hotfix 2 (Nov 25: the container "unhealthy" for over 40 minutes while it served pages, restarted 5 times by the heal
// agent, each restart emptying the shared reads' memory): ready asked for /robots.txt, which reads the whole sitemap (4 to
// 8 s, longer while crawlers keep the database busy) within 5 s, and gave up after 240 tries, after which /healthz said
// 503 for good. Ready now means the app answers at all: a static file, no database; it is asked until it answers.
async function waitReady() {
  for (let i = 0; !ready; i++) {
    try { const r = await fetch(`http://127.0.0.1:${INNER}/favicon.ico`, { signal: AbortSignal.timeout(5000) }); await r.arrayBuffer(); ready = r.status < 500; } catch { /* starting */ }
    if (!ready) { if (i === 240) log('the app has not answered for 2 minutes'); await new Promise((r) => setTimeout(r, 500)); }
  }
  log(`ready on :${PORT} (the app on 127.0.0.1:${INNER})`);
}

// ------------------------------------------------------------------ what the tick learns (the Worker keeps these in KV or D1)
const flags = { searchCore: false, cpuGuard: false, placeMarket: 0, marketKnown: false, vpageMinYear: 0, liveTerms: null, placeNames: null };
// REQ-858: the live place terms (the stored place sitemap list, one small read per full tick), so a removed place page
// moves to the same term's country or province page; until it is read, removed pages keep their 410
async function readLiveTerms() {
  const url = env.NEXT_PUBLIC_SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    const r = await fetch(`${String(url).replace(/\/$/, '')}/rest/v1/rpc/sitemap_read`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_name: 'place_sitemap_files' }), signal: AbortSignal.timeout(5000) });
    if (r.ok) { const j = await r.json(); const t = liveTermKeys(j), n = listedPlaceNames(j); if (t) flags.liveTerms = t; if (n) flags.placeNames = n; }
  } catch { /* keep the last list */ }
}

const secHeaders = () => Object.fromEntries(Object.entries(securityHeaders()).map(([k, v]) => [k.toLowerCase(), v]));
const supabaseOrigin = () => { try { const o = new URL(String(env.NEXT_PUBLIC_SUPABASE_URL)).origin; return o.endsWith('.supabase.co') ? [] : [o]; } catch { return []; } };

/** A web Response sent as it is (the refusals and 404s the modules above make). */
async function sendWeb(res, out) {
  const h = {};
  out.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
  const cookies = out.headers.getSetCookie?.() ?? [];
  if (cookies.length) h['set-cookie'] = cookies;
  const body = Buffer.from(await out.arrayBuffer());
  h['content-length'] = String(body.length);
  res.writeHead(out.status, h); res.end(body);
}

// ------------------------------------------------------------------ the jobs
const jobSecret = typeof env.LINK_SIGNING_KEY === 'string' ? env.LINK_SIGNING_KEY : '';
const jobToken = jobSecret ? createHmac('sha256', jobSecret).update('carmacars-listing-worker-v1').digest('hex') : '';
const appUrl = (() => { try { return new URL(env.NEXT_PUBLIC_APP_URL ?? ''); } catch { return null; } })();
const running = new Set();
// REQ-732: the AI interviews' job scores with the server's own model, one step per answer, as long as it needs (a 3 hour stuck guard)
const JOB_WAIT = { '/api/jobs/interviews': 3 * 3600_000 };
/** POSTs one of the app's protected job routes, straight to the app; a job still running is not started again. */
async function runJob(pathname, body) {
  if (!jobToken || running.has(pathname)) return;
  running.add(pathname);
  try {
    const r = await fetch(`http://127.0.0.1:${INNER}${pathname}`, { method: 'POST', body: body ?? undefined, signal: AbortSignal.timeout(JOB_WAIT[pathname] ?? 280_000),
      headers: { authorization: `Bearer ${jobToken}`, 'content-type': 'application/json', ...(appUrl ? { 'x-forwarded-host': appUrl.host, 'x-forwarded-proto': appUrl.protocol.replace(':', '') } : {}) } });
    await r.arrayBuffer();
    if (r.status >= 500) log(`job ${pathname}: ${r.status}`);
  } catch (e) { log(`job ${pathname}: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); } finally { running.delete(pathname); }
}
const background = { waitUntil: (p) => { Promise.resolve(p).catch(() => undefined); } };

// ------------------------------------------------------------------ inbound email (the free Email Worker's POST)
const inboundKey = jobSecret ? inboundSecret(jobSecret) : Promise.resolve('');
async function inbound(req, res, head) {
  const json = (status, o) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...secHeaders() }); res.end(JSON.stringify(o)); };
  if (!jobToken) { req.resume(); return json(503, { ok: false }); }
  // the forwarder refuses a message above 1 MB; as text sent on, it can be up to three times that in bytes
  const from = head('x-envelope-from') ?? '', to = head('x-envelope-to') ?? '';
  // REQ-977 (6463), REQ-1552: receipts@ and tickets@ arrive streamed (up to 25 MB, the size signed instead of the body)
  const streamed = head(STREAM_HEADER) === '1' && isFilesAddress(to);
  const cap = streamed ? MAX_RECEIPT_BYTES : MAX_INBOUND_BYTES * 3 + 4096;
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > cap) { json(413, { ok: false }); req.destroy(); return; } chunks.push(c); }
  const body = Buffer.concat(chunks);
  const raw = body.toString('utf8');
  const nowS = Math.floor(Date.now() / 1000);
  const ok = streamed ? await verifyInboundStream(await inboundKey, head(SIGNATURE_HEADER), from, to, body.length, nowS)
    : await verifyInbound(await inboundKey, head(SIGNATURE_HEADER), from, to, raw, nowS);
  if (!ok) return json(403, { ok: false });
  const post = async (pathname, m) => {
    const r = await fetch(`http://127.0.0.1:${INNER}${pathname}`, { method: 'POST', body: m.raw, signal: AbortSignal.timeout(120_000),
      headers: { authorization: `Bearer ${jobToken}`, 'content-type': 'message/rfc822', 'x-envelope-from': m.from, 'x-envelope-to': m.to,
        ...(appUrl ? { 'x-forwarded-host': appUrl.host, 'x-forwarded-proto': appUrl.protocol.replace(':', '') } : {}) } });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  const out = await routeInbound({ from, to, raw }, post).catch(() => ({ status: 502, reply: null }));
  // the automatic answer as a finished message: the forwarder sends it back with message.reply, from the address written to
  const reply_raw = out.reply ? replyMime({ from: to, to: from, subject: out.reply.subject, text: out.reply.text, inReplyTo: out.reply.in_reply_to,
    id: `${randomUUID()}@${to.split('@')[1] || 'in.carmacars.ca'}`, date: new Date() }) : null;
  if (out.status !== 200) log(`inbound email: ${out.status}`);
  return json(out.status, { ok: out.status === 200, reply_raw });
}

// ------------------------------------------------------------------ crawl pacing, the scraper guard, last good copies
const crawlLimiter = new WindowLimiter(60, 60_000);
// r50 hotfix 2: renders of the long-tail pages for visitors without a session, at most LONGTAIL_RENDERS at once
// (src/lib/platform/node-edge.ts RenderGate); a visitor from a search engine or an answer engine never waits here
const tailGate = new RenderGate(Number(env.LONGTAIL_RENDERS) || 6, 60);
// REQ-1059: the app's permanent redirects of public addresses, answered with no render (node-edge.ts KeptRedirects)
const keptRedirects = new KeptRedirects();
const TAIL_WAIT_MS = 3_000;
// REQ-667 (Dec 4): a verified Google or Bing crawler never meets the visitors' gate: it gets the page's kept copy (up to a
// week old) or a turn in its own lane, waiting up to 20 s, so Search Console stops seeing "Busy" 503 on the pages we keep
const crawlGate = new RenderGate(Number(env.CRAWLER_RENDERS) || 2, 100);
const CRAWL_WAIT_MS = 20_000;
// REQ-1422 (Jan 2): the answer engines (ChatGPT, Perplexity, Claude, Brave) shared the visitors' gate and its 3 s wait, and about 1 in 100
// of their pages answered "Busy". They get the kept copy first and a small lane of their own; a visitor no longer waits behind them
const answerGate = new RenderGate(Number(env.ANSWER_RENDERS) || 2, 100);
// REQ-785 (Dec 11): sitemap files made by the app, at most SITEMAP_RENDERS at once. A tier file streams 50,000 addresses in
// about 80 database reads; with the search scope Full, crawlers asked for dozens at once and took every database
// connection (the home page failed for visitors). Past the gate a crawler gets the file's last kept copy, of any age, or a
// 503 with Retry-After, which Google and Bing answer by coming back later (never a 500).
const sitemapGate = new RenderGate(Number(env.SITEMAP_RENDERS) || 2, 20);
const SITEMAP_WAIT_MS = 10_000;
const isSearchCrawler = crawlerVerifier({ reverse: (ip) => dns.reverse(ip), lookup: (h, o) => dns.lookup(h, o) });
// REQ-785: every answer to a verified Google or Bing crawler counted per minute and logged as "[web] crawl {json}" for the heal
// agent (src/lib/platform/crawl-watch.ts). A public page that failed a crawler is rendered again 2 minutes later, as a
// visitor, so the crawler's retry gets its kept copy instead of the same error.
const crawlWatch = new CrawlWatch();
const aiBotWatch = new AiBotWatch(); // REQ-1182: the AI and search bots by user agent, logged as "[web] aibot {json}"
const rewarm = new Rewarm();
setInterval(() => {
  try { for (const row of crawlWatch.flush()) log(`crawl ${JSON.stringify(row)}`); } catch { /* the count is never worth the server */ }
  try { for (const row of aiBotWatch.flush()) log(`aibot ${JSON.stringify(row)}`); } catch { /* the count is never worth the server */ }
  for (const k of rewarm.take(3)) askSelf(k.slice(0, k.indexOf('/')), k.slice(k.indexOf('/')));
  askFront();
  if (copies && appUrl) for (let i = 0; i < 2; i++) askSelf(appUrl.host, FIXED_PAGES[fixedNext++ % FIXED_PAGES.length]);
  const cars = [...carPages.values()];
  if (copies) for (let i = 0; i < Math.min(8, cars.length); i++) { const c = cars[carNext++ % cars.length]; askSelf(c.host, c.path); }
}, 30_000).unref();
let fixedNext = 0; // the fixed pages in turn: each again every 3.5 minutes
// the car pages people opened since the start, in turn: 300 of them again within 20 minutes, so a copy is ready for the next visitor
const carPages = new Map();
let carNext = 0;
// a page rendered again by the website itself: WARM (new at each start, never sent out) skips the kept copy
const WARM = randomUUID();
function askFront() { if (copies && appUrl) for (const p of FRONT_PAGES) askSelf(appUrl.host, p); }
function askSelf(h, p) {
  try {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: p, headers: { host: h, 'x-forwarded-proto': 'https', 'user-agent': 'CarmaCars rewarm', accept: 'text/html', 'x-cc-warm': WARM }, timeout: 60_000 },
      (a) => { a.resume(); if ((a.statusCode || 0) >= 500) log(`rewarm ${a.statusCode} ${safePath(p).slice(0, 120)}`); });
    r.on('timeout', () => r.destroy()); r.on('error', () => undefined);
  } catch { /* a path Node refuses to send is dropped */ }
}
const guardOn = env.SCRAPER_GUARD !== '0';
let copies = null;
let sitemaps = null;
// r50 hotfix 2 (dbbusy): only copies kept by this build answer as fresh (page-cache.ts keptCopyFresh). REQ-847 (Dec 11): from
// this build's first start, kept in the copies folder (a volume kept across deploys), not this process's start: the self-heal
// restarts the website (7 times on Dec 10-11) and each restart threw every kept page and sitemap away, so every crawler hit
// rendered again on a busy database. A new build (another BUILD_ID) starts the count again. Each start touches the mark, so
// the 7-day prune of the copies folder never removes it while the build runs.
const STARTED_AT = (() => {
  const now = Date.now();
  try {
    const build = fs.readFileSync(path.join(STANDALONE, '.next', 'BUILD_ID'), 'utf8').trim();
    const dir = env.COPIES_DIR || path.join(os.tmpdir(), 'carmacars-copies');
    const mark = path.join(dir, 'build-start.json');
    try { const m = JSON.parse(fs.readFileSync(mark, 'utf8')); if (m.build === build && m.at > 0 && m.at <= now) { fs.utimesSync(mark, now / 1000, now / 1000); return m.at; } } catch { /* first start of this build */ }
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(mark, JSON.stringify({ build, at: now }));
  } catch { /* no build id or folder: this process's start, as before */ }
  return now;
})();
if (env.KEPT_COPIES !== '0') {
  keptCopies(env.COPIES_DIR || path.join(os.tmpdir(), 'carmacars-copies')).then((c) => {
    copies = c;
    setInterval(() => { c.prune().then((n) => { if (n) log(`last good copies: ${n} removed`); }); }, 3_600_000).unref();
  }).catch((e) => log(`last good copies: off (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`));
  // REQ-561: the sitemap files, in their own folder and count so they never push out the pages' copies
  keptCopies(path.join(env.COPIES_DIR || path.join(os.tmpdir(), 'carmacars-copies'), 'sitemaps'), { maxFiles: 15_000 }).then((c) => {
    sitemaps = c;
    setInterval(() => { c.prune().catch(() => undefined); }, 3_600_000).unref();
  }).catch((e) => log(`sitemap copies: off (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`));
}

/** An HTML page sent with a fresh nonce on every <script> and the matching policy; never reused by the browser without
 *  asking first. `h` holds the response headers so far (lower case). */
function sendHtml(res, o) {
  const { method, status, h, raw } = o;
  const nonce = newNonce();
  const body = Buffer.from(addNonce(raw.toString('utf8'), nonce));
  htmlHeaders(h, o, nonce);
  h['content-length'] = String(body.length);
  // REQ-785: a kept copy sent because the app failed or was slow (not the crawler lane's routine copy)
  if (h[STALE_HEADER] === 'busy' || h[STALE_HEADER] === 'slow' || h[STALE_HEADER] === 'error') res.crawlCopy = true;
  res.writeHead(status, h); res.end(method === 'HEAD' ? undefined : body);
}

/** The headers of an HTML page for its nonce (cache, policy, the region cookie); `h` is changed in place. */
function htmlHeaders(h, o, nonce) {
  const { pathname, proto, cookieHeader, geo } = o;
  const framed = embeddable(pathname);
  // a signed-in page is the visitor's own: marked private, so no proxy between here and the browser keeps it
  // the suspended-pay page (REQ-1272) is never kept, so Back on a shared computer asks again
  h['cache-control'] = pathname === '/suspended-pay' ? 'private, no-store' : hasSession(cookieHeader) ? 'private, no-cache, no-transform' : 'no-cache';
  h['content-security-policy'] = cspHeader(nonce, { turnstile: true, connectOrigins: supabaseOrigin(), frameAncestors: framed ? 'https:' : undefined, upgrade: proto === 'https', voice: voicePage(pathname), calls: callPage(pathname) ? mediaOrigins(process.env.LIVEKIT_URL) : undefined });
  // where the visitor is browsing from (country-region, e.g. CA-ON), for the cookie notice; not stored
  const g = geoCookie(geo, cookieHeader, proto === 'https');
  if (g) h['set-cookie'] = [...[].concat(h['set-cookie'] ?? []), g];
}

/** r48 speed: the app's HTML passed on as it streams, the nonce added on the way (src/lib/security/nonce-stream.ts). Before,
 *  the whole page was read first, so a portal page showed nothing until its slowest read was done; now the frame and the
 *  loading skeleton (loading.tsx) arrive first. `done` gets the whole page at the end (the kept copy), or null. */
function streamHtml(res, o, upstream, done) {
  const { method, status, h } = o;
  const nonce = newNonce();
  htmlHeaders(h, o, nonce);
  delete h['content-length']; delete h['transfer-encoding'];
  res.writeHead(status, h);
  if (method === 'HEAD') { upstream.resume(); upstream.on('end', () => { res.end(); done(null); }); return; }
  const rw = nonceRewriter(nonce);
  // REQ-1319: the styles once per page (src/lib/edge/css-once.ts); the kept copy is made of what was sent, before the nonce
  const once = cssOnce(env.INLINE_CSS_ONCE !== '0');
  const dec = new StringDecoder('utf8');
  const chunks = [];
  const pass = (s) => { if (!s) return; chunks.push(s); const out = rw.push(s); if (out) res.write(out); };
  upstream.on('data', (c) => pass(once.push(dec.write(c))));
  upstream.on('end', () => { pass(once.push(dec.end())); pass(once.end()); res.end(rw.end() || undefined); done(Buffer.from(chunks.join(''))); });
  upstream.on('error', () => { res.end(); done(null); });
}

async function tick() {
  const plan = tickPlan(Date.now());
  if (!plan.full) { await kickNow(env, (p) => runJob(p)).catch(() => undefined); return; }
  const due = await jobsToRun(env);
  void readLiveTerms();
  if (due.checked) {
    flags.cpuGuard = !!due.cpu_guard; flags.searchCore = !!due.search_core;
    if (due.place_market !== undefined) { flags.placeMarket = marketStored(due.place_market); flags.marketKnown = true; }
    if (due.vpage_min_year !== undefined) flags.vpageMinYear = due.vpage_min_year;
  }
  const pushDue = await pushWaiting(env).catch(() => false);
  // REQ-1059: one job every few seconds (cron-plan.ts tickStarts), never all at once, so the public pages keep the CPU
  for (const j of tickStarts(jobsForTick(plan, due, pushDue))) setTimeout(() => { if (!draining) void runJob(j.path, j.body); }, j.at).unref();
}
// r48: the listen (src/lib/platform/db-listen.ts). The phone job runs only its texts here (the contacts and the AI
// readings keep their turn on the tick). Started with the cron: the jobs must never run from two places.
const TEXTS_ONLY = JSON.stringify({ only: 'texts' });
const kicker = createKicker(() => kickNow(env, (p) => runJob(p, p === '/api/jobs/phone' ? TEXTS_ONLY : undefined)));
let listener = null;
async function startListen() {
  const url = listenUrl(env);
  if (!url) { log('listen: off (no DATABASE_LISTEN_URL)'); return; }
  let postgres;
  try { postgres = (await import('postgres')).default; } catch { log('listen: off (the postgres module is missing)'); return; }
  listener = createListener({
    kick: () => kicker.poke(), log,
    connect: async (h) => {
      let closed = false;
      const sql = postgres(url, { max: 1, idle_timeout: null, max_lifetime: null, fetch_types: false, prepare: false, connect_timeout: 10, onnotice: () => undefined,
        onnotify: (channel, payload) => { if (channel === LISTEN_CHANNEL) h.onNotify(payload); },
        onclose: () => { if (!closed) { closed = true; h.onClose(); } } });
      try { await sql.unsafe(`listen ${LISTEN_CHANNEL}`); } catch (e) { closed = true; sql.end({ timeout: 1 }).catch(() => undefined); throw e; }
      return { ping: () => sql`select 1`, close: () => { closed = true; return sql.end({ timeout: 2 }); } };
    }
  });
  log(`listen: on (${LISTEN_CHANNEL})`);
}

function startCron() {
  if (!cronEnabled(env)) { log('cron: off (CRON_ENABLED is not 1): the job routes are not asked for from here'); return; }
  if (!jobToken) { log('cron: off (no LINK_SIGNING_KEY)'); return; }
  const next = () => setTimeout(() => { if (draining) return; tick().catch(() => undefined); next(); }, 60_000 - (Date.now() % 60_000) + 250).unref();
  next();
  log('cron: on (every minute; the jobs on every fifth)');
  startListen().catch(() => undefined);
}

// ------------------------------------------------------------------ requests
// REQ-1387: a test (never the live site: only with E2E_FAULTS=1, which scripts/site-pack.sh sets, and from this machine) makes the
// app's answer for one path a 5xx: tests/e2e/stale-on-error.spec.ts. Status 0 clears it.
const faults = process.env.E2E_FAULTS === '1' ? new Map() : null;
function setFault(req, res) {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let f = null;
    try { f = JSON.parse(body); } catch { /* refused below */ }
    if (typeof f?.path !== 'string') { res.writeHead(400); res.end(); return; }
    if (f.status) faults.set(f.path, Number(f.status)); else faults.delete(f.path);
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
  });
}
const failedAnswer = (status) => Object.assign(Readable.from([Buffer.from('Internal Server Error')]), { statusCode: status, headers: { 'content-type': 'text/html; charset=utf-8' } });

const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer']);

async function handle(req, res) {
  const method = req.method || 'GET';
  // only Caddy reaches this port (it is not published): its X-Forwarded-Proto says how the visitor came
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = String(req.headers.host || 'localhost');
  let url;
  try { url = new URL(req.url || '/', `${proto}://${host}`); } catch { res.writeHead(400, secHeaders()); res.end(); return; }
  const pathname = url.pathname;
  const head = (k) => { const v = req.headers[k]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); };

  if (pathname === '/healthz') {
    const body = JSON.stringify({ ok: ready, target: 'node', version: env.DEPLOY_VERSION || null, schema: SCHEMA_MARKER, cron: cronEnabled(env) });
    res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store', ...secHeaders() }); res.end(body); return;
  }
  if (faults && pathname === '/__test/fault' && method === 'POST' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return setFault(req, res);
  if (isProbe(pathname) || unusedFrameworkPath(pathname)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', ...secHeaders() }); res.end('Not found'); req.resume(); return;
  }
  if (pathname === INBOUND_PATH && method === 'POST') return inbound(req, res, head);
  // r48: one host for search engines (src/lib/edge/canonical-host.ts): www answers a permanent redirect to the canonical
  // host; the deploy's own hostname (new.) keeps answering, marked noindex
  const hostWhat = hostAction(host, env.NEXT_PUBLIC_APP_URL, method, req.url || '/');
  if (hostWhat.kind === 'redirect') { req.resume(); res.writeHead(301, { location: hostWhat.location, 'cache-control': 'public, max-age=86400', ...secHeaders() }); res.end(); return; }
  const altHost = hostWhat.kind === 'noindex';
  const ua = head('user-agent');
  if (method === 'GET' || method === 'HEAD') {
    // REQ-858: a removed page moves (301, one hop) to its closest live page; 410 only when it has none
    // REQ-1014: until the first tick has read the market (a restart or a deploy, or a busy database), the regions that are on are
    // unknown: a place of another region is answered by the app, never 410 from the Ontario-only default (the sitemap lists
    // the regions that are on, so the post-deploy live check found listed pages answering 410)
    const removed = placeRegionBit(pathname) !== null && (deletedPlace(pathname) || (flags.marketKnown && offMarketPlace(pathname, marketOf(flags.placeMarket))));
    const oldYear = !removed && vehiclePageYear(pathname) !== null && oldModelYear(pathname, flags.vpageMinYear);
    if (removed || oldYear) {
      req.resume();
      const to = removedPageTarget(pathname, flags.liveTerms, marketOf(flags.placeMarket));
      if (to) return sendWeb(res, movedTo(to, secHeaders()));
      return sendWeb(res, removed ? outOfMarket(secHeaders()) : oldYearGone(secHeaders()));
    }
  }
  const core = await keptToScope(ua, pathname, async () => flags.searchCore, async () => flags.cpuGuard);
  const sh = shield(method, url.toString(), ua, core);
  if (sh.kind !== 'pass') { req.resume(); return sendWeb(res, shieldResponse(sh, secHeaders())); }
  // Bytespider reads every page, paced: 60 a minute (the Worker's rate limiting binding, here one counter for the one server)
  if (ua && RATE_LIMITED_BOT.test(ua) && !crawlLimiter.take('bytespider', Date.now())) { req.resume(); return sendWeb(res, tooMany(60, secHeaders())); }
  const geo = geoFromHeaders(head);
  const htmlOut = (status, h, raw) => sendHtml(res, { method, status, h, raw, pathname, proto, cookieHeader: head('cookie'), geo });
  // the page's last good copy: only a public page asked for without a session (src/lib/edge/page-cache.ts staleKey), as a document
  const sKey = copies && method === 'GET' && head('rsc') !== '1' ? staleKey({ method, url: url.toString(), headers: { get: head } }) : null;
  const copyHeaders = (why) => { const h = { 'content-type': 'text/html; charset=utf-8', [STALE_HEADER]: why, ...secHeaders() }; if (embeddable(pathname)) delete h['x-frame-options']; h[SCHEMA_HEADER] = SCHEMA_MARKER; if (altHost) h['x-robots-tag'] = 'noindex'; return h; };
  // an agent posing as a browser, on a long-tail page, with none of our cookies: the kept copy, else a tiny page that sets
  // a cookie and reloads; never a render (src/lib/edge/scraper-guard.ts; without Cloudflare's network data, the check only)
  // REQ-1306: a device in customer tablet mode shows only /kiosk, before any kept copy answers (src/lib/edge/portal-gate.ts)
  { const held = kioskHold(method, url.toString(), { get: (n) => head(n) ?? null });
    if (held) { req.resume(); res.writeHead(307, { ...secHeaders(), location: held, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); res.end(); return; } }
  if (guardOn && scraperGuard(method, pathname, undefined, ua, head('cookie'), head('rsc') === '1', head('referer')) === 'check') {
    req.resume();
    const c = sKey ? await copies.get(sKey) : null;
    if (c) return htmlOut(200, copyHeaders('guard'), c.body);
    return sendWeb(res, checkPage(secHeaders()));
  }
  // REQ-561: a sitemap file kept by this process within SITEMAP_TTL_S answers from the copy, with no database call
  // REQ-851, BR-488: a sitemap file the index no longer lists answers 404 at once, never a turn at the gate
  if ((method === 'GET' || method === 'HEAD') && unlistedSitemap(pathname, flags.placeNames)) {
    req.resume();
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400', ...secHeaders() });
    res.end(method === 'HEAD' ? undefined : 'Not found');
    return;
  }
  const smKey = sitemaps && (method === 'GET' || method === 'HEAD') && keptSitemap(pathname) ? `${host}${pathname}` : null;
  if (sitemaps && (method === 'GET' || method === 'HEAD') && gatedSitemap(pathname)) {
    const c = smKey ? await sitemaps.get(smKey) : null;
    if (c && sitemapCopyFresh(pathname, c.storedAt, STARTED_AT, Date.now())) {
      req.resume();
      res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': SITEMAP_BROWSER_CC, 'content-length': String(c.body.length), [EDGE_HEADER]: 'HIT', ...secHeaders(), ...(altHost ? { 'x-robots-tag': 'noindex' } : {}) });
      res.end(method === 'HEAD' ? undefined : c.body);
      return;
    }
    const leave = await sitemapGate.enter(SITEMAP_WAIT_MS);
    if (!leave) {
      req.resume();
      if (c) {
        res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': SITEMAP_BROWSER_CC, 'content-length': String(c.body.length), [EDGE_HEADER]: 'STALE', ...secHeaders(), ...(altHost ? { 'x-robots-tag': 'noindex' } : {}) });
        res.end(method === 'HEAD' ? undefined : c.body);
        return;
      }
      res.crawlCause = 'busy';
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '600', ...secHeaders() });
      res.end('Busy: try again in a few minutes.');
      return;
    }
    if (res.destroyed || !res.socket || res.socket.destroyed) { leave(); req.resume(); return; }
    res.on('close', leave);
  }
  // r50 hotfix 2 (dbbusy): a long-tail page kept by this build within its time answers from the copy, as the Worker's
  // edge copy did, with no render and no database call
  if (sKey) {
    const kr = keptRedirects.get(sKey, Date.now());
    if (kr) {
      req.resume();
      res.writeHead(kr.status, { location: kr.location, 'cache-control': 'public, max-age=3600', [SCHEMA_HEADER]: SCHEMA_MARKER, ...secHeaders(), ...(altHost ? { 'x-robots-tag': 'noindex' } : {}) });
      res.end();
      return;
    }
    const c = await copies.get(sKey);
    if (c && !faults?.has(pathname) && head('x-cc-warm') !== WARM && keptCopyFresh(pathname, c.storedAt, STARTED_AT, Date.now(), publicChangedAt)) {
      req.resume();
      const h = copyHeaders('fresh'); delete h[STALE_HEADER]; h[EDGE_HEADER] = 'HIT';
      return htmlOut(200, h, c.body);
    }
  }
  if (crossSiteWriteRefused(method, url.toString(), head('origin'), head('sec-fetch-site'))) { req.resume(); return sendWeb(res, crossSiteRefusal(secHeaders())); }
  if (viewAsWriteRefused(method, pathname, head('cookie'), head('referer'), host)) { req.resume(); return sendWeb(res, viewAsRefusal(req.headers['next-action'] !== undefined, secHeaders())); }
  // R48 integration: a staff portal page with no session is a real 307 to sign in, as in the Worker (custom-worker.ts), not a
  // redirect streamed as 200 from inside a loading.tsx boundary (src/lib/edge/portal-gate.ts)
  { const signIn = portalSignIn(method, url.toString(), { get: (n) => head(n) ?? null });
    if (signIn) { req.resume(); res.writeHead(307, { ...secHeaders(), location: signIn, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); res.end(); return; } }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && v !== undefined) headers[k] = v;
  headers['accept-encoding'] = 'identity';
  headers['x-forwarded-host'] = host; headers['x-forwarded-proto'] = proto;
  delete headers[ADMIN_AREA_HEADER];
  if (adminThemselves(pathname, head('referer'), host)) headers[ADMIN_AREA_HEADER] = '1';
  // R48: a portal page's path for its layout (src/server/portal-access.ts), never the client's own value
  delete headers[PATH_HEADER];
  { const p = portalPathHeader(pathname, url.search); if (p) headers[PATH_HEADER] = p; }

  // the session refreshed here, where the response can set the cookie, before a page reads it (src/lib/auth/edge-refresh.ts)
  let setCookies = [];
  const sbUrl = env.NEXT_PUBLIC_SUPABASE_URL, sbKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (sbUrl && sbKey && headers.cookie && !pathname.startsWith('/_next/static/')) {
    try {
      const r = await refreshSession(new Request(url, { headers: { cookie: String(headers.cookie) } }), { url: sbUrl, anonKey: sbKey });
      if (r) { setCookies = r.setCookies; const c = r.request.headers.get('cookie'); if (c) headers.cookie = c; else delete headers.cookie; }
    } catch { /* the app then reads the session as it came */ }
  }

  // the last good copy answers when the app is failing or slow; the app's own answer is then kept for the next visitor
  let answered = false;
  const serveCopy = async (why) => {
    if (answered || !sKey) return false;
    const c = await copies.get(sKey);
    if (!c || answered || res.headersSent) return false;
    answered = true;
    htmlOut(200, copyHeaders(why), c.body);
    return true;
  };
  if ((method === 'GET' || method === 'HEAD') && head('rsc') !== '1' && !hasSession(head('cookie')) && !fromEngine(head('referer')) && longTail(pathname)) {
    const crawler = await isSearchCrawler(head('cf-connecting-ip'), ua);
    const answers = !crawler && answerBot(ua);
    if ((crawler || answers) && sKey) {
      const c = await copies.get(sKey);
      if (c) { req.resume(); return htmlOut(200, copyHeaders('crawler'), c.body); }
    }
    const leave = crawler ? await crawlGate.enter(CRAWL_WAIT_MS) : answers ? await answerGate.enter(CRAWL_WAIT_MS) : await tailGate.enter(TAIL_WAIT_MS);
    if (!leave) {
      req.resume();
      if (await serveCopy('busy')) return;
      res.crawlCause = 'busy';
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '120', ...secHeaders() });
      res.end('Busy: try again in a couple of minutes.');
      return;
    }
    // the visitor may have gone while it waited for a turn: 'close' has then fired, so the turn is given back here
    if (res.destroyed || !res.socket || res.socket.destroyed) { leave(); req.resume(); return; }
    res.on('close', leave);
  }
  // a front or fixed page's copy is dated when it was asked for: one the app was still making when something changed is not taken for new
  const askedAt = Date.now();
  const keep = (raw) => {
    if (isCarPage(pathname) && carPages.size < 300) carPages.set(sKey, { host, path: pathname });
    return readyTtl(pathname) ? copies.put(sKey, raw, askedAt, readyRefreshMs(pathname, askedAt - publicChangedAt)) : copies.put(sKey, raw);
  };
  const slow = sKey ? setTimeout(() => { serveCopy('slow').catch(() => undefined); }, ORIGIN_WAIT_MS) : null;
  const ask = faults?.has(pathname) ? (_a, answer) => answer(failedAnswer(faults.get(pathname))) : askApp;
  ask({ port: INNER, method, path: req.url, headers, body: req, log: (why) => log(`app link: ${why} ${method} ${safePath(pathname).slice(0, 120)}`) }, (r) => {
    if (slow) clearTimeout(slow);
    const status = r.statusCode || 502;
    const html = String(r.headers['content-type'] || '').includes('text/html');
    // an answer Next.js itself calls STALE (it draws the page again behind it) is not a ready copy: the next one is
    const worthy = () => sKey && html && !(readyTtl(pathname) && r.headers['x-nextjs-cache'] === 'STALE') && staleWorthy(status, { get: (n) => { const v = r.headers[n]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); } });
    const collect = (done) => { const chunks = []; r.on('data', (c) => chunks.push(c)); r.on('error', () => done(null)); r.on('end', () => done(Buffer.concat(chunks))); };
    // the copy was already sent (the app was slow): its answer, when good, is the copy from now on
    if (answered) { collect((raw) => { if (raw && worthy()) keep(raw); }); return; }
    const h = {};
    for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k) && v !== undefined) h[k] = v;
    Object.assign(h, secHeaders());
    if (embeddable(pathname)) delete h['x-frame-options'];
    h[SCHEMA_HEADER] = SCHEMA_MARKER;
    if (altHost) h['x-robots-tag'] = 'noindex';
    const cookies = [...[].concat(r.headers['set-cookie'] ?? []), ...setCookies];
    if (method === 'GET' && pathname.startsWith('/account/bookings/')) { const m = emailLinkCookie(url.toString(), proto === 'https'); if (m) cookies.push(m); }
    if (cookies.length) h['set-cookie'] = cookies;
    if (sKey && !cookies.length) keptRedirects.put(sKey, status, r.headers.location, Date.now());
    if (method === 'POST' && status < 500 && jobToken) notifyKick(pathname, env, background, (p) => runJob(p));
    const asIs = (raw) => { if (answered || res.headersSent) return; answered = true; h['content-length'] = String(raw.length); res.writeHead(status, h); res.end(method === 'HEAD' ? undefined : raw); };
    // a failed render of a public page: its last good copy when there is one, else the page that says busy and tries again by itself
    if (sKey && status >= 500) {
      collect((raw) => {
        const own = async () => {
          if (answered || res.headersSent) return;
          if (!html) return asIs(raw ?? Buffer.alloc(0));
          answered = true;
          const busy = busyPage(); busy.headers.delete(STALE_HEADER);   // no copy was sent
          htmlOut(503, { ...h, ...Object.fromEntries(busy.headers) }, Buffer.from(await busy.arrayBuffer()));
        };
        serveCopy('error').then((ok) => { if (!ok) own(); }, own);
      });
      return;
    }
    if (!html) {
      answered = true; res.writeHead(status, h);
      // REQ-561: a good sitemap file is kept as it streams (sent on at once, stored when it ends)
      if (smKey && method === 'GET' && status === 200 && /xml/.test(String(r.headers['content-type'] || '')) && !r.headers['set-cookie']) {
        const chunks = []; let ok = true;
        r.on('data', (c) => chunks.push(c)); r.on('error', () => { ok = false; }); res.on('close', () => { if (!res.writableFinished) ok = false; });
        r.on('aborted', () => { ok = false; });
        // only a whole file (it ends with its closing tag): a file cut short by a failed read is never kept
        r.on('end', () => { const b = Buffer.concat(chunks); if (ok && /<\/(urlset|sitemapindex)>\s*$/.test(b.subarray(-40).toString('utf8'))) sitemaps.put(smKey, b).catch(() => undefined); });
      }
      r.pipe(res); return;
    }
    if (answered || res.headersSent) { r.resume(); return; }
    answered = true;
    const send = (page) => streamHtml(res, { method, status, h, pathname, proto, cookieHeader: head('cookie'), geo }, page, (raw) => { if (raw && worthy()) keep(raw); });
    // REQ-1343: a 404 page Next.js left empty is sent finished
    if (status === 404) drawn404(r, INNER).then(send); else send(r);
  }, () => {
    if (slow) clearTimeout(slow);
    const starting = () => {
      if (answered || res.headersSent) return;
      answered = true;
      res.crawlCause = 'down';
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5', ...secHeaders() });
      res.end('Starting');
    };
    serveCopy('error').then((ok) => { if (!ok) starting(); }, starting);
  });
}

const PRIVATE_PREFIX = /^\/(api|admin|staff|account|owner|investor|book|sign|auth|partners\/portal|_next|files|d|r|go)(\/|$)/;
const publicPage = (p) => !PRIVATE_PREFIX.test(p) && /^\/[A-Za-z0-9/._~%-]*$/.test(p);
/** REQ-785: what a verified crawler got, counted when the answer ends or the crawler hangs up. */
function watchCrawler(req, res) {
  const ua = String(req.headers['user-agent'] || '');
  const engine = crawlEngine(ua);
  const ai = aiBot(ua);
  if (ai) res.on('close', () => { try { aiBotWatch.record(ai, res.statusCode || 0); } catch { /* ignore */ } });
  if (!engine) return;
  const t0 = Date.now();
  res.on('close', () => {
    const ms = Date.now() - t0;
    const ip = String(req.headers['cf-connecting-ip'] || '');
    isSearchCrawler(ip, ua).then((ok) => {
      if (!ok) return;
      const status = res.statusCode || 0;
      const aborted = !res.writableFinished;
      const host = String(req.headers.host || '');
      const p = String(req.url || '/').split('?')[0];
      crawlWatch.record({ engine, status, ms, path: p, aborted, cause: status >= 500 ? (res.crawlCause ?? 'app') : null, copy: res.crawlCopy === true });
      // only a public page a crawler may read (the long-tail and core pages), never the API, portals or sign-in
      if ((status >= 500 || aborted) && req.method === 'GET' && !String(req.url || '').includes('?') && host && !host.includes('/') && publicPage(p)) rewarm.add(`${host}${p}`);
    }, () => undefined);
  });
}

// REQ-834 (zero server errors through a deploy, Dec 12): the port opens only once the app answers, so Caddy never sends a
// request to a site still starting (it is refused at once and goes to the other container, or waits for this one); on
// SIGTERM the port closes, every request already in flight finishes (up to DRAIN_MS) and only then the app stops. Before,
// the app was stopped at the signal and requests in flight ended as 502s (about 3 for crawlers on every deploy).
const DRAIN_MS = Number(process.env.DRAIN_MS || 25_000);
let draining = false;
const inFlight = new Set();
const server = http.createServer((req, res) => {
  if (draining) res.setHeader('connection', 'close');
  inFlight.add(res);
  res.on('close', () => { inFlight.delete(res); if (draining) server.closeIdleConnections(); });
  watchCrawler(req, res);
  handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500, secHeaders()); res.end(); });
});
waitReady().then(() => { if (!draining) server.listen(PORT, startCron); });
function drain(sig) {
  if (draining) return;
  draining = true;
  log(`${sig}: no new requests; the ones in flight finish first (at most ${DRAIN_MS / 1000} s)`);
  listener?.stop().catch(() => undefined);
  // a response not yet started closes its connection when done, so Caddy never reuses a socket that is about to close
  for (const res of inFlight) if (!res.headersSent) res.setHeader('connection', 'close');
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    app.removeAllListeners('exit'); app.on('exit', () => process.exit(0)); app.kill('SIGTERM'); setTimeout(() => process.exit(0), 3_000).unref();
  };
  if (server.listening) server.close(stop); else stop();
  server.closeIdleConnections();
  setTimeout(stop, DRAIN_MS).unref();
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => drain(sig));
