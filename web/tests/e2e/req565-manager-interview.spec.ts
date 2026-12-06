import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';

// REQ-565: a manager opens the interview call from their invite (/staff/interview/<id>), sees the name, the role and the time (no email
// or phone), and chooses to manage the person. Fixtures are example.test.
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

test('A manager opens the interview page from the invite and chooses to manage the person', async ({ page }, info) => {
  test.setTimeout(120_000);
  const sql = db();
  const id = randomUUID(); const email = `mgr.r565.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Max Manager ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'va')`;
  await sql`insert into staff_profiles (user_id, staff_type, va_function, home_address, home_postal_code, onboarding_exempt, whatsapp_joined, whatsapp_joined_at, onboarding_approved_at, birthday_month, birthday_day, is_manager)
    values (${id}, 'va', 'cs', '1 Example Lane, Testville', 'X9X 9X9', true, '{team}', now(), now(), 1, 1, true)`;
  const day = (await sql`insert into interview_days (day, start_time, end_time, mode, note) values (current_date + 1, '08:00', '20:00', 'video', ${'r565 ' + tag()}) returning id`)[0]!.id as string;
  const slot = (await sql`insert into interview_slots (day_id, starts_at, ends_at) values (${day}, now() + interval '30 hours', now() + interval '30 hours 15 minutes') returning id`)[0]!.id as string;
  const app = (await sql`insert into job_applications (role_id, status, full_name, email, phone, slot_id, meet_url)
    select r.id, 'booked', ${`Cora Candidate ${tag()}`}, ${`cand.${tag()}@r565.example.test`}, '+639170005599', ${slot}, 'https://carmacars.ca/call/i/example' from hiring_roles r where r.slug = 'va-fleet-operations' returning id`)[0]!.id as string;
  await signIn(page, email, `/staff/interview/${app}`);
  await page.getByRole('button', { name: 'Not now' }).click({ timeout: 3000 }).catch(() => undefined);
  const view = page.getByTestId('mgr-interview');
  await expect(view).toContainText('Interview call: Cora Candidate');
  await expect(view).not.toContainText('r565.example.test');
  await expect(view).not.toContainText('+639170005599');
  await expect(page.getByTestId('mgr-interview-join')).toBeVisible();
  await page.screenshot({ path: `reports/req565-${info.project.name}.png`, fullPage: true });
  await page.getByTestId('mgr-interview-pick-btn').click();
  await page.getByTestId('mgr-interview-pick-btn-submit').click({ timeout: 3000 }).catch(() => undefined);
  await expect.poll(async () => (await sql`select manager_pick from job_applications where id = ${app}`)[0]?.manager_pick, { timeout: 20_000 }).toBe(id);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
