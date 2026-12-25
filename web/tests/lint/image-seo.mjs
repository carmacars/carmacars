// REQ-1333: the pictures of the live public pages against the rules of src/features/seo/image-audit.ts. Reads the main pages, a
// sample of car, landing and guide pages, and the first photos of the car sitemap. Run every night by audits.yml (job budget).
//   BASE_URL=https://carmacars.ca node --experimental-strip-types tests/lint/image-seo.mjs
import { altProblems, fileProblem, imagesOf } from '../../src/features/seo/image-audit.ts';

const base = (process.env.BASE_URL || 'https://carmacars.ca').replace(/\/$/, '');
const get = async (u) => { const r = await fetch(u.startsWith('http') ? u : base + u, { headers: { 'user-agent': 'Mozilla/5.0 carmacars-image-check', accept: 'image/webp,text/html,*/*' }, signal: AbortSignal.timeout(60_000) });
  return { status: r.status, type: (r.headers.get('content-type') ?? '').split(';')[0], body: Buffer.from(await r.arrayBuffer()) }; };
const text = async (u) => (await get(u)).body.toString('utf8');
async function each(list, n, f) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await f(x); })); }

const pick = (xml, n) => { const u = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname); const s = Math.max(1, Math.floor(u.length / n)); return u.filter((_, i) => i % s === 0).slice(0, n); };
const cars = await text('/sitemap-cars.xml');
const pages = ['/', '/cars', '/list-your-car', '/body-shop', '/chauffeur', '/accident-help', ...pick(cars, 12), ...pick(await text('/sitemap-landing.xml'), 6), ...pick(await text('/sitemap-guides.xml'), 3)];
const bad = [], files = new Set([...cars.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((_, i) => i % 40 === 0).slice(0, 12));
await each([...new Set(pages)], 4, async (p) => {
  const r = await get(p);
  if (r.status !== 200) { bad.push(`${p}: the page answers ${r.status}`); return; }
  const imgs = imagesOf(r.body.toString('utf8'));
  for (const b of altProblems(imgs)) bad.push(`${p}: ${b}`);
  for (const i of imgs) if (i.url.startsWith('/') || i.url.startsWith(base)) files.add(i.url);
});
await each(files, 4, async (u) => { const r = await get(u).catch(() => ({ status: 0, type: '', body: Buffer.alloc(0) })); const b = fileProblem(u.startsWith('http') ? u : base + u, { status: r.status, type: r.type, bytes: r.body.length }); if (b) bad.push(`${u}: ${b}`); });
console.log(`${new Set(pages).size} pages, ${files.size} pictures, ${bad.length} problems`);
for (const b of bad.slice(0, 40)) console.log(`::error title=image search::${b}`);
process.exit(bad.length ? 1 : 0);
