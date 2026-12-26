#!/usr/bin/env node
// REQ-1253 (the owner, Dec 22: "The games still don't work in any of the reward sections on the app"): signs in to the app as
// each portal that has Rewards (renter, owner, office staff, field staff) and as an Admin who previews each one, opens the
// Rewards screen, plays a game to its prize and reads the points. Local only: it makes test people in the local database.
//
// Needs the app's web export served beside a local site (as tap-test.mjs):
//   APP_API_URL=http://localhost:4600 npx expo export --platform web --output-dir <dir>, a proxy serving it on --app.
//   DATABASE_URL=postgresql://postgres@127.0.0.1:54322/<db> node scripts/rewards-play-test.mjs --app http://localhost:4600 --out /tmp/play
//   --game jar   every play is that game (the local database's game weights), to run each game to its end
//   --game all   a new renter plays each of the games the database deals, one after the other
//   --only renter,preview   these people only
// Exit 1 when any Rewards screen has no game, refuses the play, or shows no prize.
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const APP = arg('app', 'http://localhost:4600'); const out = arg('out', '/tmp/play'); mkdirSync(out, { recursive: true });
const DB = process.env.DATABASE_URL ?? '';
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) { console.error('DATABASE_URL must be a local database'); process.exit(2); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const postgres = createRequire(path.resolve(HERE, '../../../web/package.json'))('postgres');
const { chromium } = createRequire(import.meta.url)('playwright');
const sql = postgres(DB, { max: 1, onnotice: () => {} });
const PW = 'correct horse battery staple';
const hash = (pw) => { const s = randomBytes(16); return `scrypt$${s.toString('base64')}$${scryptSync(pw, s, 64).toString('base64')}`; };
const only = arg('only', '').split(',').filter(Boolean);
const deal = (g) => sql`update program_settings set game_weights = (select jsonb_object_agg(k, case when k = ${g} then 1 else 0 end) from jsonb_object_keys(game_weights) k)`;
if (arg('game') && arg('game') !== 'all') await deal(arg('game'));

async function person(key, roles, extra) {
  const id = randomUUID(); const email = `play.${key}.${Date.now()}@example.test`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Play ${key}`})`;
  for (const r of roles) await sql`insert into user_roles (user_id, role) values (${id}, ${r})`;
  await sql`insert into local_auth.users (id, email, password_hash, email_confirmed_at) values (${id}, ${email}, ${hash(PW)}, now())`;
  if (extra) await extra(id, email);
  return email;
}
const browser = await chromium.launch();
const results = [];
async function open(page, p) { await page.evaluate((h) => { history.pushState({}, '', h); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, p); }
async function signIn(email) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, reducedMotion: arg('motion') ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message.slice(0, 200)));
  page.api = []; page.on('response', async (r) => { if (/\/api\/m\/v1\/(portal|account\/rewards|owner\/rewards|screen)/.test(r.url())) page.api.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}${r.ok() ? '' : ' ' + (await r.text().catch(() => '')).slice(0, 160)}`); });
  await page.goto(`${APP}/sign-in`); await page.locator('input').nth(1).waitFor({ timeout: 60000 });
  await page.locator('input').nth(0).fill(email); await page.locator('input').nth(1).fill(PW); await page.getByTestId('submit').click();
  await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return page;
}
async function playOn(page, name, screen) {
  const r = { name, ok: false, said: '' };
  await open(page, screen);
  const play = page.getByTestId('rewards-game-play').last();
  try {
    await play.waitFor({ timeout: 20000 }).catch(() => { throw new Error('no game on the Rewards screen'); });
    await play.scrollIntoViewIfNeeded(); await play.click();
    const stage = page.getByTestId('rewards-game-stage').last(); const err = page.getByTestId('rewards-game-error').last();
    await stage.or(err).first().waitFor({ timeout: 30000 }).catch(() => { throw new Error('Play did nothing'); });
    if (await err.isVisible().catch(() => false)) throw new Error(`refused: ${await err.innerText()}`);
    await page.waitForTimeout(arg('motion') ? 1500 : 600);
    r.stage = (await stage.innerText()).split('\n')[0]; await page.screenshot({ path: `${out}/${name}-stage.png` });
    // the game's own controls to its end, never Skip
    const won = page.getByTestId('rewards-game-won').last(); const end = Date.now() + 25000;
    const controls = stage.locator('[data-testid^="game-cup-"], [data-testid^="game-box-"], [data-testid^="jar-choice-"], [data-testid="game-next"], [data-testid="game-action"]');
    while (!(await won.isVisible()) && Date.now() < end) {
      for (const c of await controls.all()) if (await c.isEnabled({ timeout: 300 }).catch(() => false)) { await c.click({ timeout: 1000 }).catch(() => {}); break; }
      await page.waitForTimeout(250);
    }
    if (!(await won.isVisible())) throw new Error('the game never came to its prize');
    r.said = (await won.innerText()).replace(/\s+/g, ' '); r.ok = /\+\d+ points/.test(r.said);
  } catch (e) { r.said = e.message; }
  await page.screenshot({ path: `${out}/${name}.png` }).catch(() => {});
  r.api = page.api.splice(0).filter((x) => !/ 200$/.test(x)); if (page.errors.length) r.errors = page.errors.splice(0);
  results.push(r); console.log(`${r.ok ? 'PASS' : 'FAIL'} ${name}: ${r.stage ? `[${r.stage}] ` : ''}${r.said}${r.api.length ? ` | ${r.api.join(' ; ')}` : ''}${r.errors ? ` | page error ${r.errors[0]}` : ''}`);
}
const PEOPLE = {
  renter: [['renter'], async (id, email) => { await sql`insert into renters (user_id, legal_name, email) values (${id}, 'Play Renter', ${email})`; }, '/account/rewards'],
  // signed up, no request sent yet: no renters row (7396)
  newrenter: [['renter'], null, '/account/rewards'],
  owner: [['owner'], async (id, email) => { await sql`insert into owners (user_id, owner_type, legal_name, status, email) values (${id}, 'individual', 'Play Owner', 'active', ${email})`; }, '/owner/rewards'],
  staff: [['va'], async (id) => { await sql`insert into staff_profiles (user_id, staff_type, va_function, is_active) values (${id}, 'va', 'cs', true)`; }, '/s?path=%2Fstaff%2Frewards'],
  field: [['field'], async (id) => { await sql`insert into staff_profiles (user_id, staff_type, field_function, is_active) values (${id}, 'field', 'driver', true)`; }, '/s?path=%2Fstaff%2Ffield%2Frewards']
};
if (arg('game') === 'all') {
  const [{ game_weights: before }] = await sql`select game_weights from program_settings`;
  only.push('all');
  for (const g of Object.keys(before).filter((k) => k !== 'pump')) {
    await deal(g);
    const page = await signIn(await person(`g${g}`, ['renter'])); await playOn(page, `game-${g}`, '/account/rewards'); await page.context().close();
  }
  await sql`update program_settings set game_weights = ${sql.json(before)}`;
}
const want = (k) => !only.length || only.includes(k);
for (const [k, [roles, extra, screen]] of Object.entries(PEOPLE)) {
  if (!want(k)) continue;
  const page = await signIn(await person(k, roles, extra)); await playOn(page, k, screen); await page.context().close();
}
// the Admin's Preview as (More), each demo account that has Rewards
if (want('preview')) {
  const demos = [['verify-signin', 'renter'], ['verify-owner', 'owner'], ['verify-va-cs', 'va_cs'], ['verify-field', 'field']];
  const rows = [];
  for (const [n, role] of demos) { const email = `${n}@carmacars.ca`; const [u] = await sql`select id from users where email = ${email}`; rows.push({ user_id: u?.id ?? randomUUID(), email, role }); }
  await sql`select public.server_verify_accounts(${sql.json(rows)})`;
  const page = await signIn(await person('admin', ['admin']));
  for (const [demo, screen] of [['renter', '/account/rewards'], ['owner', '/owner/rewards'], ['cs', PEOPLE.staff[2]], ['field', PEOPLE.field[2]]]) {
    await open(page, '/more'); await page.getByTestId('more-preview').last().click({ timeout: 30000 }).catch(() => {}); const b = page.getByTestId(`preview-${demo}`).last();
    await b.waitFor({ timeout: 30000 }).catch(() => {}); await b.click({ timeout: 5000 }).catch(() => {});
    await page.getByTestId('preview-bar').last().waitFor({ timeout: 20000 }).catch(() => {}); await page.waitForTimeout(1500);
    await playOn(page, `preview-${demo}`, screen);
    await page.getByTestId('preview-back').last().click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1500);
  }
}
await browser.close(); await sql.end();
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? `REWARDS PLAY TEST FAILED: ${bad} of ${results.length}` : `REWARDS PLAY TEST PASSED: ${results.length} screens`);
process.exit(bad ? 1 : 0);
