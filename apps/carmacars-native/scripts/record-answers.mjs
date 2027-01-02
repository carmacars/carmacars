#!/usr/bin/env node
// REQ-1323: opens the chosen screens of each portal in the app's web export and keeps what the site answered (answers.mjs), for
// the check on the Simulator (sim-devices.mjs). Also kept: which screens scroll, and where the tabs and the first conversation
// are on a folded iPhone Duo. Needs the local site and its database:
//   DATABASE_URL=... node scripts/record-answers.mjs --up http://localhost:3000 --web build/web --port 4610 --dir build/answers
// With --alerts: the pages the alerts of sim-taps.mjs name, in place of the chosen screens (alerts.json).
// The export is made with APP_API_URL=http://localhost:<port>.
import { createRequire } from 'node:module';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { record } from './answers.mjs';
import { account, PW, sql } from './local-people.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const dir = arg('dir', 'build/answers'); const up = arg('up', 'http://localhost:3000'); const port = Number(arg('port', '4610')); const APP = `http://localhost:${port}`;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const server = await record({ dir, up, port, web: arg('web', 'build/web') });
const s = (p) => `/s?path=${encodeURIComponent(p)}`;
const slug = (await (await fetch(`${up}/api/m/v1/book/fleet`)).json()).data?.cars?.[0]?.slug;
const bookingOf = async (email) => (await sql`select b.booking_number as n from bookings b join renters r on r.id = b.renter_id join users u on u.id = r.user_id where u.email = ${email} order by b.booking_number limit 1`)[0]?.n;
const [any] = await sql`select booking_number as n from bookings where not coalesce(is_test, false) order by booking_number limit 1`.catch(() => sql`select booking_number as n from bookings order by booking_number limit 1`);
// the tab screens come first: the tabs are tapped from there
const SCREENS = {
  public: () => ['/more', '/', '/cars', `/car/${slug}`, '/chat', '/book', '/saved', '/list-your-car/apply', '/info/how-it-works', '/info/faq'],
  renter: (n) => ['/more', '/trips', `/trip/${n}/chat`, '/chat', `/trip/${n}`, '/cars', '/account/profile', '/account/rewards', `/trip/${n}/pay`, `/trip/${n}/sign`, `/trip/${n}/check-in`, '/account/documents', '/account/notifications', '/saved'],
  admin: () => ['/more', '/todo', s('/admin/messages'), s('/admin/settings'), s('/admin/money?tab=day'), '/bookings', s(`/admin/bookings/${any?.n}`), s('/admin/calendar'), '/fleet', s('/admin/sales-leads'), s('/admin/handovers'), s('/admin/requests'), s('/admin/overview'), s('/admin/insurance-replacements')],
  cs: () => ['/more', s('/staff'), s('/staff/messages'), s('/staff/bookings'), s(`/staff/bookings/${any?.n}`), s('/staff/requests'), s('/staff/calendar'), s('/staff/renters'), s('/staff/handovers'), s('/staff/offers/new'), s('/staff/cars'), s('/staff/scorecard'), s('/staff/profile')],
  owner: () => ['/more', '/owner', '/owner/bookings', '/owner/money', '/chat', '/owner/vehicles', '/owner/statements', '/owner/invoices', '/owner/documents', '/owner/payouts', '/owner/vehicles/add', '/owner/guide', '/owner/rewards', '/owner/account'],
  field: () => ['/more', s('/staff/field'), s('/staff/field/shifts'), s('/staff/field/pay'), s('/staff/field/check-ins'), s('/staff/field/old-photos'), s('/staff/field/now'), s('/staff/field/help'), s('/staff/field/guide'), s('/staff/field/training'), s('/staff/field/profile'), s('/staff/field/rewards'), s('/staff/field/map')]
};
const taps = process.argv.includes('--alerts') ? await (await import('./tap-alerts.mjs')).tapAlerts() : null;
if (taps) { for (const w of Object.keys(SCREENS)) delete SCREENS[w]; for (const t of taps) SCREENS[t.who] = () => ['/more', ...t.alerts.map((a) => a.screen)]; writeFileSync(`${dir}/alerts.json`, JSON.stringify(taps, null, 1)); }
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const mid = (b) => (b ? { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } : null);
const who = arg('who', Object.keys(SCREENS).join(',')).split(',');
const people = await Promise.all(who.map(async (w) => {
  const mine = taps?.find((t) => t.who === w); const email = mine?.email ?? (w === 'public' ? null : await account(w));
  const ctx = await browser.newContext({ viewport: { width: 466, height: 678 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await (await ctx.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 84, bottom: 34, left: 0 } });
  if (email) {
    await page.goto(`${APP}/sign-in`); await page.locator('input[type=email]').first().waitFor({ timeout: 60000 });
    await page.locator('input[type=email]').first().fill(email); await page.locator('input[type=password]').first().fill(PW); await page.getByTestId('submit').click();
    await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 60000 });
  } else await page.goto(`${APP}/`);
  await page.waitForTimeout(2500);
  const go = async (to) => {
    await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, to);
    await page.waitForTimeout(900); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(400);
  };
  const screens = []; let tabs = [];
  for (const p of SCREENS[w](w === 'renter' ? await bookingOf(email) : null)) {
    await go(p);
    // what the finger will look for must be on the alert's page and not on the one before it
    for (const a of mine?.alerts ?? []) if (p === '/more' || p === a.screen) {
      const at = (a.id ? page.getByTestId(a.id) : page.getByText(a.has)).filter({ visible: true }).first();
      const there = p === '/more' ? await at.count() > 0 : await at.waitFor({ timeout: 20000 }).then(() => true, () => false);
      if (there !== (p !== '/more')) { console.error(`${w}: ${p} ${there ? 'shows' : 'does not show'} ${a.id ?? a.has}`); process.exitCode = 1; }
    }
    const more = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('div')].filter((d) => d.checkVisibility() && ['auto', 'scroll'].includes(getComputedStyle(d).overflowY)
      && d.contains(document.elementFromPoint(innerWidth / 3, innerHeight / 2))).map((d) => d.scrollHeight - d.clientHeight)));
    const one = { path: p, more, pull: await page.getByTestId('ptr').filter({ visible: true }).count() > 0 };
    const row = page.getByTestId('msg-row').filter({ visible: true }).first();
    if (/messages/.test(p) && !mine) await row.waitFor({ timeout: 10000 }).catch(() => {});
    if (/messages/.test(p) && !mine && await row.count()) { one.row = mid(await row.boundingBox()); await row.click(); await page.waitForTimeout(3000); }
    screens.push(one);
    if (p === '/more') {
      for (const t of await page.locator('[data-testid^="rail-"]:not([data-testid="rail-tabs"])').all()) tabs.push({ id: await t.getAttribute('data-testid'), label: await t.getAttribute('aria-label'), ...mid(await t.boundingBox()) });
      for (const t of tabs) { await page.getByTestId(t.id).click(); await page.waitForTimeout(1500); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); t.path = await page.evaluate(() => location.pathname); }
    }
  }
  await ctx.close(); console.log(`${w}: ${screens.length} screens, ${tabs.length} tabs, ${screens.filter((x) => x.row).length} conversation(s)`);
  return { who: w, email, tabs, screens };
}));
writeFileSync(`${dir}/screens.json`, JSON.stringify(people, null, 1));
await browser.close(); await sql.end(); server.close(); server.closeAllConnections();
if (people.some((p) => !p.tabs.length)) { console.error('no tabs found: the app did not draw the iPhone Duo\'s side bar'); process.exit(1); }
