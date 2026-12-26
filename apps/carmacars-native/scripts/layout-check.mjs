#!/usr/bin/env node
// REQ-1039 (the owner, Dec 12: "the app still has a bunch of bad ui with buttons and cutoffs and bad layouts"): opens every
// tab of the app (and, with --deep, every in-app page those tabs link to) at an iPhone's width as one person, and lists
// each place where the layout is broken:
//   offscreen   words or a control that run past the screen's edge (outside a sideways scroller)
//   clipped     words cut off by a box that hides what does not fit
//   truncated   words shortened with "..." (a label or figure that does not fit its place)
//   small       a button or link under 32 pt high (a finger needs 44)
//   overlap     two controls on top of each other
//   narrow      on an iPad, a page that uses less than half of the width (REQ-1323)
//   words       two pieces of text drawn over each other (the owner, Dec 24: "has text overlapping")
//   unreadable  words nearly the colour of what is behind them (contrast under 1.6, REQ-1116)
// Runs on the app's web export beside a local site, as scripts/tap-test.mjs:
//   node scripts/layout-check.mjs --app http://localhost:4600 --who sample.renter@example.test --password <local> \
//        --paths tabs --deep 30 --out /tmp/layout
// --text 1.3 draws every word that much larger, as a phone with a larger text size does (Settings, Display, Text Size); the
// web export does not follow that setting itself. Exit 1 when anything is listed. Screens with problems are saved as pictures in --out.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600');
const who = arg('who'); const password = arg('password', process.env.TAP_PASSWORD);
const W = Number(arg('width', '393'));
const deep = Number(arg('deep', '0'));
let paths = (arg('paths', 'tabs') || '').split(',').filter(Boolean);
// --paths-file: a JSON list of app paths to open as well (every portal page, for a full pass); --all: save a picture of
// every screen and every scrolled stretch (for a person or a reviewer to look at), not only of screens with problems
if (arg('paths-file')) paths = paths.concat(JSON.parse(readFileSync(arg('paths-file'), 'utf8')));
const ALL = process.argv.includes('--all');
const out = arg('out', '/tmp/layout'); mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: 852 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const TEXT = Number(arg('text', '1'));
if (TEXT !== 1) await page.addInitScript((k) => {
  const seen = new WeakSet();
  const grow = () => { for (const e of document.querySelectorAll('[dir=auto], input, textarea')) { if (seen.has(e) || e.parentElement?.closest('[dir=auto]')) continue; seen.add(e);
    const all = [e, ...e.querySelectorAll('*')].map((x) => [x, parseFloat(getComputedStyle(x).fontSize), parseFloat(getComputedStyle(x).lineHeight)]);
    for (const [x, f, l] of all) { seen.add(x); x.style.setProperty('font-size', `${f * k}px`, 'important'); if (l) x.style.setProperty('line-height', `${l * k}px`, 'important'); } } };
  setInterval(grow, 150);
}, TEXT);
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));

async function signIn() {
  await page.goto(`${APP}/sign-in`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  if (!who) { await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {}); return; }
  await page.locator('input[type=email], input[name=email]').first().fill(who);
  if (!(await page.locator('input[type=password]').count())) { await page.getByText(/password/i).first().click().catch(() => {}); await page.waitForTimeout(800); }
  await page.locator('input[type=password]').first().fill(password ?? ''); await page.keyboard.press('Enter');
  await page.waitForTimeout(6000);
}
async function go(p) {
  if (p.startsWith('tab:')) { await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(2500); await page.getByText(p.slice(4), { exact: true }).last().click(); }
  else {
    if (!page.url().startsWith(APP)) await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.evaluate((h) => { history.pushState({}, '', h); dispatchEvent(new PopStateEvent('popstate')); }, p);
  }
  await page.waitForTimeout(4000);
}

