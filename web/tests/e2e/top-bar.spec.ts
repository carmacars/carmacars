import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { acceptCookies, db, noOverflow } from './helpers';

// REQ-143 (Nov 28): the top bar of Admin and staff has direct buttons for the most used pages beside Alerts and Account,
// on one row at 375 and with their words on a desktop. REQ-145: the insurance dashboard is one tap away (the top bar
// button, and the Admin menu's Insurance link) for Admin, customer service and Finance. REQ-158: the account items left
// the bar for their own row (account-tools.spec.ts), so the bar is the direct buttons and Alerts.
const SHOTS = 'test-results/top-bar';
const PW = 'correct horse battery';
mkdirSync(SHOTS, { recursive: true });
type Sql = ReturnType<typeof db>;

const phone = () => test.info().project.name.includes('phone');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
async function mkUser(sql: Sql, kind: 'admin' | 'cs' | 'finance' | 'fleet') {
  const id = randomUUID(); const email = `${kind}.tb.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Tb ${kind}`})`;
  if (kind === 'admin') await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  else {
    await sql`insert into user_roles (user_id, role) values (${id}, 'va')`;
    await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function, single_limit_cents) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', ${kind}, 0)`;
  }
  return email;
}
async function signIn(page: Page, email: string, expectPath: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 20_000 });
}
/** The bar's buttons sit on one row on a phone (three a row on a desktop), inside the screen, each with its word shown. */
async function oneRow(page: Page, n: number) {
  const cells = page.locator('.ad__who .gd-frame-links > :is(.hd-act, .hd-more)');
  await expect(cells).toHaveCount(n);
  const boxes = await cells.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); const l = e.querySelector('.hd-lbl'); return { y: Math.round(r.top), right: r.right, clipped: !!l && l.scrollWidth > l.clientWidth + 1, shown: !!l && l.getBoundingClientRect().width > 1 }; }));
  const rows = new Set(boxes.map((b) => b.y)).size;
  expect(rows).toBe(phone() ? 1 : Math.ceil(n / 3));
  for (const b of boxes) { expect(b.right).toBeLessThanOrEqual(await page.evaluate(() => innerWidth)); expect(b.clipped).toBe(false); expect(b.shown).toBe(true); }
  await noOverflow(page);
}

test('Admin: To do, Bookings, Insurance and Visitors on the top bar; Insurance one tap, also from the menu', async ({ browser }) => {
  test.setTimeout(90_000);
  const sql = db();
  const email = await mkUser(sql, 'admin');
  const ctx = await browser.newContext({ viewport: phone() ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: phone(), baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await signIn(page, email, '/admin');
  await page.goto('/admin/bookings', { waitUntil: 'networkidle' });
  for (const t of ['todo', 'bookings', 'insurance', 'visitors']) await expect(page.getByTestId(`top-${t}`)).toBeVisible();
  await expect(page.getByTestId('alerts-bell')).toBeVisible();
  // REQ-797: one Menu button holds the assistant, What's new (when unseen), Guide, Sound, Report a bug and Sign out
  await expect(page.getByTestId('account-menu-button')).toBeVisible();
  await expect(page.getByTestId('sound-toggle')).toHaveCount(1);
  await expect(page.getByTestId('top-bookings')).toHaveAttribute('aria-current', 'page');
  // the four buttons, the alerts bell and the sound toggle (REQ-724)
  await oneRow(page, 5);
  await page.locator('.ad__who').screenshot({ path: `${SHOTS}/${test.info().project.name}-admin.png` });
  // one tap: the top bar button opens the insurance dashboard
  await page.getByTestId('top-insurance').click();
  await page.waitForURL(/\/admin\/insurance-replacements$/);
  await expect(page.getByTestId('top-insurance')).toHaveAttribute('aria-current', 'page');
  // and the menu's Insurance link (in Bookings, open on every phone menu)
  await page.goto('/admin/bookings', { waitUntil: 'networkidle' });
  if (phone()) await page.getByTestId('nav-menu').click();
  const nav = page.getByTestId('admin-nav');
  await nav.getByRole('link', { name: 'Insurance', exact: true }).click();
  await page.waitForURL(/\/admin\/insurance-replacements$/);
  await ctx.close();
  await sql.end();
});

for (const [fn, buttons, insurance] of [['cs', ['todo', 'requests', 'insurance', 'visitors'], true], ['finance', ['todo', 'money', 'insurance', 'owners'], true], ['fleet', ['todo', 'jobs', 'map', 'checks'], false]] as const) {
  test(`staff ${fn}: the function's own buttons on the top bar${insurance ? ', Insurance one tap' : ''}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const sql = db();
    const email = await mkUser(sql, fn);
    const ctx = await browser.newContext({ viewport: phone() ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: phone(), baseURL: test.info().project.use.baseURL });
    const page = await ctx.newPage();
    await signIn(page, email, '/staff');
    await page.goto('/staff', { waitUntil: 'networkidle' });
    for (const t of buttons) await expect(page.getByTestId(`top-${t}`)).toBeVisible();
    await expect(page.getByTestId('top-todo')).toHaveAttribute('aria-current', 'page');
    // the function's buttons, the alerts bell and the sound toggle (REQ-724)
    await oneRow(page, buttons.length + 2); // the function's buttons, the alerts bell and the Menu button
    if (insurance) {
      await page.getByTestId('top-insurance').click();
      await page.waitForURL(/\/staff\/insurance-replacements$/);
    } else await expect(page.getByTestId('top-insurance')).toHaveCount(0);
    await ctx.close();
    await sql.end();
  });
}
