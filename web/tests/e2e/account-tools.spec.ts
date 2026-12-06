import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { acceptCookies, db, noOverflow } from './helpers';

// REQ-158 (Nov 28, the owner: "None of the buttons under account even work. Like, I can't press the what's new button, and
// also those buttons shouldn't be hidden like that. Anyways, you can fit more than 2 buttons side by side on the top
// dash."). On a 375px phone (touch), Admin: no "Working as" switch, every account item visible without opening a menu,
// What's new, Guide, Report a bug and Sign out each open with one tap, the To do tiles and the board's buttons 3 or more
// a row. Staff: the same buttons, visible.
const SHOTS = 'test-results/account-tools';
const PW = 'correct horse battery';
mkdirSync(SHOTS, { recursive: true });
type Sql = ReturnType<typeof db>;
const phone = () => test.info().project.name.includes('phone');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

async function mkUser(sql: Sql, kind: 'admin' | 'cs') {
  const id = randomUUID(); const email = `${kind}.at.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`At ${kind}`})`;
  if (kind === 'admin') await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  else {
    await sql`insert into user_roles (user_id, role) values (${id}, 'va')`;
    await sql`insert into staff_profiles (user_id, staff_type, va_function, home_address, home_postal_code, onboarding_exempt) values (${id}, 'va', 'cs', '1 Test Lane, Testville', 'X9X 9X9', true)`;
  }
  return { id, email };
}
async function phonePage(browser: import('@playwright/test').Browser) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, baseURL: test.info().project.use.baseURL });
  return ctx.newPage();
}
async function signIn(page: Page, email: string, expectPath: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).tap();
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 20_000 });
}
/** The cells' tops: how many sit on the first row. */
async function firstRow(page: Page, selector: string) {
  const tops = await page.locator(selector).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => Math.round(e.getBoundingClientRect().top)));
  return tops.filter((t) => t === tops[0]).length;
}
const TOOLS = ['assistant-open', 'guide-me-open', 'bug-report-open', 'sound-toggle'];
async function menu(page: Page) { const b = page.getByTestId('account-menu-button'); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.tap(); return page.getByTestId('account-menu-panel'); }

test('Admin on a phone: no field work switch, the account items are visible buttons and each opens with one tap', async ({ browser }) => {
  test.skip(!phone(), 'phone widths only');
  test.setTimeout(120_000);
  const sql = db();
  const admin = await mkUser(sql, 'admin');
  // the owner's case: a field job of his own no longer makes an Admin field staff (migration 5247)
  const car = await sql`select id from vehicles limit 1`;
  if (car[0]) await sql`insert into field_jobs (vehicle_id, kind, scheduled_at, assigned_to, dispatched_by) values (${car[0].id}, 'detail', now() + interval '1 day', ${admin.id}, ${admin.id})`;
  const page = await phonePage(browser);
  try {
    await signIn(page, admin.email, '/admin');
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('role-switch')).toHaveCount(0);
    await expect(page.getByTestId('role-field')).toHaveCount(0);
    // REQ-797: one Menu button; Guide and Guide me are one item, What's new shows only when there is something unseen
    await expect(page.getByTestId('account-menu-button')).toHaveCount(1);
    await expect(page.getByTestId('guide-link')).toHaveCount(0);
    const tools = await menu(page);
    for (const t of TOOLS) await expect(tools.getByTestId(t), t).toBeVisible();
    await expect(tools.getByTestId('whats-new-link')).toHaveCount(0);
    await expect(tools.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(await firstRow(page, '.ad-board > li'), 'To do tiles a row').toBeGreaterThanOrEqual(3);
    expect(await firstRow(page, '.ad-today__actions > .btn'), 'board buttons a row').toBeGreaterThanOrEqual(3);
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/admin-375.png`, fullPage: false });

    // Report a bug: one tap opens the form
    await tools.getByTestId('bug-report-open').tap();
    await expect(page.getByTestId('bug-report-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('bug-report-dialog')).toBeHidden();
    // Guide me: one tap opens its list
    await tools.getByTestId('guide-me-open').tap();
    await expect(page.getByTestId('guide-me-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    // Guide: the written guide is the first item of the Guide menu
    await (await menu(page)).getByTestId('guide-me-open').tap();
    await page.getByTestId('guide-me-menu').getByTestId('guide-link').tap();
    await page.waitForURL((u) => u.pathname.startsWith('/admin/guide'), { timeout: 15_000 });
    // Sign out: one tap signs out
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await (await menu(page)).getByRole('button', { name: 'Sign out' }).tap();
    await page.waitForURL((u) => !u.pathname.startsWith('/admin'), { timeout: 15_000 });
    await page.goto('/admin');
    await page.waitForURL((u) => u.pathname.startsWith('/sign-in'), { timeout: 15_000 });
  } finally {
    await page.context().close();
    await sql`delete from field_jobs where assigned_to = ${admin.id}`.catch(() => undefined);
    await sql`delete from users where id = ${admin.id}`.catch(() => undefined);
    await sql`delete from local_auth.users where id = ${admin.id}`.catch(() => undefined);
    await sql.end().catch(() => undefined);
  }
});

test('staff on a phone: the account items are in one Menu', async ({ browser }) => {
  test.skip(!phone(), 'phone widths only');
  test.setTimeout(90_000);
  const sql = db();
  const cs = await mkUser(sql, 'cs');
  const page = await phonePage(browser);
  try {
    await signIn(page, cs.email, '/staff');
    await page.goto('/staff', { waitUntil: 'networkidle' });
    const tools = await menu(page);
    for (const t of ['va-profile-link', 'va-academy-link', 'guide-me-open', 'sound-toggle', 'bug-report-open']) await expect(tools.getByTestId(t), t).toBeVisible();
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/staff-375.png`, fullPage: false });
  } finally {
    await page.context().close();
    await sql`delete from users where id = ${cs.id}`.catch(() => undefined);
    await sql`delete from local_auth.users where id = ${cs.id}`.catch(() => undefined);
    await sql.end().catch(() => undefined);
  }
});
