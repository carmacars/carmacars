#!/usr/bin/env node
// The walkthrough film of the website (the owner, Dec 24: "actually go through everything ... record a video for me of all of it"):
// one portal, as a phone or a desktop browser shows it. Opens every page the portal links to, one of each kind, presses its
// buttons, scrolls it to the end, and films it. Writes <who>-NN.mov, a new part every 25 pages, events-<who>.jsonl with the time
// and place of every press, and problems.json: pages and buttons that fail, and text that runs off the screen.
//   DATABASE_URL=... node scripts/web-video.mjs --who renter --size phone --up http://localhost:3000 --out build/web-video
//   --minutes 60   --max 150 pages   --per 6: presses on one page
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { ADMIN_HUBS, ADMIN_SECTIONS, hubsFor, sectionItems, STAFF_HUBS } from '../../../web/src/features/admin/hubs.ts';
import { CLOSE, controls, NEVER, state, wrong } from './walk-page.mjs';
import { account, pattern, PEOPLE, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const who = arg('who', 'public'); const phone = arg('size', 'phone') === 'phone'; const SITE = arg('up', 'http://localhost:3000'); const out = arg('out', 'build/web-video');
const until = Date.now() + Number(arg('minutes', '60')) * 60000; const MAX = Number(arg('max', '150')); const PER = Number(arg('per', '6')); const FPS = 30;
mkdirSync(out, { recursive: true });
const view = phone ? { width: 402, height: 874 } : { width: 1440, height: 900 };
const event = (e) => appendFileSync(`${out}/events-${who}.jsonl`, `${JSON.stringify({ at: Date.now(), ...e })}\n`);
const problems = []; const bad = (path, what, label) => { problems.push({ who, size: phone ? 'phone' : 'desktop', path, ...(label ? { label } : {}), what }); };

const { chromium } = createRequire(import.meta.url)('playwright'); const browser = await chromium.launch({ args: ['--disable-3d-apis'] }); // without a graphics card a map needs up to 50 s to be put away: the page shows what it shows without one
const ctx = await browser.newContext({ viewport: view, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, locale: 'en-CA', timezoneId: 'America/Toronto', permissions: ['clipboard-read', 'clipboard-write'] });
await ctx.addInitScript(() => { window.open = () => null; window.print = () => {}; navigator.share = () => Promise.resolve(); });
// the car photos of real-photos.mjs are the public ones of the live site
await ctx.route(/\/(photos|vehicle-public)\/.*vehicles\/[0-9a-f-]{36}\//, async (r) => { const u = new URL(r.request().url()); const a = await fetch(`https://carmacars.ca${u.pathname}${u.search}`).catch(() => null); if (!a?.ok) return r.continue(); await r.fulfill({ contentType: a.headers.get('content-type') ?? 'image/jpeg', body: Buffer.from(await a.arrayBuffer()) }); });
const page = await ctx.newPage(); page.setDefaultTimeout(6000); page.setDefaultNavigationTimeout(90000);
let errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200))); page.on('dialog', (d) => void (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
page.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(SITE)) errors.push(`answered ${r.status()} ${new URL(r.url()).pathname}`); });
const still = async (ms) => { await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(ms); };

