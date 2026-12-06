import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';

// REQ-553: an Admin sees Approve for a ready staff member without scrolling, at 375 and 1440 px (the Settings > Staff page and the
// person's own row), and the hiring page's Onboarding card has one ordered checklist with the next action as one button (REQ-639).
// Fixtures are example.test.
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(next.split('?')[0]!), { timeout: 20_000 });
}

test('Approve shows in the first screen of Settings > Staff, with no scrolling', async ({ page }, info) => {
  test.setTimeout(120_000);
  const sql = db();
  const adminId = randomUUID(); const adminEmail = `admin.r553.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${adminId}, ${adminEmail}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${adminId}, ${adminEmail}, 'Ada Admin')`;
  await sql`insert into user_roles (user_id, role) values (${adminId}, 'admin')`;
  const id = randomUUID(); const email = `fleet.r553.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Rita Ready ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'va')`;
  await sql`insert into staff_profiles (user_id, staff_type, va_function, home_address, home_postal_code, onboarding_exempt, whatsapp_joined, whatsapp_joined_at, onboarding_asked_at, birthday_month, birthday_day)
    values (${id}, 'va', 'fleet', '1 Example Lane, Testville', 'X9X 9X9', false, '{team}', now(), now(), 1, 1)`;
  await signIn(page, adminEmail, '/admin/settings/staff');
  // the first-visit Admin guide banner is gone for an Admin who has seen it
  await page.getByRole('button', { name: 'Not now' }).click().catch(() => undefined);
  // the first Approve of the card (the seed may hold other people waiting): it is in the first screen
  const button = page.getByTestId('staff-top-approvals').getByRole('button', { name: /^Approve/ }).first();
  await expect(button).toBeVisible();
  await expect(page.getByTestId(`onboarding-approve-${id}`)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `reports/req553-${info.project.name}.png`, fullPage: false });
  const box = await button.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, 'the Approve button has a box').not.toBeNull();
  expect(box!.y + box!.height, `Approve ends inside the first screen (${vp.width}x${vp.height})`).toBeLessThanOrEqual(vp.height);
  // no sideways scroll at this width
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
