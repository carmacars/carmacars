// The index coverage report (release 28, B7; migration 0564): a sample of the site's addresses inspected with Search
// Console's URL Inspection API, counted by coverage state (indexed, crawled not indexed, discovered not indexed, other)
// and by kind of page, to see whether the indexed count moves. The gsc workflow runs it after the sitemaps step.
//
//   AT=<token> SITE=sc-domain:carmacars.ca INSPECT=150 OUT=coverage.json node --experimental-strip-types web/scripts/gsc-coverage.mjs
//
// The sample: 4 in 10 from the main pages; of the rest a third from the priority sitemap, the others spread over the place and vehicle
// files, so every run looks at a different slice. The API allows 2,000 inspections a day per property; the workflow's
// eight runs a day at 150 stay under it. Never prints the token.
import fs from 'node:fs';
import { coverageBucket, coverageShares, emptyBuckets, knownPages, knownPageState, missingPaths, pageKind, pickSample, rotate } from '../src/features/seo/coverage.ts';

const AT = process.env.AT ?? '';
const SITE = process.env.SITE ?? '';
const BASE = (process.env.BASE ?? 'https://carmacars.ca').replace(/\/$/, '');
const N = Math.min(Number(process.env.INSPECT ?? 150), 250);
const UA = 'CarmaCars crawl check (gsc workflow)';
const locs = (xml) => [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
const get = async (u) => { try { const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) }); return r.ok ? await r.text() : ''; } catch { return ''; } };

if (!AT || !SITE || N <= 0) { console.log('::notice title=coverage::nothing to inspect (no token, no property or INSPECT=0)'); process.exit(0); }
const index = locs(await get(`${BASE}/sitemap.xml`));
const priorityFiles = index.filter((u) => /sitemap-priority/.test(u));
const otherFiles = index.filter((u) => !/sitemap-priority/.test(u));
const priority = [];
for (const f of priorityFiles.slice(0, 3)) priority.push(...locs(await get(f)).filter((u) => !u.endsWith('.xml')));
// the long tail: a few files chosen by the hour, so each run looks at another slice
const hour = Math.floor(Date.now() / 3_600_000);
const tail = [];
for (let i = 0; i < Math.min(4, otherFiles.length); i++) {
  const f = otherFiles[(hour * 7 + i * 13) % otherFiles.length];
  const inner = locs(await get(f));
  // an index file lists more files: take one of them
  if (inner.length && inner.every((u) => u.endsWith('.xml'))) tail.push(...locs(await get(inner[(hour + i) % inner.length])));
  else tail.push(...inner);
}
// REQ-1512: the main pages (landing pages, cars, guides, site pages), 4 in 10 of the run, so each is asked every day or two: the search
// week (app.job_seo_week) counts these, because the rest of the sample is another slice each time and cannot be compared
const core = [];
for (const f of index.filter((u) => /\/sitemap-(landing|cars|guides|pages)\.xml$/.test(u))) core.push(...locs(await get(f)).filter((u) => !u.endsWith('.xml') && !core.includes(u)));
const mainPages = rotate(core, Math.round(N * 0.4), hour);
const coreSet = new Set(core);
const sample = [...mainPages, ...pickSample(priority, tail.filter((u) => !u.endsWith('.xml')), N - mainPages.length, hour).filter((u) => !mainPages.includes(u))];
// REQ-079: the stored 404s and 5xx (MISSING), 30 a run, the longest unread first: Google's own answer replaces the old error
const stored = process.env.MISSING && fs.existsSync(process.env.MISSING) ? missingPaths(fs.readFileSync(process.env.MISSING, 'utf8')) : [];
sample.unshift(...stored.slice(0, 30).map((p) => BASE + p).filter((u) => !sample.includes(u)));

