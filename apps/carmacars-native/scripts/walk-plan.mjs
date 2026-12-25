#!/usr/bin/env node
// The plan of the walkthrough films (Abbas, Dec 24: "actually go through everything ... record a video for me of all of it").
// On Linux, in the app's web export: opens every screen each portal can reach, presses its buttons, and keeps what the site
// answered (answers.mjs) with the presses that worked. sim-video.mjs then does the same on the Simulator, where neither the site
// nor its database has to run. A press that does nothing or breaks the page goes to the list of problems.
//   DATABASE_URL=... node scripts/walk-plan.mjs --up http://localhost:3000 --web build/web --port 4610 --dir build/answers
//   --who renter,admin   --max 200 screens each   --minutes 40   --per 0: only open the screens   --shots <folder>: a picture of every screen
import { createRequire } from 'node:module';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { record } from './answers.mjs';
// the Admin menu: its rows open a page without an address on them, so the plan takes the pages from the same list
import { ADMIN_HUBS, ADMIN_SECTIONS, hubsFor, sectionItems, STAFF_HUBS } from '../../../web/src/features/admin/hubs.ts';
import { account, ownScreens, pattern, PEOPLE, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const dir = arg('dir', 'build/answers'); const port = Number(arg('port', '4610')); const APP = `http://localhost:${port}`; const MAX = Number(arg('max', '200')); const shots = arg('shots');
const until = Date.now() + Number(arg('minutes', '40')) * 60000;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); if (shots) mkdirSync(shots, { recursive: true });
const server = await record({ dir, up: arg('up', 'http://localhost:3000'), port, web: arg('web', 'build/web') });
const NEVER = /\b(sign out|log out|delete|remove|cancel booking|back to admin|call|text|email|directions|share|print|download|open pdf|lock|view as|preview as|start shift|clock in|clock out)\b/i;
const CLOSE = /^(close( .*)?|(end|exit) (the )?(guide|tour)|cancel|done|dismiss|not now|hide|got it|back)$/i;
const PER = Number(arg('per', '8')); // presses on one screen; a button that stands on every screen is pressed twice in all
const problems = [];

