// No SEO page ever runs off the side of the screen (REQ-815, the owner, Dec 6 08:02: "the text floods off the side of the screen, which
// should never happen ... I don't want to ever see that again"). Reads the site's sitemaps, groups the URLs by shape (the
// path with its slugs as wildcards), and opens the first page of each shape plus the ones with the longest paths (long model
// and place names break layouts first). Each page is measured at 375 and 1440 with the stylesheet's `overflow-x: clip`
// safety net lifted, so the cause is found, not hidden. It fails on:
//   - a page wider than the window (any element past the right edge, outside a fixed box or a scroller),
//   - text cut off inside its own box (a block whose text is wider than the box and the box clips it, with no ellipsis),
//   - on a phone, a box in the page's data parts that scrolls sideways (a wide table) unless it is a scroll-snap carousel,
//   - any of these once a 90-character unbroken word is added to the page's text (the long web address case).
// The same script is the kit's bin/seo-overflow.mjs (almashdev/almash); keep the two in step.
//   BASE_URL=http://localhost:3000 node tests/lint/seo-overflow.mjs [--per-shape 3] [--max-pages 120] [--urls a,b] [--scope '.css, .list']
import fs from 'node:fs';
import { chromium } from '@playwright/test';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/opt/pw-browsers')) process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const PER_SHAPE = Number(arg('--per-shape', '3'));
const MAX_PAGES = Number(arg('--max-pages', '120'));
const MAX_FILES = Number(arg('--max-files', '40'));
const EXTRA = (arg('--urls', '') ?? '').split(',').filter(Boolean);
const WIDTHS = [375, 1440];
// the page parts whose text comes from data (the SEO and car page bodies): the long-word pass adds its word only here
const SCOPE = arg('--scope', '.p-landing, .p-vehicle, .p-car, .p-fleet, .sk, .vz, .kit-text');

