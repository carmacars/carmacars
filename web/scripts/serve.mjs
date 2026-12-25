// Local production server: `next start` behind a small proxy that does what the Worker entry
// (custom-worker.ts) does on Cloudflare: security headers on every response, and on HTML a fresh
// nonce on every <script> plus the matching content security policy, and compression like
// Cloudflare's edge (brotli or gzip). Tests and Lighthouse run against this.
//
//   PORT=3000 node scripts/serve.mjs
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const INNER = PORT + 100;

// Same policy as src/lib/security/csp.ts (kept in step by tests/e2e/security.spec.ts).
// the partner widget (0136, csp.ts embeddable) is the one page other sites may frame
const embeddable = (p) => /^\/partner-widget\/[0-9a-f-]{36}$/.test(p);
const csp = (nonce, framed = false) => [
  "default-src 'self'", `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com`, "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", "font-src 'self'", "media-src 'self' blob: https://*.supabase.co", "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://link.com https://*.link.com https://*.r2.cloudflarestorage.com https://tiles.openfreemap.org https://challenges.cloudflare.com",
  'frame-src blob: https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com', framed ? 'frame-ancestors https:' : "frame-ancestors 'none'", "worker-src 'self'", "manifest-src 'self'", "form-action 'self'", "base-uri 'none'", "object-src 'none'"
].join('; ');
const security = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(self \"https://js.stripe.com\" \"https://*.js.stripe.com\"), usb=(), interest-cohort=()', 'cross-origin-opener-policy': 'same-origin'
};

const next = spawn(process.execPath, [path.join(WEB, 'node_modules/next/dist/bin/next'), 'start', '-p', String(INNER), '-H', '127.0.0.1'], { cwd: WEB, stdio: 'inherit', env: process.env });
process.on('SIGTERM', () => { next.kill('SIGTERM'); process.exit(0); });
process.on('SIGINT', () => { next.kill('SIGINT'); process.exit(0); });

// Files the app writes to the public photo bucket after the build (the listing pipeline's processed photos)
// live in the local storage folder; served here under the bucket's address, as the Worker serves /media.
const STORE = process.env.LOCAL_STORAGE_DIR ?? path.join(WEB, '.local-storage');
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml' };
function localPublic(req, res) {
  const u = decodeURIComponent((req.url || '').split('?')[0]);
  if (!u.startsWith('/_local/vehicle-public/') || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  const root = path.join(STORE, 'vehicle-public');
  const file = path.resolve(root, u.slice('/_local/vehicle-public/'.length));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return false;
  res.writeHead(200, { ...security, 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'public, max-age=60' });
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  return true;
}

// The same rule as the Worker entry (src/lib/security/view-as-guard.ts): while an Admin views as someone, every write
// outside the Admin portal is refused; requests for the Admin portal are marked so the Admin is themselves there.
const VIEW_AS_COOKIE = 'cc-view-as';
const isAdminArea = (p) => /^\/admin(\/|$)/.test(p);
function viewAsWriteRefused(method, pathname, cookie) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
  if (!String(cookie || '').split(';').some((p) => p.trim().startsWith(`${VIEW_AS_COOKIE}=`) && p.trim().length > VIEW_AS_COOKIE.length + 1)) return false;
  return !(isAdminArea(pathname) || pathname.startsWith('/api/view-as/') || pathname.startsWith('/api/webhooks/'));
}