// the checks, in the page: only what is on the screen in front (other tabs stay mounted beside it)
const inspect = () => page.evaluate(() => {
  const vw = innerWidth; const found = [];
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    for (let x = e; x; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (x.getAttribute('aria-hidden') === 'true' || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    }
    return true;
  };
  // the screen in front: the top layer at the screen's middle column decides which stack of screens counts
  // on the screen in front and in view now: what a finger at the element's middle would touch is the element (or a part
  // of it); screens behind (other tabs, the page under a pushed one) and parts below the fold are judged when scrolled to
  const front = (e) => { const r = e.getBoundingClientRect(); const x = Math.min(Math.max(r.left + r.width / 2, 1), vw - 1); const y = r.top + r.height / 2;
    if (y < 0 || y > innerHeight) return false;
    const hit = document.elementFromPoint(x, y); return !!hit && (e === hit || e.contains(hit) || hit.contains(e)); };
  const sideways = (e) => { for (let x = e.parentElement; x; x = x.parentElement) { const o = getComputedStyle(x).overflowX; if ((o === 'auto' || o === 'scroll') && x.scrollWidth > x.clientWidth + 1) return true; } return false; };
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50);
  // which screen is in front: the one whose box holds the screen's centre (off-screen tabs sit to the side)
  const els = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.left > -vw / 2 && r.left < vw && shown(e) && front(e); });
  // a booking bar or job chip on a calendar lane (data-testid lane-*): its width is its time and its height the lane's (two
  // bars a lane, a hit slop above and below on the phone that a web export does not show); its words end where its time
  // ends and are whole in its accessibility label and on a tap. Not counted as small, truncated or clipped.
  const onLane = (e) => !!e.closest('[data-testid^="lane-"]');
  for (const e of els) {
    const r = e.getBoundingClientRect(); const t = onLane(e) ? '' : ownText(e);
    if (t && (r.right > vw + 1 || r.left < -1) && !sideways(e)) found.push({ kind: 'offscreen', what: t.slice(0, 50), px: Math.round(Math.max(r.right - vw, -r.left)) });
    if (t) {
      const cs = getComputedStyle(e);
      // REQ-1116 (Dec 12: "Overview" white on the app's white hero): words in the colour of what is behind them
      const rgb = (v) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(v); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
      const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      // what is painted behind the words: the first opaque box under their middle (a title bar's colour is often a sibling)
      // a button scrolled out of a sideways row (its middle is past the screen's edge) has nothing to read against here: the
      // point under it is the page, not its own panel (Dec 19: three false "unreadable" on white words in a black hero)
      if (r.left + r.width / 2 > vw || r.left + r.width / 2 < 0) continue;
      let bg = null; let stack = document.elementsFromPoint(Math.min(Math.max(r.left + r.width / 2, 1), vw - 1), r.top + r.height / 2);
      stack = stack.slice(Math.max(0, stack.findIndex((b) => b === e || e.contains(b))));
      // see-through boxes (a dark label on a photo) are laid over the first opaque one
      const veil = [];
      for (const x of stack) { if (bg) break; const xs = getComputedStyle(x); const c = rgb(xs.backgroundColor); if (xs.backgroundImage !== 'none') break; if (c && c[3] > 0.9) bg = c; else if (c && c[3] >= 0.3) veil.push(c); }
      if (bg) for (const v of veil.reverse()) bg = [0, 1, 2].map((i) => v[i] * v[3] + bg[i] * (1 - v[3]));
      const fg = rgb(cs.color);
      if (fg && bg && fg[3] > 0.5) { const a = lum(fg), b = lum(bg); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (ratio < 1.6) found.push({ kind: 'unreadable', what: `${t.slice(0, 50)} (contrast ${ratio.toFixed(2)})` }); }
      if ((cs.webkitLineClamp && cs.webkitLineClamp !== 'none') || cs.textOverflow === 'ellipsis') { if (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) found.push({ kind: 'truncated', what: t.slice(0, 50) }); }
      else for (let x = e.parentElement, i = 0; x && i < 6; x = x.parentElement, i++) {
        const o = getComputedStyle(x); if (o.overflowX === 'auto' || o.overflowY === 'auto' || o.overflowX === 'scroll' || o.overflowY === 'scroll') break;
        if (o.overflow === 'hidden' || o.overflowX === 'hidden' || o.overflowY === 'hidden') {
          const b = x.getBoundingClientRect();
          if (r.bottom > b.bottom + 2 || r.right > b.right + 2 || r.top < b.top - 2 || r.left < b.left - 2) { found.push({ kind: 'clipped', what: t.slice(0, 50) }); break; }
        }
      }
    }
  }
  // REQ-1323: a wide iPad whose page stands in a strip at the left (the site's menu column, with the menu taken out)
  if (vw >= 768) {
    const r = els.filter((e) => ownText(e) && !e.closest('[role=tablist],[role=tab],[data-testid=bottom-bar]')).map((e) => e.getBoundingClientRect()).filter((x) => x.top > 80 && x.bottom < innerHeight - 120);
    const edge = Math.max(0, ...r.map((x) => x.right));
    if (r.length > 8 && edge < vw / 2) found.push({ kind: 'narrow', what: `the page ends at ${Math.round(edge)} of ${vw}` });
  }
  const ctl = els.filter((e) => e.matches('[role=button],[role=link],a[href],button,[role=switch],[role=tab]'));
  // a link inside a bigger link (the 44 pt line around a lone link) is tapped through that one, and a link inside a
  // sentence is a text link (Apple: inline links follow the text), so neither is listed
  const inBig = (e) => { for (let x = e.parentElement; x; x = x.parentElement) if (ctl.includes(x) && x.getBoundingClientRect().height >= 32) return true; return false; };
  const inSentence = (e) => { const t = e.closest('div'); return !!t && (t.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 3; };
  for (const e of ctl) { const r = e.getBoundingClientRect(); if (r.height < 32 && name(e) && e.getAttribute('role') !== 'switch' && !inBig(e) && !onLane(e) && !(e.tagName === 'SPAN' && inSentence(e))) found.push({ kind: 'small', what: name(e), px: Math.round(r.height) }); }
  // the part of a control its scrolling page shows (a row scrolled under the top bar is cut off by the page, not covered)
  const clipRect = (e) => { const r = e.getBoundingClientRect(); let { left, right, top, bottom } = r;
    for (let x = e.parentElement; x; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.overflow === 'visible' && cs.overflowY === 'visible' && cs.overflowX === 'visible') continue; const c = x.getBoundingClientRect(); left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
    return right - left > 0 && bottom - top > 0 ? { left, right, top, bottom } : null; };
  for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
    const a = clipRect(ctl[i]), b = clipRect(ctl[j]);
    if (!a || !b) continue;
    if (ctl[i].contains(ctl[j]) || ctl[j].contains(ctl[i])) continue;
    // a small control set on a bigger one (a heart on a photo) and the page sliding under the tab bar are by design
    const inside = (x, y) => x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
    // (the bar pinned above the tabs, data-testid bottom-bar, is chrome like the tab bar: pages scroll under it)
    const bar = (e) => e.getAttribute('role') === 'tab' || !!e.closest('[data-testid=bottom-bar]');
    if (inside(a, b) || inside(b, a) || bar(ctl[i]) || bar(ctl[j])) continue;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 4 && h > 4) found.push({ kind: 'overlap', what: `${name(ctl[i])} / ${name(ctl[j])}` });
  }
  // words over words: the drawn lines of one text against another's (a line box is taller than its letters, so 4 px is let go)
  const lines = els.filter((e) => ownText(e) && !onLane(e)).map((e) => { const box = clipRect(e); const g = document.createRange(); g.selectNodeContents(e);
    return { e, t: ownText(e).slice(0, 40), rs: box ? [...g.getClientRects()].map((q) => ({ left: Math.max(q.left, box.left), right: Math.min(q.right, box.right), top: Math.max(q.top, box.top), bottom: Math.min(q.bottom, box.bottom) })).filter((q) => q.right > q.left && q.bottom > q.top) : [] }; });
  const chrome = (e) => !!e.closest('[role=tab],[role=tablist],[data-testid=bottom-bar]');
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || chrome(a.e) !== chrome(b.e)) continue;
    if (a.rs.some((x) => b.rs.some((y) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 3 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 5))) found.push({ kind: 'words', what: `${a.t} / ${b.t}` });
  }
  const links = [...document.querySelectorAll('a[href^="/"]')].filter((a) => shown(a)).map((a) => a.getAttribute('href'));
  const seen = new Set(); return { found: found.filter((f) => { const k = f.kind + f.what; if (seen.has(k)) return false; seen.add(k); return true; }), links, title: document.title };
});
// the whole screen: scroll the front page down, checking each stretch
async function check(p) {
  const all = []; let links = [];
  for (let step = 0; step < 8; step++) {
    const r = await inspect(); all.push(...r.found); links = links.concat(r.links);
    if (ALL) await page.screenshot({ path: `${out}/${p.replace(/[^a-z0-9]+/gi, '_').slice(0, 80)}~${step}.png` });
    const moved = await page.evaluate(() => { const s = [...document.querySelectorAll('div')].filter((d) => d.scrollHeight > d.clientHeight + 20 && getComputedStyle(d).overflowY !== 'visible' && d.getBoundingClientRect().left >= 0 && d.getBoundingClientRect().left < innerWidth).sort((a, b) => b.clientHeight - a.clientHeight)[0];
      if (!s || s.scrollTop + s.clientHeight >= s.scrollHeight - 2) return false; s.scrollTop += s.clientHeight * 0.8; return true; });
    if (!moved) break; await page.waitForTimeout(600);
  }
  const seen = new Set(); const found = all.filter((f) => { const k = f.kind + f.what; if (seen.has(k)) return false; seen.add(k); return true; });
  if (found.length) await page.screenshot({ path: `${out}/${p.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.png` });
  return { found, links: [...new Set(links)] };
}

