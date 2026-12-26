#!/usr/bin/env node
// REQ-1323 (the owner, Dec 24: "There's a lot of stuff that still looks like it's buggy and has text overlapping"): a picture of
// every screen, to be looked at by a person. The number checks (layout-check) passed screens a look showed broken, and
// nothing tried the phone's own larger text setting. Each screen is one tall picture; sheets of them are for the eye.
//   node scripts/look.mjs --app http://localhost:4600 --who x@example.test --file opened-admin.json --out /tmp/look
//   --size 375x667,440x956,1024x1366   --text 1,1.5   (1.5 is the most the app grows its words, src/rn.js)
//   a size can carry the insets the phone keeps free: 466x678:0,84,34,0 (top,right,bottom,left). The iPhone Duo in points:
//   folded 466x678:0,84,34,0 (its status bar and camera stand at the right), open 951x669:0,84,34,0, open and turned
//   669x951:82,0,34,0, beside another app 469x669:0,0,34,0
//   --per 6   screens on a sheet   --only 3,17   only these numbers of the list
// The password comes from TAP_PASSWORD (a local test person, never a real one).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600');
const out = arg('out', '/tmp/look');
const PER = Number(arg('per', '6'));
const only = arg('only') ? new Set(arg('only').split(',').map(Number)) : null;
const paths = arg('paths') ? arg('paths').split(',') : JSON.parse(readFileSync(arg('file'), 'utf8'));
const { chromium } = createRequire(import.meta.url)('playwright');

// a phone multiplies every font size and line height by the person's text size; the web export does not, so this does
const bigger = (k) => {
  const last = new WeakMap(); // what was set here, so a new value from the app is told from our own
  const props = [['font-size', 'fontSize'], ['line-height', 'lineHeight']];
  // a Text or a field carries its size in a class; a Text inside a Text inherits it, unless its own class changes it
  const sheet = (e, cls, js) => {
    if (/css-(146c3p1|11aywtz)/.test(cls)) return getComputedStyle(e)[js];
    if (!/css-1jxf684/.test(cls) || !e.parentElement) return '';
    const v = getComputedStyle(e)[js]; return v === getComputedStyle(e.parentElement)[js] ? '' : v;
  };
  const one = (e) => {
    if (e.closest?.('[role=tablist]')) return; // the tab bar's words do not grow
    const cls = typeof e.className === 'string' ? e.className : ''; const was = last.get(e) ?? {};
    const now = { cls };
    for (const [css, js] of props) {
      const inline = e.style?.getPropertyValue(css) ?? '';
      if (inline && inline === was[css] && was.cls === cls) { now[css] = inline; continue; }
      if (inline === was[css]) e.style?.removeProperty(css);
      const own = e.style?.getPropertyValue(css) || sheet(e, cls, js);
      if (!/px$/.test(own)) continue;
      now[css] = `${Math.round(parseFloat(own) * k * 100) / 100}px`; e.style.setProperty(css, now[css], 'important');
    }
    last.set(e, now);
  };
  const all = (n) => { if (n.nodeType !== 1) return; one(n); n.querySelectorAll('*').forEach(one); };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') one(m.target); else m.addedNodes.forEach(all); } })
    .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
};

const browser = await chromium.launch();
// one sign-in for every size: the sign-in door allows only a few a minute
const signIn = async () => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } }); const page = await ctx.newPage();
  await page.goto(`${APP}/sign-in`);
  await page.locator('input').nth(1).waitFor({ timeout: 60000 });
  await page.locator('input').nth(0).fill(arg('who')); await page.locator('input').nth(1).fill(process.env.TAP_PASSWORD ?? '');
  await page.getByTestId('submit').click();
  await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 }).catch(async () => { throw new Error(`not signed in: ${(await page.evaluate(() => document.body.innerText)).slice(0, 300)}`); });
  await page.waitForTimeout(2000);
  const state = await ctx.storageState(); await ctx.close(); return state;
};
const storageState = arg('who') ? await signIn() : undefined;
await Promise.all(arg('size', '375x667').split(/,(?=\d+x)/).flatMap((size) => arg('text', '1').split(',').map(async (k) => {
  const [box, free] = size.split(':'); const [w, h] = box.split('x').map(Number); const dir = `${out}/${box}-${k}`; mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ storageState, viewport: { width: w, height: h }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' /* parts below the fold are drawn at once */ });
  const page = await ctx.newPage();
  if (free) { const [top, right, bottom, left] = free.split(',').map(Number); await (await ctx.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } }); }
  if (Number(k) !== 1) await page.addInitScript(bigger, Number(k));
  await page.goto(`${APP}/`);
  await page.waitForTimeout(3000);
  const made = [];
  for (const [n, p] of paths.entries()) {
    if (only && !only.has(n)) continue;
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, p);
    await page.waitForTimeout(900); await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(500);
    // the whole screen in one picture: the window grows to what the screen in front scrolls to
    const tall = await page.evaluate(() => Math.max(innerHeight, ...[...document.querySelectorAll('div')].filter((d) => d.checkVisibility() && ['auto', 'scroll'].includes(getComputedStyle(d).overflowY)
      && d.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2))).map((d) => innerHeight + d.scrollHeight - d.clientHeight)));
    await page.setViewportSize({ width: w, height: Math.min(tall, h * 7) }); await page.waitForTimeout(500);
    const f = `${dir}/${String(n).padStart(3, '0')}.png`; await page.screenshot({ path: f }); made.push([f, n, p]);
  }
  for (let i = 0; i < made.length; i += PER) execFileSync('montage', [...made.slice(i, i + PER).flatMap(([f, n, p]) => ['-label', `${n} ${p.slice(0, 48)}`, f]), '-tile', `${PER}x1`, '-geometry', '+12+6', '-gravity', 'north', '-background', '#88a', `${dir}/sheet-${String(i / PER).padStart(2, '0')}.png`]);
  writeFileSync(`${dir}/list.json`, JSON.stringify(made.map(([, n, p]) => [n, p])));
  await ctx.close();
})));
await browser.close();
