import { expect, test, type Browser, type Page } from '@playwright/test';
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
  test.setTimeout(360_000);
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

  // REQ-1528: after the return, the held deposit comes off an invoice. The draft tells nobody; its link asks only for the rest
  await sql.begin(async (t) => { await t`set local session_replication_role = replica`; await t`update bookings set status = 'returned', checked_in_at = now() where id = ${b.id}`; });
  const [{ held }] = (await sql`select app.deposit_held_cents(${b.id})::int held`) as unknown as [{ held: number }];
  expect(held).toBeGreaterThan(0);
  await page.goto(`/admin/finance?tab=invoices&new=1&booking=${b.number}`, { waitUntil: 'networkidle' });
  await page.getByTestId('gi-l0-desc').fill('Towing');
  await page.getByTestId('gi-l0-price').fill('3000');
  await page.getByTestId('gi-deposit-all').click();
  const left = `$${((339_000 - held) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2 })}`;
  await expect(page.getByTestId('gi-totals')).toContainText(`Left to pay ${left}`);
  await noOverflow(page);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/draft-${page.viewportSize()!.width}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save the draft' }).click();
  await expect(page.getByTestId('gi-draft-note')).toContainText('Nothing is sent yet', { timeout: 30_000 });
  const told = () => sql`select i.status, i.deposit_cents::int dep, d.applied_cents::int used, (select count(*)::int from notification_outbox o where o.entity_id = i.id) mails
    from partner_invoices i join deposits d on d.booking_id = i.booking_id where i.booking_id = ${b.id}`;
  expect((await told())[0]).toMatchObject({ status: 'draft', dep: held, used: 0, mails: 0 });
  // 7980: the Money tab says so, and that part is not "over, to return"
  const tab = await ctx.newPage();
  await tab.goto(`/admin/bookings/${b.number}?tab=money`, { waitUntil: 'networkidle' });
  await expect(tab.getByTestId('bm-deposit-invoice')).toContainText('Do not give it back', { timeout: 30_000 });
  await expect(tab.getByTestId('bm-deposit-over')).toHaveCount(0);
  await noOverflow(tab);
  if (process.env.E2E_SHOTS) await tab.getByTestId('bm-deposit-panel').screenshot({ path: `${process.env.E2E_SHOTS}/money-${tab.viewportSize()!.width}.png` });
  await tab.close();
  await page.getByTestId('gi-link').click();
  const pay = page.getByTestId('gi-pay-url').getByRole('link');
  await expect(pay).toBeVisible({ timeout: 30_000 });
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/sent-${page.viewportSize()!.width}.png`, fullPage: true });
  expect((await told())[0]).toMatchObject({ status: 'sent', used: held, mails: 0 });
  await page.goto(new URL((await pay.getAttribute('href'))!).pathname, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('invoice-pay')).toContainText(`${left} due`);
  await expect(page.getByTestId('invoice-pay')).toContainText('your deposit -');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/pay-${page.viewportSize()!.width}.png`, fullPage: true });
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
  await chauffeurPaysInvoiceByCard(browser);
});

// REQ-1309 (the owner Dec 24): a chauffeur client pays the invoice link by card: a declined card says so and can be tried again, the
// payment is recorded, the booking is confirmed, and opening the link again shows it paid. Part of the Finance invoices test
// above (the browser suite has a fixed budget of tests).
async function chauffeurPaysInvoiceByCard(browser: Browser) {
  const sql = db();
  await sql`truncate app.rate_limit_hits`;
  const admin = await mkUser(sql, 'admin');
  const slug = `e2e-chauffeur-${tag()}`;
  await sql`insert into chauffeur_vehicles (name, slug, kind, passengers, sheet_2h_cents, sheet_3plus_cents) values (${slug}, ${slug}, 'chauffeur_only', 4, 60000, 50000)`;
  const p = { vehicle: slug, name: 'Wedding Client', email: `${slug}@example.test`, date: '2027-06-12', start_time: '12:00', pickup_address: '1 Test Road, Vaughan', amount_cents: 100000, due_on: '2027-06-10' };
  const [billed] = await sql`select app.chauffeur_bill(${admin.id}, ${sql.json(p)}) v`;
  const v = billed!.v as { reference: string; pay_url: string };
  const path = new URL(v.pay_url).pathname;
  const ctx = await browser.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', viewport: { width: 375, height: 740 } });
  const page = await ctx.newPage();
  // card-off.spec.ts pauses card payments for some seconds in the other worker: the card form shows only while they are on
  await expect.poll(async () => (await sql`select app.card_payments_on() v`)[0]!.v, { timeout: 180_000, message: 'card payments are on' }).toBe(true);
  await page.goto(path, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('$1,130.00 due');
  await noOverflow(page);
  const pay = async (card: string) => {
    await page.locator('#ow-cname').fill('Wedding Client');
    await page.locator('#ow-cnumber').fill(card);
    await page.locator('#ow-cexp').fill('12 / 30');
    await page.locator('#ow-ccvc').fill('123');
    await page.getByRole('button', { name: 'Pay $1,130.00' }).click();
  };
  await pay('4000 0000 0000 0002');
  await expect(page.getByRole('alert').filter({ hasText: /declined/i })).toBeVisible();
  await pay('4242 4242 4242 4242');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paid, thank you', { timeout: 30_000 });
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paid, thank you');
  await expect(page.locator('form.pt-pay')).toHaveCount(0);
  const [row] = await sql`select c.status, i.paid_cents::int paid, (select count(*)::int from partner_invoice_payments x where x.invoice_id = i.id) n
    from chauffeur_requests c join partner_invoices i on i.id = c.invoice_id where c.reference = ${v.reference}`;
  expect(row).toMatchObject({ status: 'confirmed', paid: 113000, n: 1 });
  await ctx.close();
  await sql.end();
}