/** the buttons of the screen in front, in page order; links are opened by their address instead */
const controls = (page) => page.evaluate(() => { for (const e of document.querySelectorAll('[data-walk]')) e.removeAttribute('data-walk'); return [...document.querySelectorAll('[role=button],button,[role=switch],[role=tab],[role=radio],[role=checkbox]')].filter((e) => {
  const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || r.left < 0 || r.left >= innerWidth || e.closest('a[href]') || !e.checkVisibility()) return false;
  for (let x = e; x; x = x.parentElement) if (x.getAttribute('aria-hidden') === 'true' || getComputedStyle(x).pointerEvents === 'none') return false;
  e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return !!hit && (e === hit || e.contains(hit) || hit.contains(e));
}).map((e, i) => ({ at: (e.setAttribute('data-walk', String(i)), i), label: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80), id: e.getAttribute('data-testid'), on: ['aria-selected', 'aria-checked', 'aria-pressed'].some((k) => e.getAttribute(k) === 'true') && e.getAttribute('role') !== 'switch', off: e.getAttribute('aria-disabled') === 'true', dialog: !!e.closest('[role=dialog],[aria-modal=true]') })).filter((c) => c.label && !c.off); });
const state = (page) => page.evaluate(() => ({ url: location.pathname + location.search, dialogs: document.querySelectorAll('[role=dialog],[aria-modal=true]').length, text: document.body.innerText, look: [...document.querySelectorAll('[aria-selected],[aria-checked],[aria-expanded]')].map((e) => ['aria-selected', 'aria-checked', 'aria-expanded'].map((k) => e.getAttribute(k)).join()).join(';') }));
const wrong = /something went wrong|try again in a|page could not|not found|undefined|\bNaN\b|\[object/i;

async function walk(browser, who) {
  const email = who === 'public' ? null : await account(who);
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', locale: 'en-CA', timezoneId: 'America/Toronto' });
  // the chat writes to the site's own address, which a browser refuses from here: it goes by the recorder like the rest
  const site = arg('up', 'http://localhost:3000'); await ctx.route(`${site}/**`, async (r) => { const a = await r.fetch({ url: r.request().url().replace(site, APP) }); await r.fulfill({ response: a, headers: { ...a.headers(), 'access-control-allow-origin': '*' } }); });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  await page.addInitScript(() => { window.__out = 0; window.open = () => { window.__out++; return null; }; navigator.share = () => { window.__out++; return Promise.resolve(); }; });
  let errors = []; let refused = []; let calls = 0;
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200))); page.on('dialog', (d) => void d.dismiss());
  // a part that failed shows its own card and reports itself: the page goes on, but it is a crash
  page.on('request', (r) => { if (r.url().includes('/api/client-error')) { let b = {}; try { b = r.postDataJSON(); } catch { /* no body */ } errors.push(`${String(b.message ?? '').slice(0, 160)} (${String(b.stack ?? '').split('\n')[0].slice(0, 120)})`); } });
  page.on('response', (r) => { if (/\/api\//.test(r.url())) { calls++; if (r.status() >= 500) refused.push(`${r.status()} ${new URL(r.url()).pathname}`); } });
  // still: nothing asked of the site is on its way for half a second (live updates excepted), 25 s at most
  const open = new Set(); page.on('request', (r) => { if (/\/api\//.test(r.url()) && !/live|poll|socket|activity|beat|client-error/.test(r.url())) open.add(r); }); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => open.delete(r));
  const quiet = async (ms = 400) => { await page.waitForTimeout(ms); for (let still = 0, i = 0; still < 4 && i < 200; i++) { if (i === 199) open.clear(); // one that never ends is waited for once
     await page.waitForTimeout(125); still = open.size ? 0 : still + 1; } };
  if (email) {
    await page.goto(`${APP}/sign-in`); await page.locator('input[type=email]').first().fill(email, { timeout: 60000 }); await page.locator('input[type=password]').first().fill(PW); await page.getByTestId('submit').click();
    await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 }).catch(async (e) => { if (shots) await page.screenshot({ path: `${shots}/${who}-sign-in.jpg` }); throw e; });
  } else await page.goto(`${APP}/`);
  await quiet(2500);
  const go = async (to) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, to); await quiet(900); };
  const tabs = () => page.evaluate(() => [...document.querySelectorAll('[role=tablist] a[href], a[role=tab][href]')].map((a) => a.getAttribute('href')).filter((h) => h !== '/'));
  const pressed = new Map(); const seen = new Set(); const screens = [];
  const hubs = who === 'admin' ? ADMIN_HUBS : ['cs', 'sales', 'finance', 'fleet'].includes(who) ? hubsFor(STAFF_HUBS, [who]) : [];
  const menu = [...(who === 'admin' ? ADMIN_SECTIONS.flatMap((x) => sectionItems(x, hubs)).map((x) => x.href) : []), ...hubs.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => t.href))].map((h) => `/s?path=${encodeURIComponent(h)}`);
  const own = (await ownScreens(who)).map((p) => p.replace(/^app:/, '')).filter((p) => who === 'renter' || who === 'public' || !p.startsWith('/account')); const last = (p) => /^\/(settings|account)/.test(p);
  const queue = [...(who === 'public' ? ['/', '/more', '/cars', '/saved'] : ['/more']), ...(await tabs()), ...menu, ...own.filter((p) => !last(p))];
  const after = [...own.filter(last), '/chat']; // the portal's work first, its settings at the end
  // the same page with another id or filter is one kind of page; the portal's own pages, not the public site again
  const mine = (h) => (who === 'public' ? !/^\/(s\?path=%2F(admin|staff|owner|investor|account)|owner|investor|account|trip|field|sales|settings)/.test(h) : !/^\/(info|p|deal|car|book)\//.test(h)) && !/sign-?in|sign-?out|logout|auth\//.test(h);
  // a website page inside the app is its own page, and so is each tab of a page
  const inner = (h) => { const u = new URL(h, APP); return u.pathname === '/s' && u.searchParams.get('path') ? u.searchParams.get('path') : h; };
  const kind = (h) => (pattern(decodeURIComponent(inner(h))).replace(/\/S-\d+/, '/:n').replace(/\?.*/, '') + (/[?&](?:tab|view)=[^&]*/.exec(inner(h))?.[0].slice(1) ?? '')).replace(/^\/(car|info|deal|p)\/.*/, (m, k) => (k === 'info' ? m : `/${k}/:x`));
  const add = (h) => { if (h && h.startsWith('/') && mine(h)) (last(h) || h === '/chat' ? after : queue).push(h); };
  while ((queue.length || (queue.push(...after.splice(0)), queue.length)) && screens.length < MAX && Date.now() < until) {
    const path = queue.shift(); if (seen.has(kind(path))) continue; seen.add(kind(path));
    errors = []; refused = [];
    const bad = (what, label) => { problems.push({ who, path, ...(label ? { label } : {}), what }); };
    try {
      await go(path); const was = await state(page); if (kind(was.url) !== kind(path)) { if (seen.has(kind(was.url))) continue; seen.add(kind(was.url)); }
      // how many screens of text the page is long
      const pages = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('div')].filter((d) => d.checkVisibility() && ['auto', 'scroll'].includes(getComputedStyle(d).overflowY) && d.clientHeight > innerHeight / 2).map((d) => Math.ceil((d.scrollHeight - d.clientHeight - 40) / (innerHeight * 0.5)))));
      const s = { path, presses: [], pages }; screens.push(s);
      if (errors.length) bad(`error: ${errors[0]}`); if (refused.length) bad(`answered ${refused[0]}`); const w = wrong.exec(was.text); if (w) bad(`says "${was.text.slice(Math.max(0, w.index - 40), w.index + 60).replace(/\s+/g, ' ')}"`);
      if (shots) await page.screenshot({ path: `${shots}/${who}-${String(screens.length).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 60 });
      const links = () => page.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => a.checkVisibility()).map((a) => a.getAttribute('href')));
      for (const h of await links()) add(h);
      const list = (await controls(page)).filter((c) => !c.on && !NEVER.test(c.label) && !CLOSE.test(c.label)); const here = new Set();
      for (const c of list) {
        if (s.presses.length >= PER || Date.now() > until) break;
        if (here.has(c.label) || (pressed.get(c.label) ?? 0) >= 2) continue; here.add(c.label);
        const tapOn = async (is) => { const x = (await controls(page)).findLast(is); if (!x) throw new Error('gone'); await page.locator(`[data-walk="${x.at}"]`).tap({ timeout: 2500 }); };
        const before = await state(page); const pic = await page.screenshot(); errors = []; refused = []; calls = 0; const out = await page.evaluate(() => window.__out);
        try { await tapOn((x) => x.label === c.label); } catch { continue; }
        pressed.set(c.label, (pressed.get(c.label) ?? 0) + 1); await quiet(500); const after = await state(page);
        if (errors.length) { bad(`error: ${errors[0]}`, c.label); await go('/more'); await go(path); continue; }
        if (refused.length) bad(`answered ${refused[0]}`, c.label);
        const m = wrong.exec(after.text); if (m && !wrong.test(before.text)) bad(`says "${after.text.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, ' ')}"`, c.label);
        if (after.url === before.url && after.text !== before.text) for (const h of await links()) add(h); // a section that opened
        if (after.url !== before.url) { add(after.url); s.presses.push({ label: c.label, goes: after.url }); await go(path); continue; }
        if (after.dialogs > before.dialogs || after.text.length - before.text.length > 40) {
          const shut = (await controls(page)).find((x) => CLOSE.test(x.label) && (after.dialogs > before.dialogs ? x.dialog : true));
          for (const h of await page.evaluate(() => [...document.querySelectorAll('[role=dialog] a[href]')].map((a) => a.getAttribute('href')))) add(h);
          if (shut) { await tapOn((x) => x.label === shut.label).catch(() => {}); await quiet(300); s.presses.push({ label: c.label, close: shut.label }); } else if (after.dialogs > before.dialogs) { await page.keyboard.press('Escape'); await quiet(300); if ((await state(page)).dialogs > before.dialogs) { bad('opens something with no way to close it', c.label); await page.reload(); await quiet(2500); await go(path); } } else s.presses.push({ label: c.label });
        } else if (after.text !== before.text || after.look !== before.look || calls || await page.evaluate(() => window.__out) > out) s.presses.push({ label: c.label });
        else if (!pic.equals(await page.screenshot())) s.presses.push({ label: c.label });
        else bad('does nothing', c.label);
      }
    } catch (e) { bad(`the check stopped: ${String(e.message).split('\n')[0].slice(0, 160)}`); await page.reload().catch(() => {}); await quiet(2000); }
  }
  await ctx.close(); console.log(`${who}: ${screens.length} screens, ${screens.reduce((n, s) => n + s.presses.length, 0)} presses, ${problems.filter((p) => p.who === who).length} problem(s), ${new Set(queue.filter((q) => !seen.has(kind(q))).map(kind)).size} left`);
  return { who, email, screens };
}
const { chromium } = createRequire(import.meta.url)('playwright'); const browser = await chromium.launch();
const todo = arg('who', Object.keys(PEOPLE).join(',')).split(','); const plan = [];
await Promise.all(Array.from({ length: Number(arg('at-once', '3')) }, async () => { for (let w = todo.shift(); w; w = todo.shift()) plan.push(await walk(browser, w).catch((e) => { problems.push({ who: w, path: 'at start', what: String(e.message).slice(0, 300) }); return { who: w, screens: [] }; })); }));
writeFileSync(`${dir}/plan.json`, JSON.stringify(plan)); writeFileSync(`${dir}/problems.json`, JSON.stringify(problems, null, 1));
await browser.close(); await sql.end(); server.close(); server.closeAllConnections();
for (const p of plan) if (!p.screens.length) { console.error(`${p.who}: no screen opened`); process.exitCode = 1; }