// the film: Chrome hands over every changed picture, and the file gets the newest one 30 times a second
const cdp = await ctx.newCDPSession(page); let shot = null; let film = null; let part = 0;
cdp.on('Page.screencastFrame', (f) => { shot = Buffer.from(f.data, 'base64'); void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: view.width * (phone ? 2 : 1), maxHeight: view.height * (phone ? 2 : 1) });
function filmOn() {
  const file = `${who}-${String(++part).padStart(2, '0')}.mov`;
  const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c', 'copy', `${out}/raw-${file}`], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now(); let n = 0;
  const tick = setInterval(() => { if (!shot) return; for (const want = Math.floor((Date.now() - t0) * FPS / 1000); n < want; n++) p.stdin.write(shot); }, 1000 / FPS);
  film = { p, tick, file }; event({ at: t0, film: file });
}
const smaller = []; // the pictures as they came are 100 MB a minute
async function filmOff() {
  if (!film) return; const { p, tick, file } = film; film = null; clearInterval(tick); p.stdin.end(); await new Promise((r) => p.on('exit', r));
  smaller.push(new Promise((r) => { spawn('nice', ['ffmpeg', '-v', 'error', '-y', '-i', `${out}/raw-${file}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', `${out}/${file}`], { stdio: 'inherit' }).on('exit', () => { rmSync(`${out}/raw-${file}`, { force: true }); r(); }); }));
}

// signed in before the film starts
if (who !== 'public') {
  await page.goto(`${SITE}/sign-in`); await still(500);
  await page.locator('form:has(input[type=password]) input[type=email]').first().fill(await account(who)); await page.locator('input[type=password]').first().fill(PW);
  await page.locator('form:has(input[type=password]) button[type=submit]').first().click(); await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 60000 }); await still(1000);
} else await page.goto(`${SITE}/`);
// what stands over every page until it is answered: the cookie bar and the offer of the guide, each answered once
const answer = async (ms) => { for (const name of ['Accept all', 'Not now']) { const l = page.getByRole('button', { name, exact: true }).first(); if (await l.waitFor({ timeout: ms }).then(() => true, () => false)) { await l.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400); } } };
await answer(8000);

const home = PEOPLE[who].start; const hubs = who === 'admin' ? ADMIN_HUBS : ['cs', 'sales', 'finance', 'fleet'].includes(who) ? hubsFor(STAFF_HUBS, [who]) : [];
const queue = [home, ...(who === 'admin' ? ADMIN_SECTIONS.flatMap((x) => sectionItems(x, hubs)).map((x) => x.href) : []), ...hubs.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => t.href))];
const portal = (p) => /^\/(admin|staff|owner|investor|account|trip|settings)(\/|\?|$)/.test(p);
// the portal's own pages; for a visitor the public site, two pages of each kind (a car, a deal, a city)
const mine = (p) => (who === 'public' ? !portal(p) : p === home || p.startsWith(`${home}/`) || p.startsWith(`${home}?`)) && !/^\/(api|auth|_next|internal|og)\b|sign-?out|logout|\.(pdf|xml|txt|csv|ics|zip|png|jpg|webp|svg|vcf|pkpass)(\?|$)|\/(pdf|file|download|export|print)\b/i.test(p);
const kind = (p) => { const [a, q = ''] = pattern(p.split('#')[0]).replace(/\/S-\d+/, '/:n').split('?'); const tab = /(?:^|&)(tab|view)=[^&]*/.exec(p.split('?')[1] ?? '')?.[0] ?? ''; return who === 'public' ? a.split('/').slice(0, 2).join('/') + (a.split('/').length > 2 ? `/x${a.split('/').length}` : '') : a + (tab || (q.includes('q=') ? '?q' : '')); };
const seen = new Map(); const roomOf = (k) => (who === 'public' && /\/x\d+$/.test(k) ? 2 : 1); const pressed = new Map();
const add = (h) => { let u; try { u = new URL(h, page.url()); } catch { return; } const p = u.pathname + u.search; if (u.origin === SITE && mine(p) && (seen.get(kind(p)) ?? 0) < roomOf(kind(p))) queue.push(p); };

/** text or a button that runs off the right edge, or is cut in its own box without dots */
const layout = () => page.evaluate(() => {
  const found = []; if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`the page is ${document.documentElement.scrollWidth - innerWidth} px wider than the screen`);
  for (const e of document.querySelectorAll('button, a, h1, h2, h3, p, label, td, th, li, span')) {
    if (found.length > 5 || !e.checkVisibility() || e.children.length || !e.textContent.trim()) continue; const s = getComputedStyle(e);
    if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 8 && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && s.position !== 'absolute') found.push(`cut text: "${e.textContent.trim().slice(0, 60)}"`);
  }
  return found;
});
async function down() {
  for (let i = 0; i < 10; i++) {
    const more = await page.evaluate(() => { const left = document.documentElement.scrollHeight - innerHeight - scrollY; if (left < 40) return false; scrollBy({ top: innerHeight * 0.7, behavior: 'smooth' }); return true; });
    if (!more) break; event({ kind: 'scroll' }); await page.waitForTimeout(750);
  }
}
/** the button by its label, in the middle of the screen, pressed where it stands */
async function press(label, k, inDialog) {
  const c = (await controls(page)).findLast((x) => x.label === label && (!inDialog || x.dialog)); if (!c) return false;
  const l = page.locator(`[data-walk="${c.at}"]`); await l.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(350); const b = await l.boundingBox(); if (!b) return false;
  const x = b.x + b.width / 2; const y = b.y + b.height / 2; event({ x, y, label, kind: k });
  if (phone) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y, { steps: 6 }); await page.mouse.click(x, y); }
  return true;
}

const shown = new Set(); const exit = page.getByTestId('guide-me-exit'); let done = 0; filmOn();
while (queue.length && done < MAX && Date.now() < until) {
  const path = queue.shift(); const k = kind(path); if ((seen.get(k) ?? 0) >= roomOf(k)) continue; seen.set(k, (seen.get(k) ?? 0) + 1);
  if (done && done % 25 === 0) { await filmOff(); filmOn(); }
  errors = [];
  try {
    const t0 = Date.now(); const r = await page.goto(SITE + path); if (Date.now() - t0 > 8000) bad(path, `took ${Math.round((Date.now() - t0) / 1000)} s to open`); await still(700); const url = new URL(page.url()); const to = url.pathname + url.search;
    if (r && r.status() >= 400) { bad(path, `answers ${r.status()}`); continue; }
    if (kind(to) !== k) { if ((seen.get(kind(to)) ?? 0) >= roomOf(kind(to))) continue; seen.set(kind(to), (seen.get(kind(to)) ?? 0) + 1); }
    if (shown.has(to)) continue; shown.add(to); await answer(150);
    if (await exit.isVisible()) { await exit.click(); await page.waitForTimeout(400); } // a guide left open follows to every page
    done++; event({ shown: to }); await page.waitForTimeout(1600);
    const was = await state(page); const w = wrong.exec(was.text); if (w) bad(path, `says "${was.text.slice(Math.max(0, w.index - 40), w.index + 60).replace(/\s+/g, ' ')}"`);
    for (const e of errors) bad(path, `error: ${e}`); for (const e of await layout()) bad(path, e);
    for (const h of await page.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => !a.target || a.target === '_self').map((a) => a.getAttribute('href')))) add(h);
    await down(); await page.evaluate(() => scrollTo(0, 0));
    let n = 0; const here = new Set();
    for (const c of (await controls(page)).filter((x) => !x.on && !NEVER.test(x.label) && !CLOSE.test(x.label))) {
      if (n >= PER || Date.now() > until) break; if (here.has(c.label) || (pressed.get(c.label) ?? 0) >= 2) continue; here.add(c.label);
      const before = await state(page); const pic = await page.screenshot({ animations: 'disabled' }).catch(() => null); errors = [];
      if (!await press(c.label, 'press')) continue; n++; pressed.set(c.label, (pressed.get(c.label) ?? 0) + 1); await still(900); const after = await state(page);
      for (const e of errors) bad(path, `error: ${e}`, c.label);
      const m = wrong.exec(after.text); if (m && !wrong.test(before.text)) bad(path, `says "${after.text.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, ' ')}"`, c.label);
      if (after.url.split('?')[0] !== before.url.split('?')[0]) { add(after.url); await page.goto(SITE + path); await still(400); continue; }
      if (after.dialogs > before.dialogs) {
        const ends = (await controls(page)).filter((x) => x.dialog && CLOSE.test(x.label)); const shut = ends.find((x) => !/^back$/i.test(x.label)) ?? ends[0];
        if (shut) await press(shut.label, 'close', true); else await page.keyboard.press('Escape'); await page.waitForTimeout(500);
        if ((await state(page)).dialogs > before.dialogs) { bad(path, shut ? `"${shut.label}" does not close it` : 'opens something with no way to close it', c.label); await page.goto(SITE + path); await still(400); }
      } else if (after.text === before.text && after.look === before.look && after.url === before.url && pic?.equals(await page.screenshot({ animations: 'disabled' }).catch(() => pic))) bad(path, 'does nothing', c.label);
    }
  } catch (e) { if (/Download is starting/.test(e.message)) continue; bad(path, `the walk stopped here: ${String(e.message).split('\n')[0].slice(0, 160)}`); }
}
await filmOff(); await Promise.all(smaller); writeFileSync(`${out}/problems.json`, JSON.stringify(problems, null, 1)); await browser.close(); await sql.end();
console.log(`${who} ${phone ? 'phone' : 'desktop'}: ${done} pages, ${problems.length} problem(s), ${queue.filter((p) => (seen.get(kind(p)) ?? 0) < roomOf(kind(p))).length} left`);
process.exit(done ? 0 : 1);
