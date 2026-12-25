#!/usr/bin/env node
// REQ-1281 (Abbas, Dec 22: "A bunch of the stuff on the Karma Cars app results in the app crashing. Fix it ASAP."): opens
// every screen of the app each portal can reach (from its tabs, following every link) and fails on what closes the app on a
// phone: a script error, and words drawn outside a Text (React Native stops with "Text strings must be rendered within a
// <Text>"; a browser just shows them, so only this check sees it). Local only: it makes test people in the local database.
//   DATABASE_URL=postgresql://postgres@127.0.0.1:54322/<db> node --experimental-strip-types --no-warnings \
//     --import ./scripts/app-modules.mjs scripts/crash-test.mjs --app http://localhost:4600 --who admin --out /tmp/crash
//   --who admin,renter,owner,investor,cs,sales,finance,fleet,field,public   --max 150 screens each
//   --taps 4   how many of a page's tabs and filters are tapped
//   --inside 1   only the portal's own pages, not the public site's
//   --paths /admin/visitors,/admin   only these site paths
//   --pull 1   pulls every screen down as a finger does (REQ-1251, REQ-1039): the red band must open with a car on it, letting
//              go must read the page again, and the band must close
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { targetFor } from '../src/logic/links.ts';
import { account, ownScreens, pattern, PEOPLE, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600');
const out = arg('out', '/tmp/crash');
mkdirSync(out, { recursive: true });
const MAX = Number(arg('max', '150'));
const { chromium } = createRequire(import.meta.url)('playwright');
const TAPS = Number(arg('taps', '4'));
const PULLS = !!arg('pull');
// the open band of the screen in front: how much of it shows, and the picture of the car on it
const band = () => [...document.querySelectorAll('[data-testid="ptr-band"]')].filter((b) => b.checkVisibility()).map((b) => {
  const r = b.getBoundingClientRect(); const top = b.parentElement.getBoundingClientRect().top;
  return { open: Math.round(r.bottom - top), car: b.querySelector('[data-testid="ptr-car"] img')?.src ?? null };
}).sort((a, b) => b.open - a.open)[0] ?? { open: -1, car: null };
/** pulls the screen down with a finger and lets go; what went wrong, or null, and the car it showed */
async function pull(page, calls) {
  const cdp = await page.context().newCDPSession(page);
  const at = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 14, y }] });
  await at('touchStart', 230);
  for (let y = 240; y <= 420; y += 15) { await at('touchMove', y); await page.waitForTimeout(16); }
  const open = await page.evaluate(band); const before = calls();
  await at('touchEnd'); await cdp.detach();
  if (open.open < 40) return { bad: `the band did not open (${open.open})`, car: null };
  let after = open;
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(250); after = await page.evaluate(band); if (after.open <= 1 && calls() > before) break; }
  return { bad: calls() === before ? 'letting go read nothing again' : after.open > 1 ? `the band stayed open (${after.open})` : open.car ? null : 'no car on the band', car: open.car };
}
// the app's own tab bar: opened as screens, not as a page's tabs
const TABBAR = new Set();
// words a phone cannot draw: a text node directly in a View (css-g5y9jx is react-native-web's View)
const loose = () => [...document.querySelectorAll('div.css-g5y9jx')].flatMap((d) => [...d.childNodes])
  .filter((n) => n.nodeType === 3 && n.nodeValue !== '')
  .map((n) => `"${n.nodeValue.slice(0, 60)}" beside "${(n.parentElement.innerText || '').replace(/\s+/g, ' ').slice(0, 80)}"`);

