#!/usr/bin/env node
// REQ-1323: the local site's answers, kept in a folder, so a check on a Mac needs no site and no database (these Macs did not
// get through a Simulator's first start with both beside it, Dec 23). Seeded local people only: never the live site.
//   node scripts/answers.mjs record --dir build/answers --up http://localhost:3000 --port 4610 [--web dist]   passes on and keeps
//   node scripts/answers.mjs replay --dir build/answers --port 3000 [--web dist]                              answers from the folder
// An answer belongs to a person (their sign-in), an address and what was sent with it.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const API = '/api/m/v1'; const LOCAL = '/_local/vehicle-public/'; const SITE = '@@SITE@@'; const LIVE = 'https://carmacars.ca';
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 24);
const bodyOf = (req) => new Promise((done) => { const all = []; req.on('data', (d) => all.push(d)); req.on('end', () => done(Buffer.concat(all))); });
const json = (b) => { try { return JSON.parse(b.toString('utf8')); } catch { return null; } };
// companies the migrations carry by name: none may stand in a film or a check
const made = (s) => s.replace(/\b01 Motors( Inc\.?)?/g, 'Partner fleet 1').replace(/\bSauga City( Rentals)?/g, 'Partner fleet 2');
const isText = (t) => /json|text|xml|javascript/.test(t);