const report = [];
await signIn();
if (paths.includes('tabs')) {
  // the tab bar's tabs (along the bottom of the screen)
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].filter((e) => e.getBoundingClientRect().top > innerHeight - 120).map((e) => e.innerText.trim()).filter(Boolean));
  paths = [...paths.filter((p) => p !== 'tabs'), ...tabs.map((t) => `tab:${t}`)];
}
const done = new Set(); let extra = [];
for (const p of paths) {
  await go(p); const r = await check(p); done.add(p); report.push({ path: p, problems: r.found });
  extra = extra.concat(r.links.filter((h) => !/^\/(sign-out|auth|api)\b/.test(h)));
}
for (const h of [...new Set(extra)].filter((h) => !done.has(h)).slice(0, deep)) { await go(h); const r = await check(h); report.push({ path: h, problems: r.found }); }

writeFileSync(`${out}/layout.json`, JSON.stringify({ who, width: W, report, errors: errors.slice(0, 20) }, null, 2));
const bad = report.filter((x) => x.problems.length);
for (const x of bad) console.log(`${x.path}\n${x.problems.map((f) => `  ${f.kind}: ${f.what}${f.px !== undefined ? ` (${f.px} px)` : ''}`).join('\n')}`);
console.log(`layout-check: ${report.length} screens, ${bad.length} with problems, ${bad.reduce((a, x) => a + x.problems.length, 0)} problems${errors.length ? `, ${errors.length} page errors` : ''}`);
await browser.close();
process.exit(bad.length ? 1 : 0);
