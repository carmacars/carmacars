import { expect, test, type Page } from '@playwright/test';
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';

// REQ-686: the Billing schedule card has one Change button and one dialog. (helpers copied from book-now-connector.spec.ts)
// Migration 0810 end to end: Book it now from Claude's connector (an offer that is out is previewed, nothing changes, then
// confirmed with the same arguments and booked: waiting for payment), and the note on a request replaced by a newer one
// ("Replaced by" on the old booking, "Replaces" on the new one) on the Admin and the staff booking page.
const PW = 'correct horse battery';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const tag = () => randomBytes(3).toString('hex');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
type Sql = ReturnType<typeof db>;

async function mkUser(sql: Sql, kind: 'admin' | 'va', name: string) {
  const id = randomUUID(); const email = `${kind}.bn.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${name})`;
  await sql`insert into user_roles (user_id, role) values (${id}, ${kind})`;
  if (kind === 'va') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function, single_limit_cents) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'cs', 500000)`;
  return { id, email };
}
async function signIn(page: Page, email: string, expectPath: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(expectPath)}`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 20_000 });
}
async function mkCar(sql: Sql, adminId: string): Promise<string> {
  const vin = `5XYKF${randomBytes(6).toString('hex').toUpperCase().replace(/[IOQ]/g, 'A')}`.slice(0, 17).padEnd(17, '3').replace(/O/g, 'A');
  const [r] = await sql`select app.vehicle_add(${adminId}, ${sql.json({ supply_type: 'company', vin, plate: `BN${randomBytes(2).toString('hex').toUpperCase()}`, year: 2024, make: 'Kia', model: 'K5',
    rates: { daily: 10000, weekend: 10000, weekly: 70000, monthly: 300000, deposit: 30000 } })}) as v`;
  return (r!.v as { vehicle_id: string }).vehicle_id;
}
async function offer(sql: Sql, by: string, car: string, days: number) {
  const from = new Date(Date.now() + days * 86_400_000); from.setMinutes(0, 0, 0);
  const [r] = await sql`select app.door(${by}, 'aal2', 'ops_do', 'offer_create', ${sql.json({ vehicle_id: car, pickup_at: from.toISOString(), return_at: new Date(from.getTime() + 3 * 86_400_000).toISOString(),
    renter: { full_name: 'Bea Connector', email: `bea.${tag()}@example.test`, mobile: `289555${String(Date.now()).slice(-4)}`, date_of_birth: '1990-05-06' },
    coverage_option: 1, sales_choice: 'sourced', channels: { email: false, text: false }, notify: false })}) as v`;
  return r!.v as { booking_number: string; booking_id: string };
}


test('booking page: one Billing schedule card, one Change dialog that opens, previews and closes', async ({ page }, info) => {
  test.setTimeout(120_000);
  const sql = db();
  const admin = await mkUser(sql, 'admin', `Ada Billing ${tag()}`);
  try {
    const car = await mkCar(sql, admin.id);
    const [r] = await sql`insert into renters (legal_name, date_of_birth, mobile, email, identity_status) values ('Bea Billing', date '1990-05-05', '647-555-0188', ${`bc.${tag()}@example.test`}, 'verified') returning id`;
    const n = `BC-${tag().toUpperCase()}`;
    await sql`insert into bookings (booking_number, booking_type, status, vehicle_id, renter_id, booked_at, pickup_at, return_at, original_return_at, billable_days,
        daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, rental_charge_cents, km_allowance_per_day, km_allowance_total,
        overage_cents_per_km, deposit_cents, blocks_calendar, total_due_at_booking_cents, created_by)
      values (${n}, 'standard', 'confirmed', ${car}, ${r!.id}, now(), now() + interval '20 days', now() + interval '45 days', now() + interval '45 days',
        public.calc_billable_days(now() + interval '20 days', now() + interval '45 days'), 6900, 7900, 39000, 140000, 'daily', 172500, 200,
        200 * public.calc_billable_days(now() + interval '20 days', now() + interval '45 days'), 25, 0, true, 172500, ${admin.id})`;
    const o = { booking_number: n };
    await signIn(page, admin.email, '/admin');
    await page.goto(`/admin/bookings/${o.booking_number}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('sale-steps')).toHaveCount(1);
    const open = page.getByTestId('billing-change-open');
    await expect(open).toHaveCount(1);
    await open.scrollIntoViewIfNeeded();
    await open.click();
    const dlg = page.getByTestId('billing-change-dialog');
    await expect(dlg).toBeVisible();
    await expect(page.getByTestId('billing-apply')).toBeDisabled();
    await page.getByTestId('billing-plan').selectOption({ index: 1 });
    await expect(page.getByTestId('billing-preview')).not.toHaveText('');
    await expect(page.getByTestId('billing-apply')).toBeEnabled();
    await page.screenshot({ path: `/tmp/billing-dialog-${info.project.name}.png` });
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
  } finally {
    await sql.end();
  }
});
