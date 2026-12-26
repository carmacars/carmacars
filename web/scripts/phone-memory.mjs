#!/usr/bin/env node
// REQ-1059 (Dec 13): the phone memory budget of /cars, checked on the live site after each deploy (deploy-vps.yml) and on any
// address (BASE_URL). iPhone Safari ended the /cars tab ("A problem repeatedly occurred") when partner photos (24-megapixel
// originals) were drawn at full size in each card and copied again into every card's drive-off layers: 2.5 GB after one
// scroll. Fails when a card photo is drawn above MAX_MP megapixels, when drive-off layers exist before a tap, or when the
// photos on the page add up to more than BUDGET_MB once decoded. Read only.
import { chromium, devices, webkit } from '@playwright/test';

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const MAX_MP = 2.5;
export const BUDGET_MB = 900;

/** The verdict on what the page holds (pure: scripts/phone-memory.test lives in src/lib/car-fit.test.ts). */
export function verdict(s) {
  const fails = [];
  const big = s.images.filter((i) => i.mp > MAX_MP);
  if (big.length) fails.push(`${big.length} card photo(s) drawn above ${MAX_MP} MP, e.g. ${big[0].src} at ${big[0].nat}`);
  if (s.driveLayers > 0) fails.push(`${s.driveLayers} drive-off layer set(s) made before any tap`);
  if (s.decodedMB > BUDGET_MB) fails.push(`${s.decodedMB} MB of decoded photos (budget ${BUDGET_MB} MB)`);
  if (s.over > 0) fails.push(`a car card passes the right edge of the phone by ${s.over} px`);
  for (const c of s.crashes ?? []) fails.push(`the page broke after ${c}`);
  if (s.form && !(s.form.asked && s.form.drawn)) fails.push('the contact form did not get its security check');
  return fails;
}

async function measure() {
  // PHONE_BROWSER=webkit runs Safari's engine (the daily live audit); the deploy run keeps Chromium
  const b = await (process.env.PHONE_BROWSER === 'webkit' ? webkit : chromium).launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errors = [];
  // WebKit reports a request that the refresh itself cancelled as "due to access control checks": not a broken page.
  p.on('pageerror', (e) => { const m = String(e.message || e); if (!/due to access control checks/.test(m)) errors.push(m.slice(0, 160)); });
  await p.goto(`${BASE}/cars`, { waitUntil: 'load', timeout: 60_000 });
  await p.waitForTimeout(5000);
  for (let k = 0; k < 8; k++) { await p.evaluate(() => window.scrollBy(0, 2500)); await p.waitForTimeout(1200); }
  await p.waitForTimeout(3000);
  const s = await p.evaluate(() => {
    const loaded = [...document.querySelectorAll('.car-card img')].filter((i) => i.complete && i.naturalWidth > 0);
    const images = loaded.map((i) => ({ src: (i.currentSrc || i.src).replace(/^https?:\/\/[^/]+/, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').slice(0, 100),
      nat: `${i.naturalWidth}x${i.naturalHeight}`, mp: (i.naturalWidth * i.naturalHeight) / 1e6 }));
    const decodedMB = Math.round(loaded.reduce((t, i) => t + i.naturalWidth * i.naturalHeight * 4, 0) / 1048576);
    return { cards: document.querySelectorAll('.car-card').length, images, decodedMB, driveLayers: document.querySelectorAll('.car-card .car-drive').length,
      // REQ-318: how far a card passes the right edge of the phone (px)
      over: Math.max(0, ...[...document.querySelectorAll('.car-card')].map((c) => Math.round(c.getBoundingClientRect().right - window.innerWidth))) };
  });
  // REQ-1059 (Dec 14): the page also survives a refresh, each sort and a filter (the error page or a script error = broken)
  s.crashes = [];
  const broken = async (step) => {
    await p.waitForTimeout(2500);
    const panel = await p.locator('h1', { hasText: /Something went wrong|servers are busy|just updated/ }).count();
    const cards = await p.locator('.car-card').count();
    if (panel || !cards || errors.length) s.crashes.push(`${step}${errors.length ? ` (${errors[0]})` : panel ? ' (error page)' : ' (no cars)'}`);
    errors.length = 0;
  };
  await p.reload({ waitUntil: 'load', timeout: 60_000 }); await broken('a refresh');
  const sorts = await p.locator('#fl-sort option').evaluateAll((o) => o.map((x) => x.value)).catch(() => []);
  for (const v of sorts) {
    // on a phone the dates and sorting bar is one "Trip dates" row (REQ-1432), or folded to one line: open it first
    for (const id of ['fleet-trip', 'fleet-fold']) {
      if (!(await p.locator('#fl-sort').isVisible()) && await p.getByTestId(id).isVisible()) await p.getByTestId(id).click({ timeout: 5_000 }).catch(() => {});
    }
    await p.selectOption('#fl-sort', v, { timeout: 10_000 }).catch(() => s.crashes.push(`sort ${v} (no sort box)`));
    await broken(`sort ${v}`);
  }
  if (await p.getByTestId('filter-instant').count()) {
    await p.locator('.fleet-bar__filters').first().click().catch(() => {});
    await p.getByTestId('filter-instant').check({ force: true }).catch(() => {});
    await broken('the Book instantly filter');
  }
  await p.reload({ waitUntil: 'load', timeout: 60_000 }); await broken('a refresh with a sort and filter in the address');
  // REQ-939 (Dec 23): a public form asks for Cloudflare's check once it comes near, and the check is drawn. Nothing is typed or sent.
  // Only in the daily audit (Safari's engine), so a slow answer from Cloudflare never holds a deploy.
  if (process.env.PHONE_BROWSER === 'webkit') {
    let asked = false;
    p.on('response', (r) => { if (r.url().startsWith('https://challenges.cloudflare.com/turnstile/') && r.ok()) asked = true; });
    await p.goto(`${BASE}/contact`, { waitUntil: 'load', timeout: 60_000 });
    await p.locator('form:has(.cf-turnstile)').first().scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {});
    await p.waitForTimeout(8000);
    s.form = { asked, ...(await p.evaluate(() => { const x = document.querySelector('.cf-turnstile');
      return { box: !!x, drawn: x?.getAttribute('data-rendered') === '1', error: x?.getAttribute('data-error') ?? null, token: !!document.querySelector('input[name="cf-turnstile-response"]')?.value }; })) };
  }
  await b.close();
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await measure();
  const fails = verdict(s);
  console.log(`phone memory on ${BASE}/cars (${process.env.PHONE_BROWSER || 'chromium'}): ${s.cards} cards, ${s.images.length} photos drawn, ${s.decodedMB} MB decoded, ${s.driveLayers} drive-off sets, ${s.crashes.length} broken steps`);
  if (s.form) console.log(`contact form security check: script ${s.form.asked ? 'loaded' : 'NOT loaded'}, ${s.form.drawn ? 'drawn' : 'NOT drawn'}, token ${s.form.token ? 'given' : 'not given'}, error ${s.form.error ?? 'none'}`);
  for (const f of fails) console.log(`::error title=phone memory (/cars)::${f}`);
  process.exit(fails.length ? 1 : 0);
}
