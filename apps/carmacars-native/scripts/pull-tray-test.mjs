#!/usr/bin/env node
// REQ-845: the pull-down of a list in the app's web export beside a local site: a short pull opens the search, a long held
// pull shows the list's shortcuts, and letting go runs the one under the finger. Fails when a list shows no shortcuts;
// look at the pictures for the rest.
//   node scripts/pull-tray-test.mjs --app http://localhost:4600 --who <email> --password <password> --lists "To do,/staff/bookings" --out /tmp/tray
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600'); const out = arg('out', '/tmp/tray'); mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true })).newPage();
await page.goto(`${APP}/sign-in`, { waitUntil: 'networkidle' }).catch(() => {});
await page.locator('input[type=email]').first().fill(arg('who'));
if (!(await page.locator('input[type=password]').count())) { await page.getByText(/password/i).first().click(); await page.waitForTimeout(800); }
await page.locator('input[type=password]').first().fill(arg('password', process.env.TAP_PASSWORD ?? '')); await page.keyboard.press('Enter');
await page.waitForTimeout(5000);
const cdp = await page.context().newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const drag = async (to) => { await touch('touchStart', 200, 230); for (let y = 240; y <= to; y += 12) { await touch('touchMove', 200, y); await page.waitForTimeout(16); } };
/** a tab by its name, any other list by its address */
async function open(list) {
  await page.goto(list.startsWith('/') ? `${APP}/s?path=${encodeURIComponent(list)}` : `${APP}/`, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1500);
  if (!list.startsWith('/')) await page.getByText(list, { exact: true }).last().click();
  await page.waitForTimeout(3000);
}
let bad = 0;
for (const list of arg('lists', 'To do').split(',')) {
  const file = `${out}/${list.replace(/[ /]/g, '')}`;
  await open(list);
  await drag(350); await touch('touchEnd'); await page.waitForTimeout(900);
  const search = await page.getByTestId('pull-search').filter({ visible: true }).count() > 0;
  await open(list);
  await drag(620); await page.waitForTimeout(900);
  const tray = page.getByTestId('pull-tray').filter({ visible: true }).last();
  const names = await tray.count() && Number(await tray.evaluate((e) => getComputedStyle(e).opacity)) > 0.9 ? await tray.getByRole('button').evaluateAll((b) => b.map((e) => e.getAttribute('aria-label'))) : [];
  await page.screenshot({ path: `${file}.png` });
  await touch('touchMove', 60, 620); await page.waitForTimeout(200); await touch('touchEnd'); await page.waitForTimeout(3500);
  await page.screenshot({ path: `${file}-after.png` });
  if (!names.length) bad++;
  console.log(`${list}: search ${search ? 'opens' : 'none'}; shortcuts: ${names.join(', ') || 'NONE'}; the first went to ${page.url().replace(APP, '')}`);
}
await browser.close();
process.exit(bad ? 1 : 0);
