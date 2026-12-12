import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';

// REQ-586 (Finance > Invoices), REQ-587 (Finance > Record a payment) and REQ-654 (the deposit chip on the booking page):
//   1. An Admin opens Finance > Invoices: the booking, owner and insurer sections, New owner invoice, and a booking number opens its booking,
//      whose title shows the deposit chip.
//   2. Record a payment: cash on that booking with initials; the result names the booking.
//   3. A Finance VA sees the same tab with the lists and no New owner invoice button.
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');

async function signIn(page: Page, email: string, to: RegExp) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => to.test(u.pathname), { timeout: 60_000 });
}
async function mkUser(sql: Sql, role: 'admin' | 'va' | 'renter') {
  const id = randomUUID(), email = `finrec.${role}.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (role === 'renter') { await sql`select public.register_account(${id}, ${email}, 'Riley Renter', null)`; return { id, email }; }
  await sql`insert into users (id, email, full_name, phone) values (${id}, ${email}, ${role === 'admin' ? 'Ada Admin' : 'Fin Staff'}, '+14165550142')`;
  await sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
  if (role === 'va') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${id}, '1 Test Lane, Toronto, ON', 'M5V 1A1', 'va', 'finance')`;
  return { id, email };
}
// a confirmed booking far ahead, e-Transfer rental and a $500 cash deposit, nothing received yet
async function confirmedUnpaid(sql: Sql, renter: { id: string; email: string }) {
  const ahead = 200 + Math.floor(Math.random() * 300);
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const from = ymd(new Date(Date.now() + ahead * 86_400_000)); const to = ymd(new Date(Date.now() + (ahead + 3) * 86_400_000)); // date-safe: a booking made by the test must start in the future
  const [car] = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
    where l.status = 'published' and app.vehicle_bookable(v.id) and exists (select 1 from public_vehicle_listings pv where pv.vehicle_id = v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable)
      and app.vehicle_is_available(v.id, ${`${from}T10:00:00-04:00`}::timestamptz - interval '1 day', ${`${to}T10:00:00-04:00`}::timestamptz + interval '1 day', null)
    order by random() limit 1`;
  if (!car) throw new Error('no free car');
  const req = {
    request_key: randomUUID(), vehicle_id: car.id, pickup_at: `${from}T10:00:00-04:00`, return_at: `${to}T10:00:00-04:00`, booking_type: 'standard',
    pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' }, coverage_option: 2, extras: {},
    renter: { email: renter.email, full_name: 'Riley Renter', mobile: '+16475550123', date_of_birth: '1988-03-14', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
    consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } },
    details: { source: 'e2e' }
  };
  const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${renter.id}) v`;
  const v = r!.v as { ok: boolean; booking_id: string; booking_number: string; message?: string };
  expect(v.ok, v.message).toBe(true);
  await sql.begin(async (t) => {
    await t`set local session_replication_role = replica`;
    await t`update bookings set status = 'confirmed', rental_pay_method = 'e_transfer', deposit_pay_method = 'cash', deposit_cents = 50000, card_on_file_id = null where id = ${v.booking_id}`;
  });
  return { id: v.booking_id, number: v.booking_number };
}

test('Finance: Invoices tab, the deposit chip and Record a payment (Admin), then the Finance role', async ({ browser }) => {
  test.setTimeout(240_000);
  const sql = db();
  await sql`truncate app.rate_limit_hits`;
  const admin = await mkUser(sql, 'admin');
  const fin = await mkUser(sql, 'va');
  const renter = await mkUser(sql, 'renter');
  const b = await confirmedUnpaid(sql, renter);

  const base = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
  const ctx = await browser.newContext({ baseURL: base });
  const page = await ctx.newPage();
  await signIn(page, admin.email, /^\/(admin|account)/);

  // 1. the Invoices tab: three kinds, a way to make an owner invoice, a booking number opens its booking
  await page.goto('/admin/finance?tab=invoices', { waitUntil: 'networkidle' });
  await expect(page.getByRole('region', { name: 'Booking invoices' })).toBeVisible();
  await expect(page.getByTestId('invoices-owner')).toBeVisible();
  await expect(page.getByTestId('invoices-insurer')).toBeVisible();
  await expect(page.getByTestId('invoices-new-owner')).toHaveAttribute('href', '/admin/invoices/new');
  await noOverflow(page);
  await page.getByTestId('invoice-booking-number').fill(b.number);
  await page.getByTestId('invoice-booking-open').click();
  await page.waitForURL(new RegExp(`/admin/bookings/${b.number}`), { timeout: 30_000 });
  // REQ-654: the deposit chip sits in the booking title
  await expect(page.getByTestId('deposit-chip')).toBeVisible();
  await expect(page.getByTestId('deposit-chip')).not.toHaveText('');

  // 2. Record a payment: cash on that booking, who received it, the result names the booking
  await page.goto('/admin/finance?tab=record', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('quick-payment')).toBeVisible();
  await page.locator('#qp-b').fill(b.number);
  await page.getByTestId('qp-for').selectOption('deposit');
  await page.getByTestId('qp-method').selectOption('cash');
  await page.locator('#qp-a').fill('1000');
  // REQ-976: who received it defaults to the person signed in
  await expect(page.getByTestId('qp-received-by')).not.toHaveValue('');
  await page.getByTestId('qp-go').click();
  await expect(page.getByTestId('qp-result')).toContainText(b.number, { timeout: 30_000 });
  await ctx.close();

  // 3. the Finance role: the same tab, lists, no New owner invoice
  const ctx2 = await browser.newContext({ baseURL: base });
  const p2 = await ctx2.newPage();
  await signIn(p2, fin.email, /^\/staff/);
  await p2.goto('/staff/finance?tab=invoices', { waitUntil: 'networkidle' });
  await expect(p2.getByTestId('invoices-owner')).toBeVisible();
  await expect(p2.getByTestId('invoices-insurer')).toContainText('managed by an Admin');
  await expect(p2.getByTestId('invoices-new-owner')).toHaveCount(0);
  await noOverflow(p2);
  await ctx2.close();
  await sql.end();
});
