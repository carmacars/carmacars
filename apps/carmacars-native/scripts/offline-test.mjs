#!/usr/bin/env node
// REQ-1321: the app with no signal, tried in its web export (as scripts/crash-test.mjs): what a renter opened is there
// after the app was closed and opened again offline, and gone after signing out; a field photo and typed readings survive the
// same and the photo is sent by itself when the signal is back.
//   DATABASE_URL=<local db> node scripts/offline-test.mjs --app http://localhost:4600 --out /tmp/offline
// The renter is the local database's own; the field day is a made-up one answered here (a job needs a whole booking).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { account, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600'); const out = arg('out', '/tmp/offline'); mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
const JOB = '00000000-0000-4000-8000-000000000001';
const at = new Date().toISOString();
const TODAY = { day: at.slice(0, 10), on_shift: true, shift: null, clock: null, counts: { must: 1, done: 0 }, cards: [{ type: 'job', key: 'k1', must: true, done: false, id: JOB, leg: 'return', status: 'scheduled', at, place: 'Garage P3', vehicle: { id: 'v', name: 'Test Car', plate: 'TEST 1' }, booking: null, blockers: [] }] };
const TASK = { job: { id: JOB, kind: 'handover', status: 'in_progress', scheduled_at: at, place: 'Garage P3', instructions: null, started_at: at, completed_at: null }, report_kind: 'return', vehicle: { name: 'Test Car', plate: 'TEST 1', colour: null, odometer_km: 100 },
  booking: null, ready: null, shots: [{ seq: 1, shot: 'front', guide: null }, { seq: 2, shot: 'rear', guide: null }], report: null, defaults: null };
const browser = await chromium.launch(); const bad = [];
const ok = (yes, what) => { console.log(`${yes ? 'ok  ' : 'BAD '} ${what}`); if (!yes) bad.push(what); };
// "no signal": the app's own files still load (on a phone they are in the app), its API does not
async function open(who) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 43.65, longitude: -79.38 } });
  const page = await ctx.newPage(); const s = { page, ctx, off: false, sent: [] };
  page.on('pageerror', (e) => ok(false, `${who}: ${e.message.slice(0, 200)}`));
  await page.route(/\/api\//, async (r) => {
    if (s.off) return r.abort('internetdisconnected');
    const path = new URL(r.request().url()).pathname; const json = (data) => r.fulfill({ json: { ok: true, data } });
    if (who === 'field' && path.endsWith('/field/today')) return json(TODAY);
    if (who === 'field' && path.endsWith(`/field/jobs/${JOB}`)) return json(TASK);
    if (/\/field\/jobs\/.+\/photo/.test(path)) { s.sent.push(path); return json({ key: `k/${s.sent.length}.jpg` }); }
    return r.continue();
  });
  await page.goto(`${APP}/sign-in`);
  await page.locator('input').nth(1).waitFor({ timeout: 60000 });
  await page.locator('input').nth(0).fill(await account(who)); await page.locator('input').nth(1).fill(PW);
  await page.getByTestId('submit').click();
  await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 });
  return s;
}
const shows = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first().waitFor({ timeout: 30000 }).then(() => true, () => false);

async function renter() {
  const s = await open('renter'); const { page } = s;
  await page.goto(`${APP}/trips`); await page.getByTestId('trip-hero').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(6000); // the nearest trip is kept ahead
  s.off = true; await page.goto(`${APP}/trips`);
  ok(await shows(page, 'trip-hero'), 'renter: Trips opens with no signal after a restart');
  ok(/what was loaded .*(a|p)\.m\. Changes/.test(await page.getByTestId('offline-banner').innerText().catch(() => '')), 'renter: the bar says from when');
  await page.screenshot({ path: `${out}/trips.png` });
  await page.getByTestId('trip-hero').first().click();
  ok(await shows(page, 'trip'), 'renter: the nearest trip opens though it was never opened before');
  await page.screenshot({ path: `${out}/trip.png` });
  s.off = false; await page.goto(`${APP}/trips`); await page.getByTestId('trip-hero').first().waitFor({ timeout: 60000 });
  const files = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fs:cache/saved/') && !k.endsWith('/')).length);
  const plain = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('fs:cache/saved/')).some(([, v]) => /"(car|hero|number)"/.test(atob(v))));
  ok(await files() > 0 && !plain, 'renter: what is kept is sealed');
  // this page's Sign out has no question first (a browser draws no Alert)
  await page.goto(`${APP}/auth/choose-portal`); await page.getByText('Sign out', { exact: true }).last().click();
  await page.waitForTimeout(3000);
  ok(await files() === 0, 'renter: nothing is kept after signing out');
  await s.ctx.close();
}
async function field() {
  const s = await open('field'); const { page } = s;
  await page.goto(`${APP}/field`); await page.getByTestId('card-k1').waitFor({ timeout: 60000 }); await page.waitForTimeout(2500);
  s.off = true; await page.goto(`${APP}/field`);
  ok(await shows(page, 'card-k1'), 'field: Today opens with no signal after a restart');
  await page.getByTestId('card-k1').click();
  ok(await shows(page, 'odometer'), 'field: the job opens though it was never opened before');
  await page.getByTestId('odometer').fill('12345');
  // three at once from the camera roll, in no set order (REQ-1371)
  const pick = page.waitForEvent('filechooser', { timeout: 15000 }); await page.getByTestId('add-photos').click(); await (await pick).setFiles(['a', 'b', 'c'].map((n) => ({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: JPEG })));
  ok(await shows(page, 'photos-waiting'), 'field: the photos wait on the phone');
  await page.screenshot({ path: `${out}/job.png` });
  await page.goto(`${APP}/field/job/${JOB}`); await shows(page, 'odometer');
  await page.waitForTimeout(1000);
  ok(await page.getByTestId('odometer').inputValue() === '12345', 'field: the reading is still there after a restart');
  ok(await shows(page, 'photos-waiting') && s.sent.length === 0 && await page.getByText('Photos (3)').count() > 0, 'field: so are the three photos');
  s.off = false;
  await page.getByTestId('photos-waiting').waitFor({ state: 'detached', timeout: 25000 }).catch(() => {});
  ok(s.sent.length === 3, `field: the three photos are sent by themselves once the signal is back (${s.sent.length})`);
  await s.ctx.close();
}
const only = arg('only');
await Promise.all([only !== 'field' && renter(), only !== 'renter' && field()].filter(Boolean).map((p) => p.catch((e) => ok(false, e.message.split('\n')[0]))));
await browser.close(); await sql.end();
console.log(bad.length ? `OFFLINE TEST FAILED: ${bad.length}` : 'OFFLINE TEST PASSED');
process.exit(bad.length ? 1 : 0);
