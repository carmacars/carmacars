#!/usr/bin/env node
// REQ-1323 (Abbas, Dec 24: "It like forces you to refresh instead of letting you scroll down"): real touches on the web export.
// 1. in a long conversation: a drag down reads back up; the conversation stays open, the page is not read again, and a new
//    message does not throw the reader to the end
// 2. in a sheet opened from a page: a drag down leaves the page behind it alone
// 3. on a page scrolled down a little: a drag that reaches the top only scrolls; a second drag from the top does refresh
//   TAP_PASSWORD=... node scripts/scroll-test.mjs --app http://localhost:4600 --who <admin email> --out /tmp/scroll
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600'); const out = arg('out', '/tmp/scroll'); mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true })).newPage();
await page.goto(`${APP}/sign-in`, { waitUntil: 'networkidle' }).catch(() => {});
await page.locator('input[type=email]').first().fill(arg('who'));
if (!(await page.locator('input[type=password]').count())) { await page.getByText(/password/i).first().click(); await page.waitForTimeout(800); }
await page.locator('input[type=password]').first().fill(process.env.TAP_PASSWORD ?? ''); await page.keyboard.press('Enter');
await page.waitForTimeout(5000);
const cdp = await page.context().newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const drag = async (x, from, to) => { await touch('touchStart', x, from); const d = to > from ? 12 : -12; for (let y = from + d; d > 0 ? y <= to : y >= to; y += d) { await touch('touchMove', x, y); await page.waitForTimeout(16); } await page.waitForTimeout(60); await touch('touchEnd'); await page.waitForTimeout(1200); };
let reads = 0; // how often the page itself was read again
page.on('request', (r) => { if (/\/api\/m\/v1\/.*(screen|page)/.test(r.url())) reads++; });
const bad = []; const say = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const open = async (path) => { await page.goto(`${APP}/s?path=${encodeURIComponent(path)}`, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(3000); };

// a conversation long enough to scroll, whatever the local site holds; `more` adds one new message at the end
let more = 0;
await page.route('**/api/m/v1/**', async (route) => {
  if (!(route.request().postData() ?? '').includes('thread')) return route.continue();
  const res = await route.fetch(); let j; try { j = await res.json(); } catch { return route.fulfill({ response: res }); }
  const t = (function find(o) { if (!o || typeof o !== 'object') return null; if (Array.isArray(o.items)) return o; for (const v of Object.values(o)) { const f = find(v); if (f) return f; } return null; })(j);
  if (t) t.items = Array.from({ length: 40 + more }, (_, i) => ({ id: `t${i}`, dir: i % 3 ? 'in' : 'out', channel: 'staff', body: `Message ${i + 1}: some words long enough for a line or two of text.`, at: new Date(Date.UTC(2026, 11, 20, 15, i)).toISOString(), by: 'Test' }));
  return route.fulfill({ response: res, json: j });
});
await open(arg('messages', '/admin/messages'));
const row = page.getByTestId('msg-row').filter({ visible: true }).first();
if (await row.count()) {
  await row.click(); await page.waitForTimeout(2500);
  const log = page.getByTestId('msg-log').filter({ visible: true }).last();
  const at = () => log.evaluate((e) => Math.round(e.scrollTop));
  const box = await log.boundingBox(); const x = box.x + box.width / 2;
  const end = await at(); const was = reads;
  await drag(x, box.y + 60, Math.min(box.y + box.height - 20, 800));
  const up = await log.count() ? await at() : -1;
  say(up >= 0, 'the conversation stays open after a drag down');
  say(up >= 0 && up < end, `the drag read back up (${end} to ${up})`);
  say(reads === was, 'the page behind it was not read again');
  if (up >= 0) { more = 1; await page.waitForTimeout(3500); const still = await at(); say(Math.abs(still - up) < 40, `a new message leaves the reader where they are (${up} to ${still})`); }
  await page.screenshot({ path: `${out}/conversation.png` });
} else say(false, 'no conversation in the list to open');

const sheetPage = arg('sheet', '/admin/reviews'); const sheetButton = arg('button', 'Add a customer review');
await open(arg('long', '/admin/settings'));
const mid = () => page.evaluate(() => { let m = null; for (const e of document.querySelectorAll('div')) if (e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.offsetParent && (!m || e.clientHeight > m.clientHeight)) m = e; return m ? Math.round(m.scrollTop) : -1; });
await drag(200, 600, 480); const down = await mid(); const before = reads;
await drag(200, 200, 700);
say(down > 0 && reads === before, `a drag that starts further down and reaches the top only scrolls (from ${down} to ${await mid()})`);
await drag(200, 230, 480); await page.waitForTimeout(1500);
say(reads > before, 'a drag from the very top refreshes');

await open(sheetPage);
const opener = page.getByText(sheetButton, { exact: true }).filter({ visible: true }).first();
if (await opener.count()) {
  await opener.click(); await page.waitForTimeout(1200);
  const n = await page.locator('[aria-modal=true], [role=dialog]').count(); const b = reads;
  await drag(200, 520, 800);
  say(n > 0 && await page.locator('[aria-modal=true], [role=dialog]').count() === n, 'a sheet stays open after a drag down in it');
  say(reads === b, 'the page behind the sheet was not read again');
  await page.screenshot({ path: `${out}/sheet.png` });
} else say(false, `no "${sheetButton}" on ${sheetPage}`);
await browser.close();
console.log(bad.length ? `${bad.length} FAILED` : 'all pass');
process.exit(bad.length ? 1 : 0);