// The last good copy of the public pages (0106, src/lib/edge/page-cache.ts serveEdge), as the Worker keeps it: a public
// page (no session) that answers 5xx, or not within SERVE_STALE_WAIT_MS (15 s here: a first render on this machine can
// take seconds), is answered from its last good copy (x-edge-stale), and with none by the busy page. The fresh edge
// copy is not used here (the tests read every change at once). Outside production, POST /__test/fault {path, status}
// from this machine makes the app's answer for that path a 5xx (status 0 clears it): tests/e2e/stale-on-error.spec.ts.
let pageCache = null;
try { pageCache = await import('../src/lib/edge/page-cache.ts'); } catch { /* Node without type stripping: no copies */ }
// r35: the Worker's request guard (src/lib/security/request-guard.ts): a write from another site is refused, the unused
// image optimizer answers 404
let portalGate = null;
try { portalGate = await import('../src/lib/edge/portal-gate.ts'); } catch { /* Node without type stripping: the page's own redirect */ }
let requestGuard = null;
try { requestGuard = await import('../src/lib/security/request-guard.ts'); } catch { /* Node without type stripping: the app's own checks only */ }
// r48 speed: the nonce added while the page streams (without type stripping: the whole page is read first, as before)
let nonceStream = null;
let scraperGuard = null;
try { scraperGuard = await import('../src/lib/edge/scraper-guard.ts'); } catch { /* Node without type stripping: no 410 for a deleted place */ }
try { nonceStream = await import('../src/lib/security/nonce-stream.ts'); } catch { /* the buffered path below */ }
// REQ-1319: the styles once per page, as on the company's server
let once = () => ({ push: (s) => s, end: () => '' });
try { const m = await import('../src/lib/edge/css-once.ts'); once = () => m.cssOnce(process.env.INLINE_CSS_ONCE !== '0'); } catch { /* the page as Next.js wrote it */ }
// REQ-1343: a 404 page Next.js left empty is sent finished, as on the company's server
let drawn404 = null;
try { ({ drawn404 } = await import('../src/lib/edge/drawn-404.ts')); } catch { /* the page as Next.js wrote it */ }
const finished = async (r) => (drawn404 && r.statusCode === 404 && String(r.headers['content-type'] || '').includes('text/html') ? drawn404(r, INNER) : r);
const staleStore = new Map();
const staleCache = async () => ({ match: async (k) => staleStore.get(k)?.clone(), put: async (k, r) => { staleStore.set(k, new Response(await r.arrayBuffer(), r)); } });
const faults = new Map();
const testing = () => (process.env.APP_ENV ?? '') !== 'production';
const loopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');

function testFault(req, res) {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    try {
      const { path: p, status } = JSON.parse(body || '{}');
      if (typeof p !== 'string' || !p.startsWith('/')) throw new Error('path');
      if (status) faults.set(p, Number(status)); else faults.delete(p);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ ok: true, faults: [...faults] }));
    } catch { res.writeHead(400); res.end('{"ok":false}'); }
  });
}

/** The app's answer as a web Response (the body read in full), or the fault set for this path. */
function originResponse(req, pathname, headers) {
  const status = faults.get(pathname);
  if (status) return Promise.resolve(new Response('<html><body>Internal Server Error</body></html>', { status, headers: { 'content-type': 'text/html; charset=utf-8' } }));
  return new Promise((resolve, reject) => {
    const up = http.request({ host: '127.0.0.1', port: INNER, method: 'GET', path: req.url, headers }, async (r) => {
      const chunks = [];
      const page = await finished(r);
      page.on('data', (c) => chunks.push(c));
      page.on('error', reject);
      page.on('end', () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(r.headers)) {
          if (['transfer-encoding', 'connection', 'content-length', 'keep-alive'].includes(k)) continue;
          for (const x of [].concat(v)) h.append(k, String(x));
        }
        const noBody = [101, 204, 205, 304].includes(r.statusCode);
        resolve(new Response(noBody ? null : Buffer.concat(chunks), { status: r.statusCode, statusText: r.statusMessage, headers: h }));
      });
    });
    up.on('error', reject);
    up.end();
  });
}

