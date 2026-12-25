#!/usr/bin/env node
// REQ-1039 (owner, Dec 12: "Make sure every single button is functional"): taps every button and link on every tab and
// screen of the app, as each portal type, and reports a tap that crashes the page or does nothing.
//
// Runs against the app's web export served beside a local site (docs in the file head of carmacars-app-design notes):
//   APP_API_URL=<proxy> npx expo export --platform web --clear --output-dir <dir>, a proxy serving it on APP.
//   node scripts/tap-test.mjs --app http://localhost:4600 --who sample.renter@example.test --password <local> \
//        --paths tab:Trips,tab:Account,/account/profile --out /tmp/tap
// A tap passes when, within 1.5 s, the address changes, the page jumps to a part of it, a sheet or dialog opens, the app calls its API, or the words on
// screen change. Otherwise it is listed as "no effect"; a page error is listed as "crash". Exit 1 on any crash or no effect
// (a tap that only opens the phone's own app, tel: or mailto:, counts as a pass).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600');
const who = arg('who'); const password = arg('password', process.env.TAP_PASSWORD);
// `tabs` stands for every tab of the signed-in person's tab bar
let paths = (arg('paths', 'tabs') || '').split(',').filter(Boolean);
if (arg('paths-file')) paths = paths.concat(JSON.parse(readFileSync(arg('paths-file'), 'utf8')));
const out = arg('out', '/tmp/tap'); mkdirSync(out, { recursive: true });
const skip = new RegExp(arg('skip', '^(Sign out|Delete my account|Delete|Remove|Cancel booking|Log out|Back to Admin)$'), 'i');
const { chromium } = createRequire(import.meta.url)('playwright');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
let errors = []; let calls = 0; let opened = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
page.on('request', (r) => { if (/\/api\//.test(r.url())) calls++; });
// window.open and the share sheet (a phone's own, absent in a headless browser) count as opened
await page.addInitScript(() => {
  const note = (u) => { window.__opened = (window.__opened || []).concat(String(u)); };
  window.open = (u) => { note(u); return null; };
  navigator.share = (d) => { note(d?.url ?? d?.text ?? 'share'); return Promise.resolve(); };
});

async function signIn() {
  await page.goto(`${APP}/sign-in`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  if (!who) return;
  await page.locator('input[type=email], input[name=email]').first().fill(who);
  if (!(await page.locator('input[type=password]').count())) { await page.getByText(/password/i).first().click().catch(() => {}); await page.waitForTimeout(800); }
  await page.locator('input[type=password]').first().fill(password ?? ''); await page.keyboard.press('Enter');
  await page.waitForTimeout(6000);
}
async function go(p) {
  if (p.startsWith('tab:')) { await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(2500); await page.getByText(p.slice(4), { exact: true }).last().click(); }
  else {
    // an app address (/s/staff, /account/profile): opened inside the running app, as a tap on a link would
    if (!page.url().startsWith(APP)) await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.evaluate((h) => { history.pushState({}, '', h); dispatchEvent(new PopStateEvent('popstate')); }, p);
  }
  await page.waitForTimeout(4000);
}
// every control a person can tap, by its accessible name, in page order
const controls = () => page.evaluate(() => {
  for (const e of document.querySelectorAll('[data-tap]')) e.removeAttribute('data-tap'); // the tags of the screen before
  const els = [...document.querySelectorAll('[role=button],[role=link],a[href],button,[role=switch],[role=tab]')]
    .filter((e) => {
      // only the screen in front: other tabs stay mounted beside it (off to one side) or under an aria-hidden layer
      const r = e.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0) || r.left < 0 || r.left >= innerWidth || getComputedStyle(e).visibility === 'hidden') return false;
      for (let x = e; x; x = x.parentElement) { if (x.getAttribute('aria-hidden') === 'true' || getComputedStyle(x).display === 'none' || getComputedStyle(x).pointerEvents === 'none') return false; }
      // and not covered by another screen: the control (or a part of it) is what a finger at its middle touches
      e.scrollIntoView({ block: 'center' });
      const b = e.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!hit && (e === hit || e.contains(hit) || hit.contains(e));
    });
  const seen = new Map(); let i = 0;
  return els.map((e) => {
    const name = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const n = seen.get(name) ?? 0; seen.set(name, n + 1);
    e.setAttribute('data-tap', String(i++));
    // the tab or chip already chosen does nothing when tapped again, as on iOS
    return { name, nth: n, id: e.getAttribute('data-tap'), phone: /^(tel|mailto|sms):/.test(e.getAttribute('href') ?? ''), here: ['aria-selected', 'aria-pressed'].some((k) => e.getAttribute(k) === 'true') && e.getAttribute('role') !== 'switch' };
  }).filter((c) => c.name);
});
const snapshot = () => page.evaluate(() => ({ url: location.href, text: document.body.innerText.length + ':' + document.body.innerText.slice(0, 4000), dialogs: document.querySelectorAll('[role=dialog],[aria-modal=true]').length, opened: (window.__opened || []).length, scroll: [...document.querySelectorAll('div')].reduce((a, d) => a + d.scrollTop, 0) }));

const report = [];
await signIn();
if (paths.includes('tabs')) {
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].filter((e) => e.getBoundingClientRect().top > innerHeight - 120).map((e) => e.innerText.trim()).filter(Boolean));
  // --skip-tabs Cars: a tab already covered by another run (the public car list is the same for everyone)
  const skipTabs = (arg('skip-tabs', '') || '').split(',').filter(Boolean);
  paths = paths.flatMap((p) => (p === 'tabs' ? tabs.filter((t) => !skipTabs.includes(t)).map((t) => `tab:${t}`) : [p]));
}
for (const p of paths) {
  await go(p);
  // --from 80: a long screen in parts
  // a slow first answer: up to 20 s for the page's own controls
  for (let k = 0; k < 10 && !(await controls()).length; k++) await page.waitForTimeout(2000);
  const list = (await controls()).slice(Number(arg('from', 0)));
  console.log(`${p}: ${list.length} controls`);
  for (const c of list) {
    if (c.phone) { report.push({ page: p, name: c.name, nth: c.nth, result: 'ok' }); continue; } // opens the phone's own app
    // --repeat 2: the same button on every row of a long list is pressed on the first two rows only
    if (c.nth >= Number(arg('repeat', Infinity))) { report.push({ page: p, name: c.name, nth: c.nth, result: 'skipped' }); continue; }
    if (c.here) { report.push({ page: p, name: c.name, nth: c.nth, result: 'skipped' }); continue; }
    if (skip.test(c.name)) { report.push({ page: p, ...c, result: 'skipped' }); continue; }
    errors = []; calls = 0;
    let before;
    let result;
    try {
      // tagged on this load; after a reload the same control is found again by its name and place
      if (!(await page.locator(`[data-tap="${c.id}"]`).count())) { const again = await controls(); const m = again.find((x) => x.name === c.name && x.nth === c.nth); if (m) c.id = m.id;
        // a filter or an opened part before it took it away: the page from the start
        else { await page.goto(`${APP}/`, { waitUntil: 'networkidle' }).catch(() => {}); await go(p); const f = (await controls()).find((x) => x.name === c.name && x.nth === c.nth); if (f) c.id = f.id; else { report.push({ page: p, name: c.name, nth: c.nth, result: 'gone' }); console.log(`  gone         ${c.name}`); continue; } } }
      const target = page.locator(`[data-tap="${c.id}"]`);
      await target.scrollIntoViewIfNeeded({ timeout: 2000 });
      before = await snapshot();
      await target.click({ timeout: 2000 });
      let after; const moved = () => after.url !== before.url || after.dialogs !== before.dialogs || after.opened !== before.opened || Math.abs(after.scroll - before.scroll) > 40 || calls > 0 || after.text !== before.text;
      // as soon as something moved, 1.5 s at most (then a moment for an error it may still throw)
      for (let k = 0; k < 6; k++) { await page.waitForTimeout(250); after = await snapshot(); if (errors.length || moved()) break; }
      await page.waitForTimeout(250); after = await snapshot();
      result = errors.length ? 'crash' : moved() ? 'ok' : 'no effect';
      if (result === 'ok' && after.url !== before.url) await go(p);
      else if (after.dialogs !== before.dialogs) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
    } catch (e) { result = errors.length ? 'crash' : `not tappable: ${String(e.message).split('\n')[0].slice(0, 120)}`; await go(p); }
    report.push({ page: p, name: c.name, nth: c.nth, result, error: errors[0] });
    if (result !== 'ok') console.log(`  ${result.padEnd(12)} ${c.name}${errors[0] ? ` (${errors[0]})` : ''}`);
  }
}
await browser.close();
writeFileSync(`${out}/tap-${(who ?? 'public').replace(/[^a-z0-9]+/gi, '_')}.json`, JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.result === 'crash' || r.result === 'no effect');
console.log(`${report.length} taps, ${report.filter((r) => r.result === 'ok').length} ok, ${bad.length} crash or no effect, ${report.filter((r) => r.result.startsWith('not tappable')).length} not tappable`);
process.exit(bad.length ? 1 : 0);