/** what a request asks: the exact question, and the looser one that a changed clock or a phone's own size still matches */
function question(req, body, person) {
  const u = new URL(req.url, 'http://x'); u.searchParams.sort();
  const j = json(body); const what = ['path', 'url', 'href', 'tab', 'number', 'id', 'slug'].filter((k) => u.searchParams.has(k)).map((k) => `${k}=${u.searchParams.get(k)}`);
  const who = req.headers.authorization ? person ?? '?' : '';
  return {
    exact: `${who} ${req.method} ${u.pathname}${u.search}${body.length ? ` ${sha(body)}` : ''}`,
    loose: `${who} ${req.method} ${u.pathname} ${what.join('&')}${j?.action ? ` ${j.kind} ${j.action}` : ''}`
  };
}
/** the app's web export, for a browser on the same port */
function page(web, req, res) {
  const u = decodeURIComponent(req.url.split('?')[0]); const at = path.join(web, path.normalize(u));
  const f = [at, `${at}.html`].find((x) => existsSync(x) && statSync(x).isFile()) ?? path.join(web, 'index.html');
  res.writeHead(200, { 'content-type': TYPE[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); res.end(readFileSync(f));
}
const ofSite = (u) => /^\/(api|_local|sample-photos|addon-photos|photos|site-plates|cutout|_next\/image|brand|media)\b/.test(u);
const PICTURE = /(?<=["'(]|localhost:\d+)\/(?:_local\/vehicle-public|sample-photos|addon-photos|photos|site-plates|brand)\/[^"'\\ )?]+\.(?:svg|jpe?g|png|webp)/g;
const listen = (server, port) => new Promise((done) => { server.listen(port, () => done(server)); });

export function record({ dir, up, port, web }) {
  mkdirSync(path.join(dir, 'files'), { recursive: true });
  const people = new Map(); const pictures = new Set(); // access token to email; the pictures asked for
  return listen(createServer(async (req, res) => {
    if (web && !ofSite(req.url)) return page(web, req, res);
    const body = await bodyOf(req); const token = req.headers.authorization?.replace(/^Bearer /, '');
    const { host, connection, 'content-length': _n, 'accept-encoding': _e, ...headers } = req.headers;
    // the phone app names no website it comes from; a browser does, and the site refuses a sign-in from another one
    for (const k of Object.keys(headers)) if (/^(origin|referer|sec-)/.test(k)) delete headers[k];
    // the answers are for the iPhone app, though a browser asks
    for (const k of Object.keys(headers)) if (/^(origin|referer|sec-)/.test(k)) delete headers[k];
    if (headers['x-carmacars-app']) headers['x-carmacars-app'] = headers['x-carmacars-app'].replace('android', 'ios');
    let r; try {
      const ask = () => fetch(up + req.url, { method: req.method, headers, body: body.length ? body : undefined, redirect: 'manual' });
      // the site's public pages as they are live: their scenes have the fleet's own cars, the seeded ones have none (Home stood black)
      r = req.method === 'GET' && req.url.startsWith(`${API}/content/`) ? await fetch(LIVE + req.url).then((x) => (x.ok ? x : null), () => null) : null;
      r ??= await ask();
      // six people at once: "too many" is asked again, else the walk finds a page with no answer
      for (let n = 0; n < 4 && req.method === 'GET' && (r.status === 429 || r.status >= 500); n += 1) { await new Promise((d) => { setTimeout(d, 3000); }); r = await ask(); }
      // a photo real-photos.mjs gave a sample car: the public one
      if (r.status >= 400 && req.url.startsWith(LOCAL)) r = await fetch(`${LIVE}/storage/v1/object/public/vehicle-public/${req.url.slice(LOCAL.length)}`);
      if (r.status >= 400 && req.url.startsWith('/photos/')) r = await fetch(LIVE + req.url);
    } catch { res.writeHead(502); res.end(); return undefined; }
    const type = r.headers.get('content-type') ?? ''; let out = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, { 'content-type': type, 'cache-control': 'no-store', ...(r.headers.get('location') ? { location: r.headers.get('location') } : {}) }); res.end(out);
    const said = isText(type) ? json(out) : null; const email = /\/auth\/(sign-in|refresh)$/.test(req.url) ? json(body)?.email ?? people.get(json(body)?.refresh_token) : null;
    if (email && said?.data?.access_token) { people.set(said.data.access_token, email); people.set(said.data.refresh_token, email); }
    if (r.status >= 500 || r.status === 429) { console.log(`NOT KEPT ${r.status} ${req.method} ${req.url.split('?')[0]}`); return undefined; }
    // a phone shows more of a list than the browser that asked: every picture an answer names is kept too
    if (/json/.test(type)) for (const [at] of out.toString('utf8').matchAll(PICTURE)) if (!pictures.has(at)) { pictures.add(at); setTimeout(() => { void fetch(`http://localhost:${port}${at}`).then((x) => x.arrayBuffer()).catch(() => {}); }, pictures.size * 40); }
    if (isText(type)) out = Buffer.from(out.toString('utf8').replaceAll(up, SITE).replaceAll(`http://localhost:${port}`, SITE));
    const file = sha(out); writeFileSync(path.join(dir, 'files', file), out);
    const q = question(req, body, people.get(token));
    if (email) q.exact = q.loose = `sign-in ${email}`;
    appendFileSync(path.join(dir, 'index.jsonl'), `${JSON.stringify({ ...q, status: r.status, type, file, location: r.headers.get('location') ?? undefined })}\n`);
    return undefined;
  }), port);
}

/** a conversation long enough to scroll, whatever the seed holds */
function longer(o) {
  if (!o || typeof o !== 'object') return;
  for (const k of ['items', 'messages']) if (Array.isArray(o[k]) && o[k].length && o[k].every((m) => m && typeof m.body === 'string')) {
    const at = o[k]; o[k] = Array.from({ length: 40 }, (_, i) => ({ ...at[i % at.length], id: `long-${i}`, body: `Message ${i + 1}: some words long enough for a line or two of text.` }));
    return;
  }
  Object.values(o).forEach(longer);
}

/** Answers from the folder. `log` holds every question of the app with its time, in order: { t, ask, status }.
 *  `photos` (film-photos.mjs): real car photos in place of the drawings. `mine(req, body)`: an answer made up by the check itself. */
export async function replay({ dir, port, web, photos, mine }) {
  const exact = new Map(); const loose = new Map(); const people = new Map(); const log = [];
  for (const l of readFileSync(path.join(dir, 'index.jsonl'), 'utf8').split('\n').filter(Boolean)) {
    const a = JSON.parse(l); exact.set(a.exact, a); loose.set(a.loose, a);
    if (a.exact.startsWith('sign-in ')) { const s = json(readFileSync(path.join(dir, 'files', a.file)))?.data; if (s) for (const t of [s.access_token, s.refresh_token]) people.set(t, a.exact.slice(8)); }
  }
  const server = await listen(createServer(async (req, res) => {
    if (photos && req.url.startsWith('/sample-photos/film/')) { const b = await photos.bytes(req.url).catch(() => null); res.writeHead(b ? 200 : 404, { 'content-type': 'image/jpeg' }); res.end(b ?? undefined); return undefined; }
    if (web && !ofSite(req.url)) return page(web, req, res);
    const body = await bodyOf(req); const signIn = /\/auth\/(sign-in|refresh)$/.test(req.url);
    const own = mine?.(req, body); if (own) { log.push({ t: Date.now(), ask: `${req.method} ${req.url}`, status: 200 }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(own)); return undefined; }
    const q = question(req, body, people.get(req.headers.authorization?.replace(/^Bearer /, '')));
    if (signIn) q.exact = q.loose = `sign-in ${json(body)?.email ?? people.get(json(body)?.refresh_token)}`;
    const a = exact.get(q.exact) ?? loose.get(q.loose);
    log.push({ t: Date.now(), ask: q.exact, status: a?.status ?? 404 });
    if (!a) { res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, code: 'not_found', message: 'Not in this check.' })); return undefined; }
    let out = readFileSync(path.join(dir, 'files', a.file)); const here = `http://localhost:${port}`;
    if (isText(a.type)) {
      let s = out.toString('utf8').replaceAll(SITE, here); if (/json/.test(a.type)) s = made(s); if (photos && /json/.test(a.type)) s = await photos.swap(s); const j = json(Buffer.from(s));
      // the kept sign-in lasts for the whole check
      if (signIn && j?.data?.expires_at) j.data.expires_at = Math.round(Date.now() / 1000) + 30 * 86400;
      if (j && /chat|thread|message/i.test(a.loose)) longer(j);
      out = j ? JSON.stringify(j) : s;
    }
    res.writeHead(a.status, { 'content-type': a.type, 'cache-control': 'no-store', ...(a.location ? { location: a.location.replaceAll(SITE, here) } : {}) }); res.end(out);
    return undefined;
  }), port);
  return { log, server, api: API };
}

if (process.argv[1]?.endsWith('/answers.mjs')) {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
  const o = { dir: arg('dir', 'build/answers'), up: arg('up', 'http://localhost:3000'), port: Number(arg('port', '3000')), web: arg('web') };
  await (process.argv[2] === 'record' ? record(o) : replay(o)); console.log(`${process.argv[2]} on ${o.port}`);
}