const prioritySet = new Set(priority);
const byState = {}, byKind = {}, byBucket = emptyBuckets(), byPart = { priority: emptyBuckets(), tail: emptyBuckets() };
let errors = 0, done = 0;
const urls = [];
// 1860: the sitemap file name Google lists for the page (the API names the sitemaps that contain it)
const sitemapOf = (st) => { const m = Array.isArray(st.sitemap) ? st.sitemap[0] : null; try { return m ? new URL(m).pathname.slice(1) : null; } catch { return null; } };
for (const url of sample) {
  try {
    const r = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST', headers: { authorization: `Bearer ${AT}`, 'content-type': 'application/json' },
      body: JSON.stringify({ inspectionUrl: url, siteUrl: SITE }), signal: AbortSignal.timeout(30_000)
    });
    if (r.status === 429) { console.log('::warning title=coverage::the inspection quota is used for today; stopping'); break; }
    if (!r.ok) { errors++; continue; }
    const j = await r.json();
    const st = j?.inspectionResult?.indexStatusResult ?? {};
    const state = st.coverageState ?? 'Unknown';
    // 1103: the bucket from the verdict and the state (any indexed state, "URL is unknown to Google" apart)
    const b = coverageBucket(state, st.verdict ?? null);
    byState[state] = (byState[state] ?? 0) + 1;
    byBucket[b]++;
    byPart[prioritySet.has(url) ? 'priority' : 'tail'][b]++;
    const k = pageKind(new URL(url).pathname);
    byKind[k] ??= emptyBuckets();
    byKind[k][b]++;
    // 1860: the page itself, for the SEO page (by sitemap) and for IndexNow when it is not indexed
    { const u = new URL(url); if (!u.search) urls.push({ path: u.pathname.length > 1 ? u.pathname.replace(/\/$/, '') : u.pathname, state, bucket: b, sitemap: sitemapOf(st) ?? (prioritySet.has(url) ? 'sitemap-priority' : null), core: coreSet.has(url), last_crawl: st.lastCrawlTime ?? null }); }
    done++;
  } catch { errors++; }
}
// r50 hotfix 2: the pages Google shows in search (PAGES: the gsc-pages.mjs file of this run), checked on the live site
// (no inspection quota). A 404, or a 5xx twice, is stored as an error: the self-healing finds it (4800). REQ-785: a 410 and
// a 404 of a page gone on purpose (a place outside Ontario, a model year before 2005) are not errors.
let known = 0, gone = 0;
if (process.env.PAGES && fs.existsSync(process.env.PAGES)) {
  const paths = knownPages(JSON.parse(fs.readFileSync(process.env.PAGES, 'utf8')).rows ?? [], Number(process.env.KNOWN ?? 400));
  const status = async (p) => { try { return (await fetch(BASE + p, { headers: { 'user-agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(30_000) })).status; } catch { return 0; } };
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < paths.length) {
      const p = paths[i++];
      let s = await status(p);
      // REQ-1059: a 5xx is asked twice more, 5 then 15 seconds later; a "Busy" 503 of the long-tail gate (this check runs
      // 6 at once against a gate of 6) was stored as a Google server error for /cars/chevrolet/express
      for (const wait of [5_000, 15_000]) { if (s < 500 && s !== 0) break; await new Promise((r) => setTimeout(r, wait)); s = await status(p); }
      known++;
      const k = knownPageState(s, p);
      if (k) { gone++; urls.push({ path: p, state: k.state, bucket: k.bucket, sitemap: null, last_crawl: null }); }
    }
  }));
  console.log(`::notice title=coverage::${known} pages Google shows checked on the site: ${gone} answered 404, 410 or 5xx (stored as errors for the self-healing)`);
}
// 7404: the stored 404s and, since 7426, 5xx (MISSING: a JSON list of paths) asked again on the live site, redirects followed: the ones that answer are
// handed back (live_ok), so a page that works again closes its incident
const liveOk = [];
if (stored.length) {
  const paths = stored;
  for (const p of paths) {
    let s = 0;
    try { s = (await fetch(BASE + p, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) })).status; } catch { /* no answer: asked again next run */ }
    if (s >= 200 && s < 300) liveOk.push(p);
  }
  console.log(`::notice title=coverage::${paths.length} stored errors asked again on the site: ${liveOk.length} answer now, ${paths.length - liveOk.length} still failing${paths.length > liveOk.length ? ` (${paths.filter((p) => !liveOk.includes(p)).slice(0, 10).join(' ')})` : ''}`);
}
const out = { live_ok: liveOk, inspected: done, by_state: byState, by_kind: byKind, by_bucket: byBucket, by_part: byPart, errors, urls, known_checked: known, known_gone: gone };
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out));
const sh = coverageShares(byBucket);
const share = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
console.log(`::notice title=coverage::${done} inspected, ${sh.known} known to Google: ${share(sh.indexedOfKnown)} of those indexed (${byBucket.indexed}), ${byBucket.crawled} crawled not indexed, ${byBucket.discovered} discovered not indexed, ${byBucket.unknown} unknown to Google (${errors} errors)`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = Object.entries(byKind).map(([k, v]) => `| ${k} | ${v.indexed} | ${v.crawled} | ${v.discovered} | ${v.unknown} | ${v.other} |`).join('\n');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Index coverage (sample of ${done})\n\n| Kind | Indexed | Crawled, not indexed | Discovered, not indexed | Unknown to Google | Other |\n|---|---|---|---|---|---|\n${rows}\n`);
}