/** Sends a web Response as the proxy below sends the app's answers: security headers, the nonce on HTML, compression. */
async function sendResponse(req, res, out) {
  const h = { ...security };
  out.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
  const cookies = out.headers.getSetCookie?.() ?? [];
  if (cookies.length) h['set-cookie'] = cookies;
  const type = String(h['content-type'] || '');
  let body = Buffer.from(await out.arrayBuffer());
  if (type.includes('text/html')) {
    const nonce = randomBytes(16).toString('base64');
    const o = once();
    body = Buffer.from((o.push(body.toString('utf8')) + o.end()).replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`));
    h['content-security-policy'] = csp(nonce);
  }
  const accept = String(req.headers['accept-encoding'] || '');
  const enc = body.length && /\b(text|javascript|json|xml|svg|css|x-component)\b/.test(type) && !h['content-encoding'] ? (accept.includes('br') ? 'br' : accept.includes('gzip') ? 'gzip' : '') : '';
  if (enc) { h['content-encoding'] = enc; h.vary = [h.vary, 'Accept-Encoding'].filter(Boolean).join(', '); body = enc === 'br' ? zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(body); }
  h['content-length'] = body.length;
  res.writeHead(out.status, h); res.end(body);
}

const STATIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.next', 'static');
function staticFile(pathname) {
  let rel; try { rel = decodeURIComponent(pathname.slice('/_next/static/'.length)); } catch { return false; }
  // a '..' path segment only: the chunk of the /buy/[[...seg]] route has '...' in its name (Dec 5: its 404 broke every /buy page in CI)
  if (!rel || rel.split(/[\\/]/).includes('..')) return false;
  try { return fs.statSync(path.join(STATIC_DIR, rel)).isFile(); } catch { return false; }
}

http.createServer(async (req, res) => {
  if (localPublic(req, res)) return;
  const pathname = (req.url || '/').split('?')[0];
  // as the Worker (custom-worker.ts, 2026-11-06): a build file this build does not have is a plain 404, never the HTML page
  if (pathname.startsWith('/_next/static/') && !staticFile(pathname)) { res.writeHead(404, { ...security, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('Not found'); return; }
  // as the VPS server and the Worker (REQ-680): the page of a place deleted from the market (another region's code in its slug) is 410 Gone
  if (scraperGuard && (req.method === 'GET' || req.method === 'HEAD') && scraperGuard.placeRegionBit(pathname) !== null && scraperGuard.deletedPlace(pathname)) {
    const g = scraperGuard.outOfMarket(security); res.writeHead(g.status, Object.fromEntries(g.headers)); res.end(req.method === 'HEAD' ? undefined : await g.text()); return;
  }
  if (pathname === '/__test/fault' && req.method === 'POST' && testing() && loopback(req)) { testFault(req, res); return; }
  // REQ-1306: a device in customer tablet mode shows only /kiosk, as the Worker and the VPS front answer (portal-gate.ts)
  { const held = portalGate?.kioskHold(req.method, `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, { get: (n) => { const v = req.headers[n.toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : v; } });
    if (held) { res.writeHead(307, { ...security, location: held, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); res.end(); req.resume(); return; } }
  // a public page or its RSC payload without a session: through the last good copy (0106)
  const webReq = { method: req.method, url: `http://${req.headers.host || 'localhost'}${req.url}`, headers: new Headers(Object.entries(req.headers).flatMap(([k, v]) => [].concat(v).map((x) => [k, String(x)]))) };
  const sKey = pageCache && req.method === 'GET' && (String(req.headers.accept || '').includes('text/html') || req.headers.rsc === '1') ? pageCache.staleKey(webReq) : null;
  if (sKey) {
    const headers = { ...req.headers, 'accept-encoding': 'identity', 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'http' };
    delete headers['x-cc-admin-area'];
    delete headers['x-cc-path'];
    if (/^\/(admin|staff|owner|investor)(\/|$)/.test(pathname)) headers['x-cc-path'] = req.url || pathname;
    try {
      const out = await pageCache.serveEdge(webReq, null, sKey, pathname, {
        cache: staleCache, env: {}, version: 'local', origin: () => originResponse(req, pathname, headers), waitUntil: (p) => { p.catch(() => undefined); },
        waitMs: Number(process.env.SERVE_STALE_WAIT_MS ?? 15_000), giveUpMs: Number(process.env.SERVE_STALE_GIVE_UP_MS ?? 60_000), refreshAfterMs: 2_000
      });
      await sendResponse(req, res, out);
    } catch { if (!res.headersSent) { res.writeHead(502); res.end('Starting'); } }
    return;
  }
  if (req.method === 'GET' && faults.has(pathname)) {
    res.writeHead(faults.get(pathname), { ...security, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end('<html><body>Internal Server Error</body></html>');
    return;
  }
  if (requestGuard?.unusedFrameworkPath(pathname)) { res.writeHead(404, { ...security, 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found'); req.resume(); return; }
  if (requestGuard?.crossSiteWriteRefused(req.method, `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, req.headers.origin ?? null, req.headers['sec-fetch-site'] ?? null)) {
    res.writeHead(403, { ...security, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end(requestGuard.CROSS_SITE_REFUSAL); req.resume(); return;
  }
  // R48 integration: the staff portals' sign-in redirect as a real 307, as the Worker and the VPS front answer it (portal-gate.ts)
  { const signIn = portalGate?.portalSignIn(req.method, `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, { get: (n) => { const v = req.headers[n.toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : v; } });
    if (signIn) { res.writeHead(307, { ...security, location: signIn, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); res.end(); req.resume(); return; } }
  if (viewAsWriteRefused(req.method, pathname, req.headers.cookie)) {
    if (req.headers['next-action']) { res.writeHead(200, { ...security, 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-action-redirect': '/read-only;push' }); res.end(); }
    else {
      res.writeHead(403, { ...security, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('Read only. You are viewing CarmaCars as another person, so nothing can be changed. Use Exit on the red banner to go back to your own account.');
    }
    req.resume();
    return;
  }
  const headers = { ...req.headers, 'accept-encoding': 'identity', 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'http' };
  delete headers['x-cc-admin-area'];
  if (isAdminArea(pathname)) headers['x-cc-admin-area'] = '1';
  // R48: a portal page's path for its layout (src/server/portal-access.ts; portal-gate.ts PATH_HEADER), never the client's
  delete headers['x-cc-path'];
  if (/^\/(admin|staff|owner|investor)(\/|$)/.test(pathname)) headers['x-cc-path'] = req.url || pathname;
  const up = http.request({ host: '127.0.0.1', port: INNER, method: req.method, path: req.url, headers }, async (r) => {
    const h = { ...r.headers, ...security };
    // the email link's outbox row, kept through a sign-in redirect for the beacon (src/lib/track/shared.ts emailLinkCookie)
    const mm = req.method === 'GET' && pathname.startsWith('/account/bookings/') ? /[?&]m=([0-9a-f-]{36})(?:&|$)/.exec(req.url || '') : null;
    if (mm) h['set-cookie'] = [...[].concat(r.headers['set-cookie'] ?? []), `cc_m=${mm[1]}; Path=/; Max-Age=3600; SameSite=Lax`];
    const type = String(r.headers['content-type'] || '');
    const html = type.includes('text/html');
    const accept = String(req.headers['accept-encoding'] || '');
    const enc = /\b(text|javascript|json|xml|svg|css)\b/.test(type) && !r.headers['content-encoding'] ? (accept.includes('br') ? 'br' : accept.includes('gzip') ? 'gzip' : '') : '';
    const squeeze = () => (enc === 'br' ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.createGzip());
    if (enc) { h['content-encoding'] = enc; h.vary = [h.vary, 'Accept-Encoding'].filter(Boolean).join(', '); delete h['content-length']; }
    if (!html) { res.writeHead(r.statusCode, h); if (enc) r.pipe(squeeze()).pipe(res); else r.pipe(res); return; }
    // r48 speed: the page streams with its nonce added on the way (src/lib/security/nonce-stream.ts), as on the company's
    // server, so the frame and the loading skeleton paint before the slowest read is done
    if (nonceStream) {
      const nonce = randomBytes(16).toString('base64');
      const rw = nonceStream.nonceRewriter(nonce);
      const o = once();
      const dec = new StringDecoder('utf8');
      delete h['content-length']; delete h['transfer-encoding'];
      h['content-security-policy'] = csp(nonce, embeddable(pathname));
      if (embeddable(pathname)) delete h['x-frame-options'];
      res.writeHead(r.statusCode, h);
      const z = enc ? squeeze() : null;
      if (z) z.pipe(res);
      const page = await finished(r);
      const send = (s) => { if (!s) return; if (z) { z.write(s); z.flush(); } else res.write(s); };
      page.on('data', (c) => send(rw.push(o.push(dec.write(c)))));
      page.on('end', () => { send(rw.push(o.push(dec.end()) + o.end())); send(rw.end()); if (z) z.end(); else res.end(); });
      page.on('error', () => { if (z) z.end(); else res.end(); });
      return;
    }
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => {
      const nonce = randomBytes(16).toString('base64');
      const body = Buffer.from(Buffer.concat(chunks).toString('utf8').replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`));
      delete h['content-length']; delete h['transfer-encoding'];
      h['content-security-policy'] = csp(nonce, embeddable(pathname));
      if (embeddable(pathname)) delete h['x-frame-options'];
      const out = enc === 'br' ? zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : enc === 'gzip' ? zlib.gzipSync(body) : body;
      h['content-length'] = out.length;
      res.writeHead(r.statusCode, h); res.end(out);
    });
  });
  up.on('error', () => { res.writeHead(502); res.end('Starting'); });
  req.pipe(up);
}).listen(PORT, () => console.log(`serve: http://localhost:${PORT} (next on ${INNER})`));

// What the Worker's cron tick does on Cloudflare (custom-worker.ts, src/lib/edge/fleet-sig.ts): a car put on or taken
// off the site in the database alone rebuilds the fleet page, home, the model pages and the sitemaps. Here every few
// seconds (PUBLIC_REBUILD_TICK_MS, 0 turns it off); the route rebuilds only when the fleet's signature changed.
const fileEnv = {};
for (const f of ['.env', '.env.production', '.env.local']) {
  try { for (const m of fs.readFileSync(path.join(WEB, f), 'utf8').matchAll(/^([A-Z0-9_]+)=([^#\n]*)/gm)) fileEnv[m[1]] = m[2].trim(); } catch { /* not there */ }
}
const envOf = (k) => process.env[k] ?? fileEnv[k];
const TICK = Number(process.env.PUBLIC_REBUILD_TICK_MS ?? 10_000);
const secret = envOf('LINK_SIGNING_KEY') || (envOf('APP_ENV') === 'production' ? '' : envOf('LOCAL_AUTH_SECRET') || 'local-only-link-signing-key-not-for-production');
if (TICK > 0 && secret) {
  const token = createHmac('sha256', secret).update('carmacars-listing-worker-v1').digest('hex');
  const tick = () => {
    const r = http.request({ host: '127.0.0.1', port: INNER, method: 'POST', path: '/api/jobs/public-rebuild',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, (res) => res.resume());
    r.on('error', () => {});
    r.end('{"check":true}');
  };
  setInterval(tick, TICK).unref();
  // the signed copies queued as jobs (0077): on Cloudflare the Worker starts them right after the response and its cron
  // picks up the rest; here a short tick does both
  const pdfTick = () => {
    const r = http.request({ host: '127.0.0.1', port: INNER, method: 'POST', path: '/api/jobs/pdf',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, (res) => res.resume());
    r.on('error', () => {});
    r.end('{}');
  };
  setInterval(pdfTick, Number(process.env.PDF_JOBS_TICK_MS ?? 3_000)).unref();
}
