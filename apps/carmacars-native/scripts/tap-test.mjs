#!/usr/bin/env node
// REQ-1039 (Abbas, Dec 12: "Make sure every single button is functional"): taps every button and link on every tab and
// screen of the app, as each portal type, and reports a tap that crashes the page or does nothing.
//
// Runs against the app's web export served beside a local site (docs in the file head of carmacars-app-design notes):
//   APP_API_URL=<proxy> npx expo export --platform web --clear --output-dir <dir>, a proxy serving it on APP.
//   node scripts/tap-test.mjs --app http://localhost:4600 --who sample.renter@example.test --password <local> \
//        --paths tab:Trips,tab:Account,/account/profile --out /tmp/tap
// A tap passes when, within 1.5 s, the address changes, a sheet or dialog opens, the app calls its API, or the words on
// screen change. Otherwise it is listed as "no effect"; a page error is listed as "crash". Exit 1 on any crash or no effect
// (a tap that only opens the phone's own app, tel: or mailto:, counts as a pass).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600');
const who = arg('who'); const password = arg('password', process.env.TAP_PASSWORD);
const paths = (arg('paths', 'tab:Home') || '').split(',').filter(Boolean);
const out = arg('out', '/tmp/tap'); mkdirSync(out, { recursive: true });
const skip = new RegExp(arg('skip', '^(Sign out|Delete my account|Delete|Remove|Cancel booking|Log out|Back to Admin)$'), 'i');
const { chromium } = createRequire(import.meta.url)('playwright');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
let errors = []; let calls = 0; let opened = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
page.on('request', (r) => { if (/\/api\//.test(r.url())) calls++; });
await page.addInitScript(() => { window.open = (u) => { window.__opened = (window.__opened || []).concat(String(u)); return null; }; });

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
  const els = [...document.querySelectorAll('[role=button],[role=link],a[href],button,[role=switch],[role=tab]')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
  const seen = new Map();
  return els.map((e) => {
    const name = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const n = seen.get(name) ?? 0; seen.set(name, n + 1);
    return { name, nth: n };
  }).filter((c) => c.name);
});
const snapshot = () => page.evaluate(() => ({ url: location.href, text: document.body.innerText.length + ':' + document.body.innerText.slice(0, 4000), dialogs: document.querySelectorAll('[role=dialog],[aria-modal=true]').length, opened: (window.__opened || []).length }));

const report = [];
await signIn();
for (const p of paths) {
  await go(p);
  const list = await controls();
  console.log(`${p}: ${list.length} controls`);
  for (const c of list) {
    if (skip.test(c.name)) { report.push({ page: p, ...c, result: 'skipped' }); continue; }
    errors = []; calls = 0;
    const before = await snapshot();
    const el = page.locator('[role=button],[role=link],a[href],button,[role=switch],[role=tab]').filter({ hasText: c.name }).nth(c.nth);
    let result;
    try {
      const target = (await el.count()) ? el : page.getByLabel(c.name, { exact: true }).nth(c.nth);
      await target.scrollIntoViewIfNeeded({ timeout: 3000 });
      await target.click({ timeout: 3000 });
      await page.waitForTimeout(1500);
      const after = await snapshot();
      result = errors.length ? 'crash' : after.url !== before.url || after.dialogs !== before.dialogs || after.opened !== before.opened || calls > 0 || after.text !== before.text ? 'ok' : 'no effect';
      if (result === 'ok' && after.url !== before.url) await go(p);
      else if (after.dialogs !== before.dialogs) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
    } catch (e) { result = errors.length ? 'crash' : `not tappable: ${String(e.message).split('\n')[0].slice(0, 120)}`; await go(p); }
    report.push({ page: p, ...c, result, error: errors[0] });
    if (result !== 'ok') console.log(`  ${result.padEnd(12)} ${c.name}${errors[0] ? ` (${errors[0]})` : ''}`);
  }
}
await browser.close();
writeFileSync(`${out}/tap-${(who ?? 'public').replace(/[^a-z0-9]+/gi, '_')}.json`, JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.result === 'crash' || r.result === 'no effect');
console.log(`${report.length} taps, ${report.filter((r) => r.result === 'ok').length} ok, ${bad.length} crash or no effect, ${report.filter((r) => r.result.startsWith('not tappable')).length} not tappable`);
process.exit(bad.length ? 1 : 0);