const browser = await chromium.launch();
const found = [];
async function run(who) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  let errors = []; let links = []; let bad = []; let calls = 0; const cars = [];
  page.on('request', (r) => { if (/\/api\/m\/v1\//.test(r.url())) calls++; });
  page.on('pageerror', (e) => errors.push(`${e.message.slice(0, 300)} ${(e.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim().replace(/https?:\S+\/entry-\w+\.js/, '')).join(' ')}`));
  page.on('response', async (r) => {
    if (!/\/api\/m\/v1\//.test(r.url())) return;
    if (r.status() >= 500) bad.push(`${r.status()} ${new URL(r.url()).pathname}`);
    const t = await r.text().catch(() => '');
    for (const m of t.matchAll(/"(?:href|to|url)":"(\/[^"]*)"/g)) links.push(m[1]);
  });
  // the local fleet has no cutouts yet: three stand-in cars, so the car on the band and its change can be checked
  if (PULLS) await page.route(/\/api\/m\/v1\/config/, async (route) => {
    const res = await route.fetch(); const j = await res.json(); const c = j.data ?? j;
    if (!c.movers?.length) c.movers = [1, 2, 3].map((k) => ({ url: `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='100'><rect width='300' height='100' rx='${k * 15}'/></svg>`, width: 300, height: 100, facing: 'right' }));
    await route.fulfill({ response: res, json: j });
  });
  await page.goto(`${APP}/${who === 'public' ? '' : 'sign-in'}`);
  if (who !== 'public') {
    const email = await account(who);
    await page.locator('input').nth(1).waitFor({ timeout: 60000 });
    await page.locator('input').nth(0).fill(email);
    await page.locator('input').nth(1).fill(PW);
    await page.getByTestId('submit').click();
    await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 }).catch(() => console.log(`${who}: could not sign in`));
  }
  await page.waitForTimeout(2500);
  for (const x of await page.locator('[role="tab"]').allInnerTexts().catch(() => [])) TABBAR.add(x.trim());
  const seen = new Set();
  const queue = (arg('paths', '')).split(',').filter(Boolean);
  const only = queue.length > 0;
  if (!only) queue.push('app:/more', PEOPLE[who].start, 'app:/', 'app:/cars', 'app:/chat', 'app:/saved', ...await ownScreens(who));
  let n = 0; const opened = [];
  while (queue.length && n < MAX) {
    const p = queue.shift();
    const key = pattern(p);
    if (seen.has(key)) continue;
    seen.add(key);
    const t = p.startsWith('app:') ? { kind: 'screen', href: p.slice(4) } : targetFor(p);
    if (!t || t.kind !== 'screen') continue;
    n++; errors = []; links = []; bad = []; opened.push(t.href);
    await page.evaluate((h) => { history.pushState({}, '', h); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, t.href);
    await page.waitForTimeout(700);
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(500);
    if (PULLS) {
      let r = await pull(page, () => calls);
      // a booking's first look plays its confetti over the page: once more after it
      if (r.bad) { await page.waitForTimeout(3500); r = await pull(page, () => calls); }
      if (r.bad) { found.push({ who, p, kind: 'pull', what: r.bad }); await page.screenshot({ path: `${out}/pull-${who}-${n}.png` }).catch(() => {}); }
      if (r.car) { if (r.car === cars.at(-1)) found.push({ who, p, kind: 'pull', what: 'the same car twice in a row' }); cars.push(r.car); }
    }
    let words = await page.evaluate(loose).catch(() => []);
    // the page's own tabs and filters open in place, over the parts already drawn: another way to break a page
    const tabs = page.locator('[role="tab"]:not([aria-selected="true"]):visible, [aria-pressed="false"]:visible');
    const names = [...new Set((await tabs.allInnerTexts().catch(() => [])).map((x) => x.trim()).filter(Boolean))].filter((x) => !TABBAR.has(x)).slice(0, TAPS);
    for (const name of names) {
      const before = errors.length;
      await tabs.filter({ hasText: name }).first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(400); await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(200);
      if (errors.length > before) { errors = errors.map((e, i) => (i < before ? e : `after tapping "${name}": ${e}`)); break; }
    }
    if (names.length) words = [...words, ...await page.evaluate(loose).catch(() => [])];
    const blank = !(await page.waitForFunction(() => document.body.innerText.trim().length >= 5, null, { timeout: 15000 }).then(() => true, () => false));
    // an error that the app itself caught: its page or part stands in the place (src/ui/problem.tsx)
    for (const id of ['page-problem', 'part-problem']) if (await page.getByTestId(id).count().catch(() => 0)) found.push({ who, p, kind: id, what: 'an error was caught' });
    for (const e of new Set(errors)) found.push({ who, p, kind: 'error', what: e });
    for (const e of new Set(words)) found.push({ who, p, kind: 'loose words', what: e });
    for (const e of new Set(bad)) found.push({ who, p, kind: 'server', what: e });
    if (blank) { found.push({ who, p, kind: 'blank', what: 'nothing drawn' }); await page.goto(`${APP}/`); await page.waitForTimeout(4000); }
    if (only) continue;
    for (const l of links) {
      if (/^\/(api|_next|photos|img)/.test(l) || /logout|sign-out/.test(l)) continue;
      if (l.startsWith(PEOPLE[who].start) && who !== 'public') queue.unshift(l); else if (!arg('inside')) queue.push(l);
    }
  }
  // the app's own addresses of these screens, for layout-check.mjs and tap-test.mjs (--paths-file)
  writeFileSync(`${out}/opened-${who}.json`, JSON.stringify(opened));
  console.log(`${who}: ${n} screens opened, ${queue.length} links left${PULLS ? `, ${cars.length} pulled, ${new Set(cars).size} different cars` : ''}`);
  await ctx.close();
}
await Promise.all(arg('who', Object.keys(PEOPLE).join(',')).split(',').map((w) => run(w).catch((e) => { found.push({ who: w, p: '', kind: 'script', what: e.message }); })));
await browser.close();
await sql.end();
writeFileSync(`${out}/crash-${arg('who', 'all').replace(/,/g, '-')}.json`, JSON.stringify(found, null, 1));
const group = new Map();
for (const f of found) { const k = `${f.kind}: ${f.what}`; group.set(k, [...(group.get(k) ?? []), `${f.who} ${f.p}`]); }
for (const [k, v] of group) console.log(`${k}\n    ${v.length}x: ${v.slice(0, 4).join(', ')}`);
const crashes = found.filter((f) => f.kind !== 'server').length;
console.log(crashes ? `CRASH TEST FAILED: ${crashes}` : 'CRASH TEST PASSED');
process.exit(crashes ? 1 : 0);
