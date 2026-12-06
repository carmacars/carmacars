import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';

// REQ-483 (5675, 5852): an Admin plans next week's field shifts on one screen and publishes the week. A shift made there is a draft
// (staff do not see it); Publish makes it live; the Admin call deck has the step "Plan next week's shifts".
type Sql = ReturnType<typeof db>;
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');

async function mkAdmin(sql: Sql) {
  const id = randomUUID(); const email = `req483.plan.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Pia Planner ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  return { id, email };
}
async function signIn(page: Page, email: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 60_000 });
}

test('plan next week: a draft shift is published from one screen and the call deck has the step', async ({ page }) => {
  test.setTimeout(150_000);
  const sql = db();
  const admin = await mkAdmin(sql);
  const [wk] = await sql<{ w: string }[]>`select app.shift_plan_week(now())::text as w`;
  const w = wk!.w;
  const start = new Date(`${w}T14:00:00Z`).toISOString();
  const end = new Date(`${w}T22:00:00Z`).toISOString();
  const [made] = await sql<{ r: { id: string } }[]>`select app.shift_plan_add(${admin.id}, ${sql.json({ starts_at: start, ends_at: end, capacity: 1, week_start: w })}) as r`;
  const slot = made!.r.id;
  try {
    await signIn(page, admin.email);
    await page.goto('/admin/field-jobs', { waitUntil: 'networkidle' });
    await page.getByTestId('plan-week-link').click();
    await page.waitForURL(/\/admin\/field-jobs\/plan/);
    await expect(page.getByRole('heading', { name: "Plan next week's shifts" })).toBeVisible();
    await expect(page.getByTestId(`plan-slot-${slot}`)).toHaveAttribute('data-published', 'no');
    await expect(page.getByTestId('plan-state')).toContainText('Staff see nothing until you publish');
    await noOverflow(page);

    await page.getByTestId('plan-publish-btn').click();
    await page.getByTestId('plan-publish-btn-form').getByRole('button', { name: 'Publish the week' }).click();
    await expect(page.getByTestId(`plan-slot-${slot}`)).toHaveAttribute('data-published', 'yes', { timeout: 30_000 });
    const [row] = await sql`select published_at from field_shift_slots where id = ${slot}`;
    expect(row!.published_at).not.toBeNull();

    // the Admin call deck has the step
    await page.goto('/admin/admin-call', { waitUntil: 'networkidle' });
    await page.getByTestId('ac-build').click();
    await expect(page.getByTestId('ac-slide-plan_week')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('ac-slide-plan_week')).toContainText("Plan next week's shifts");
  } finally {
    await sql`update field_shift_slots set cancelled_at = now(), cancelled_by = ${admin.id} where id = ${slot} and cancelled_at is null`;
    await sql.end();
  }
});