const get = async (u) => { const r = await fetch(u, { redirect: 'follow' }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.text(); };
const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
// the site's own path for a sitemap URL (sitemaps name the live origin; the check runs against BASE)
const local = (u) => { try { const x = new URL(u); return BASE + x.pathname + x.search; } catch { return null; } };

async function sitemapUrls() {
  const robots = await get(`${BASE}/robots.txt`).catch(() => '');
  const queue = [...robots.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => local(m[1])).filter(Boolean);
  if (!queue.length) queue.push(`${BASE}/sitemap.xml`);
  const seen = new Set(); const pages = []; let files = 0;
  while (queue.length && files < MAX_FILES) {
    const f = queue.shift(); if (seen.has(f)) continue; seen.add(f); files++;
    const xml = await get(f).catch(() => '');
    for (const u of locs(xml)) { const l = local(u); if (!l) continue; (/<sitemapindex/.test(xml) ? queue : pages).push(l); }
  }
  return pages;
}

// a shape is the path with every slug after the first segment as a wildcard: /cars/toyota/rav4/2023 -> /cars/*/*/*
const shape = (u) => { const p = new URL(u).pathname.split('/').filter(Boolean); return '/' + p.map((s, i) => (i === 0 ? s : '*')).join('/'); };

function sample(urls) {
  const by = new Map();
  for (const u of urls) { const k = shape(u); (by.get(k) ?? by.set(k, []).get(k)).push(u); }
  const out = [];
  for (const list of by.values()) {
    const longest = [...list].sort((a, b) => b.length - a.length);
    for (const u of [list[0], ...longest]) { if (out.filter((x) => shape(x) === shape(u)).length >= PER_SHAPE) break; if (!out.includes(u)) out.push(u); }
  }
  return out.slice(0, MAX_PAGES);
}

/** What runs off the edge on this page, or an empty list. */
async function measure(page) {
  const net = await page.addStyleTag({ content: 'html, body { overflow-x: visible !important; }' }).catch(() => null);
  try {
    return await page.evaluate((scope) => {
      const w = window.innerWidth; const bad = [];
      const name = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${String(e.getAttribute('class') ?? '').trim() ? '.' + String(e.getAttribute('class')).trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
      const text = (e) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const scroller = (cs) => cs.overflowX === 'auto' || cs.overflowX === 'scroll';
      const inside = (e) => {
        for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.position === 'fixed' || scroller(cs)) return true;
          if (cs.overflowX !== 'visible' && a !== document.body && a.getBoundingClientRect().right <= w + 0.5) return true;
        }
        return getComputedStyle(e).position === 'fixed';
      };
      if (document.documentElement.scrollWidth > w) {
        const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > w + 0.5 && getComputedStyle(e).visibility !== 'hidden' && !inside(e); })
          .filter((e, _i, all) => !all.some((o) => o !== e && e.contains(o)));
        for (const e of wide.slice(0, 4)) bad.push(`past the edge: ${name(e)} right=${Math.round(e.getBoundingClientRect().right)} "${text(e)}"`);
        if (!wide.length) bad.push(`page ${document.documentElement.scrollWidth - w}px wider than the window (a pseudo-element or animation)`);
      }
      // text cut off by a clipping box (overflow hidden or clip, not a scroller, not an ellipsis): a block holding text whose
      // right edge passes the box's right edge, or a clipping box whose own text is wider than it. 1px boxes are screen-reader text.
      const clipper = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (scroller(cs) || cs.position === 'fixed') return null; if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && a.clientWidth > 2) return a; } return null; };
      const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const seen = new Set();
      for (const e of document.querySelectorAll('body *')) {
        if (bad.length > 8) break;
        if (!own(e)) continue;
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.textOverflow === 'ellipsis' || e.getBoundingClientRect().width <= 2) continue;
        if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && e.scrollWidth > e.clientWidth + 1) { bad.push(`text cut off: ${name(e)} ${e.scrollWidth}px in ${e.clientWidth}px "${text(e)}"`); continue; }
        const c = clipper(e); if (!c || seen.has(c)) continue;
        if (getComputedStyle(c).textOverflow === 'ellipsis') continue;
        if (e.getBoundingClientRect().right > c.getBoundingClientRect().right + 1 && e.getBoundingClientRect().left < c.getBoundingClientRect().right) { seen.add(c); bad.push(`text cut off by ${name(c)}: ${name(e)} "${text(e)}"`); }
      }
      // a box in the page's data parts that scrolls sideways hides text past its edge on a phone (a wide table read as text cut
      // off, Dec 6); carousels (scroll-snap) are meant to scroll
      if (w < 768) for (const e of document.querySelectorAll(`:is(${scope}) *`)) {
        const cs = getComputedStyle(e);
        if (!scroller(cs) || cs.scrollSnapType !== 'none' || e.clientWidth <= 2 || e.closest('nav')) continue; // a strip of page links scrolls by design
        if (e.scrollWidth > e.clientWidth + 1) bad.push(`scrolls sideways: ${name(e)} ${e.scrollWidth}px in ${e.clientWidth}px "${text(e)}"`);
        if (bad.length > 8) break;
      }
      return bad;
    }, SCOPE);
  } finally { await net?.evaluate((e) => e.remove()).catch(() => {}); }
}

const urls = [...EXTRA.map((u) => (u.startsWith('http') ? u : BASE + u)), ...sample(await sitemapUrls())];
if (!urls.length) { console.error('seo-overflow: no pages found in the sitemaps'); process.exit(1); }
const browser = await chromium.launch();
const fails = [];
for (const width of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const u of urls) {
    const r = await page.goto(u, { waitUntil: 'load', timeout: 60000 }).catch((e) => ({ status: () => String(e.message).slice(0, 80) }));
    if (r?.status?.() !== 200) { fails.push(`${u} at ${width}: answered ${r?.status?.()}`); continue; }
    for (const b of await measure(page)) fails.push(`${u.replace(BASE, '')} at ${width}: ${b}`);
    // the worst text real data brings (a long web address, a part number): one unbroken 90-character word added to every
    // paragraph, list item, heading and term of the page's data parts (--scope); a box that cannot wrap it shows here even when the test data is short
    if (width === WIDTHS[0]) {
      await page.evaluate((scope) => { for (const e of [...document.querySelectorAll(`:is(${scope}) :is(p, li, dt, dd, h1, h2, h3, h4, figcaption)`)].slice(0, 600)) e.append(' https://example.test/' + 'a'.repeat(70)); }, SCOPE);
      for (const b of await measure(page)) fails.push(`${u.replace(BASE, '')} at ${width} with a long word in the text: ${b}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`seo-overflow: ${urls.length} pages x ${WIDTHS.join(' and ')}, ${fails.length} problem(s)`);
for (const f of fails) console.log(`  ${f}`);
process.exit(fails.length ? 1 : 0);
