import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { acceptCookies, db, giveLicence, noOverflow, storeFixturePdf, watch, strongSign } from './helpers';

// Migration 0130 end to end, at both widths: Sales checks a car out from the booking page with the field checklist, an
// Admin checks it in three hours late from Admin > Today's list, the photo report shows the times, Late by, kilometres,
// fuel, photos and the return charges written at check-in, a charge is waived with a reason, and the renter reads the
// report from Documents; customer service collects the renter's signature on their own device ("Sign now on this
// device"); the renter uploads the licence from the request before the offer can be accepted; field staff open a
// check-out from their job card in one tap; a profile address fills in from a suggestion.
const SHOTS = '/tmp/claude-0/-home-claude/cd546a4d-311f-50f2-8aac-0a6c92256d38/scratchpad/handover-shots';
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
mkdirSync(SHOTS, { recursive: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

async function check(page: Page, where: string) {
  await noOverflow(page);
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
  expect((await page.locator('body').innerText()).match(/[—–]/)?.[0], `${where}: long dash`).toBeUndefined();
}
async function mkUser(sql: Sql, tag: string, role: 'admin' | 'va' | 'field' | 'renter', va?: string) {
  const id = randomUUID(); const email = `${role}.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.test`;
  const name = { admin: 'Ada Admin', va: 'Val Assistant', field: 'Finn Field', renter: 'Riley Renter' }[role];
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (role === 'renter') { await sql`select public.register_account(${id}, ${email}, ${name}, null)`; return { id, email }; }
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${name})`;
  await sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
  if (role === 'va') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', ${va!})`;
  if (role === 'field') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, field_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'field', 'driver')`;
  return { id, email };
}
async function freeCar(sql: Sql, start: number, days: number, past = 0) {
  const from = new Date(Date.now() + start * 86_400_000); const to = new Date(from.getTime() + days * 86_400_000); // date-safe: a relative window checked against itself
  const since = past > 0 ? new Date(Math.min(from.getTime(), Date.now() - past * 86_400_000)) : from; // date-safe: a relative window checked against itself
  const rows = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
    where l.status = 'published' and app.vehicle_bookable(v.id) and exists (select 1 from public_vehicle_listings pv where pv.vehicle_id = v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable) and app.vehicle_on_policy(v.id)
      and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('requested','offered','pending_payment','confirmed','on_rent','returned','closed')
                        and tstzrange(b.pickup_at - interval '1 day', b.return_at + interval '1 day') && tstzrange(${since.toISOString()}::timestamptz, ${to.toISOString()}::timestamptz))
      and not exists (select 1 from vehicle_calendar_blocks k where k.vehicle_id = v.id and k.removed_at is null and k.starts_at < ${to.toISOString()}::timestamptz and (k.ends_at is null or k.ends_at > ${from.toISOString()}::timestamptz))
      and not exists (select 1 from field_jobs j where j.vehicle_id = v.id and j.status not in ('cancelled', 'done') and j.scheduled_at between ${from.toISOString()}::timestamptz - interval '3 days' and ${to.toISOString()}::timestamptz)
    order by random() limit 1`;
  if (!rows[0]) throw new Error('no free car');
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return { id: rows[0].id as string, from: ymd(from), to: ymd(to) };
}
async function seedRequest(sql: Sql, renter: { id: string; email: string }, vehicle: string, from: string, to: string, coverage = 2) {
  // today's 10:00 once it is less than the two-hour notice away: the next half hour that is (any time of day)
  let pickup = `${from}T10:00:00-04:00`;
  if (new Date(pickup).getTime() < Date.now() + 130 * 60_000) pickup = new Date(Math.ceil((Date.now() + 150 * 60_000) / 1_800_000) * 1_800_000).toISOString();
  const req = {
    request_key: randomUUID(), vehicle_id: vehicle, pickup_at: pickup, return_at: `${to}T10:00:00-04:00`, booking_type: 'standard',
    pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' },
    coverage_option: coverage, extras: { winter_tire: false, baby_seats: 0 },
    renter: { email: renter.email, full_name: 'Riley Renter', mobile: '+16475550123', date_of_birth: '1988-03-14', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
    consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } },
    details: { source: 'e2e' }
  };
  const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${renter.id}) v`;
  const v = r!.v as { ok: boolean; booking_id: string; booking_number: string; message?: string };
  expect(v.ok, v.message).toBe(true);
  return v;
}
async function confirmBooking(sql: Sql, booking: string, admin: string) {
  await sql`select app.send_offer(${booking}::uuid, ${admin}::uuid)`;
  await giveLicence(sql, booking);
  await sql`select app.approve_offer(b.id, b.current_offer_version, (select user_id from renters where id = b.renter_id)) from bookings b where b.id = ${booking}`;
  const doc = randomUUID(); const sig = randomUUID();
  await sql`insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (${doc}, 'rental_agreement', 'agreements', ${`bookings/${booking}/agreement.pdf`}, ${booking})`;
  storeFixturePdf('agreements', `bookings/${booking}/agreement.pdf`);
  await sql`insert into signature_requests (id, document_id, provider, provider_envelope, status, completed_at) values (${sig}, ${doc}, 'esign', ${`env-${booking}`}, 'completed', now())`;
  await sql`update bookings set signature_request_id = ${sig}, agreement_document_id = ${doc} where id = ${booking}`;
  await sql`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
            select id, renter_id, 'booking_total', 'charge', 'card', renter_due_at_booking_cents, 'succeeded', now() from bookings where id = ${booking}`;
  await sql`insert into payment_methods (renter_id, card_brand, card_last4, cardholder_name, exp_month, exp_year, is_credit)
            select renter_id, 'visa', '4242', 'Riley Renter', 12, 2031, true from bookings where id = ${booking}`;
  await sql`update bookings b set card_on_file_id = (select pm.id from payment_methods pm where pm.renter_id = b.renter_id order by pm.created_at desc limit 1) where b.id = ${booking}`;
  await sql`update bookings set status = 'confirmed' where id = ${booking}`;
  await sql`update booking_drivers set identity_method = 'staff_review', identity_verified_on = current_date, licence_number = coalesce(licence_number, 'L1234-56789-01234'), licence_expiry = coalesce(licence_expiry, date '2031-01-01'), licence_issuer = coalesce(licence_issuer, 'ON') where booking_id = ${booking}`;
  // what a claim needs on the agreement (0154: check-out stops without it): the renter's home address, the car's plate and VIN
  await sql`update renters r set address_line1 = coalesce(r.address_line1, '1 Test Street'), city = coalesce(r.city, 'Toronto'), province = coalesce(r.province, 'ON'),
            postal_code = coalesce(r.postal_code, 'M5H 2N2'), mobile = coalesce(r.mobile, '+16475550123') from bookings b where b.id = ${booking} and r.id = b.renter_id`;
  await sql`update vehicles v set plate = coalesce(nullif(v.plate, ''), 'E2E' || upper(substr(md5(v.id::text), 1, 4))),
            vin = coalesce(nullif(v.vin, ''), '1E2E' || translate(upper(substr(md5(v.id::text || 'vin'), 1, 13)), 'IOQ', '123')) from bookings b where b.id = ${booking} and v.id = b.vehicle_id`;
  await sql`insert into coverage_proofs (booking_id, coverage_option, status, card_issuer, card_last4, confirmed_at) values (${booking}, 2, 'confirmed', 'Bank', '4242', now())`;
  await sql`update bookings set coverage_option = 2, coverage_confirmed_at = now(), blocks_calendar = true where id = ${booking}`;
  const [pay] = await sql`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
    select id, renter_id, 'deposit', case when billable_days <= 7 then 'hold' else 'charge' end, 'card', deposit_cents, case when billable_days <= 7 then 'authorized' else 'succeeded' end, now() from bookings where id = ${booking} returning id`;
  await sql`select app.record_deposit_taken(${booking}::uuid, ${pay!.id}::uuid, ${admin}::uuid)`;
}
async function tracker(sql: Sql, car: string) {
  const trk = randomUUID();
  await sql`insert into tracker_devices (id, serial_number, vehicle_id, status, installed_at, tested_at) values (${trk}, ${`E2E-${trk.slice(0, 8)}`}, ${car}, 'installed', now(), now())`;
  await sql`insert into tracker_status (tracker_device_id, reported_at, speed_kmh, ignition_on) values (${trk}, now() + interval '30 minutes', 0, false)`;
}
async function signIn(page: Page, email: string, expectPath: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 20_000 });
}
async function ctx(browser: Browser, phone: boolean) {
  const c = await browser.newContext({ viewport: phone ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: phone, baseURL: test.info().project.use.baseURL });
  return c.newPage();
}
async function draw(page: Page, testId: string) {
  const canvas = page.getByTestId(testId).locator('canvas');
  await canvas.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + b.height * 0.6); await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(b.x + 20 + i * ((b.width - 60) / 30), b.y + b.height * (0.6 + 0.25 * Math.sin(i / 2.5)), { steps: 2 });
  await page.mouse.up();
}
async function complete(page: Page, text: string) {
  await expect(page.getByTestId('upload-count')).toContainText('all uploaded', { timeout: 60_000 });
  await expect(page.getByTestId('complete')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('complete').click();
  await expect(page.getByTestId('field-done').or(page.locator('.fd-screen .alert--error'))).toBeVisible({ timeout: 30_000 });
  expect(await page.locator('.fd-screen .alert--error').innerText({ timeout: 500 }).catch(() => ''), 'the database refused the completion').toBe('');
  await expect(page.getByTestId('field-done')).toContainText(text);
}

test('check-out by Sales from the booking, a late check-in by an Admin from Today, the photo report, a waived charge, the renter\'s report', async ({ browser }, info) => {
  test.setTimeout(600_000);
  const phone = info.project.name.startsWith('phone');
  const w = info.project.name;
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'ho', 'admin');
  const sales = await mkUser(sql, 'ho', 'va', 'sales');
  const renter = await mkUser(sql, 'rho', 'renter');
  const car = await freeCar(sql, 1, 2, 4);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  await confirmBooking(sql, req.booking_id, admin.id);
  // pickup moves to just ahead of now (the request itself must be 2 hours out, so a fixed 10:00 failed after 8 a.m.)
  await sql`update bookings set pickup_at = now() + interval '10 minutes', return_at = now() + interval '2 days', billable_days = calc_billable_days(now() + interval '10 minutes', now() + interval '2 days') where id = ${req.booking_id}`;
  await tracker(sql, car.id);
  const [odo] = await sql`select coalesce(odometer_km, 0)::int o from vehicles where id = ${car.id}`;

  // Sales: the booking page has "Check in (pickup)"
  const page = await ctx(browser, phone);
  const errors = watch(page);
  await signIn(page, sales.email, '/staff');
  await page.goto(`/staff/bookings/${req.booking_number}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('handover-panel')).toBeVisible();
  await check(page, 'va booking with the check-out card');
  await page.getByTestId('checkout-start').click();
  await page.waitForURL(/\/handover\//, { timeout: 30_000 });
  await expect(page.getByTestId('checklist')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('part-ready')).toHaveAttribute('data-ok', 'yes');
  await check(page, 'staff ready check');
  // one screen (release 42): the renter, the licence and the card are one tap each
  for (const t of ['tick-renter', 'tick-licence', 'tick-card']) await page.getByTestId(t).click();
  await page.getByTestId('odometer').fill(String(odo!.o + 10));
  // the slider starts at 8/8 but unset: move it to set it (filling the same value fires no change)
  await page.getByTestId('fuel').fill('7');
  await page.getByTestId('fuel').fill('8');
  await page.getByTestId('keys-more').click();
  await page.getByTestId('add-photos').setInputFiles([1, 2, 3].map((i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer: PNG })));
  await expect(page.getByTestId('upload-count')).toContainText('3 photos added · all uploaded', { timeout: 60_000 });
  await page.screenshot({ path: `${SHOTS}/${w}-checkout-photos.png`, fullPage: true });
  await draw(page, 'sign-renter'); await page.getByTestId('use-renter').click(); await expect(page.getByTestId('signed-renter')).toBeVisible({ timeout: 15_000 });
  await draw(page, 'sign-staff'); await page.getByTestId('use-staff').click(); await expect(page.getByTestId('signed-staff')).toBeVisible({ timeout: 15_000 });
  await complete(page, 'Checked in');
  const [out] = await sql`select status::text s, odometer_out_km::int km, fuel_out_pct::int f, (select assigned_to from field_jobs j where j.booking_id = b.id and j.kind = 'handover') who from bookings b where b.id = ${req.booking_id}`;
  expect(out).toMatchObject({ s: 'on_rent', km: odo!.o + 10, f: 100, who: sales.id });

  // three hours late, 100 km included: the Admin checks it in from Today with 450 km driven and a quarter tank less
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update bookings set pickup_at = now() - interval '2 days 3 hours', handed_over_at = now() - interval '2 days 3 hours', return_at = now() - interval '3 hours', km_allowance_per_day = 50, km_allowance_total = 100 where id = ${req.booking_id}`;
  });
  const ap = await ctx(browser, phone);
  await signIn(ap, admin.email, '/admin');
  await ap.goto('/admin', { waitUntil: 'networkidle' });
  await expect(ap.getByTestId('handovers-today')).toContainText(req.booking_number);
  await ap.goto('/admin/bookings?status=on_rent', { waitUntil: 'networkidle' });
  await expect(ap.getByTestId('bookings').getByText(/Overdue by 3 h/).first()).toBeVisible();
  await ap.goto('/admin', { waitUntil: 'networkidle' });
  await ap.getByTestId(`today-return-${req.booking_number}`).click();
  await ap.waitForURL(/\/handover\//, { timeout: 30_000 });
  await expect(ap.getByTestId('checklist')).toBeVisible({ timeout: 15_000 });
  // late: the screen offers the choice; the Admin leaves it for the booking (Decide later)
  await expect(ap.getByTestId('late-later')).toBeChecked();
  await ap.getByTestId('odometer').fill(String(odo!.o + 460));
  await ap.getByTestId('fuel').fill('6');
  await ap.getByTestId('keys-more').click();
  await ap.getByLabel('Standard').check();
  await ap.getByTestId('add-photos').setInputFiles([1, 2, 3].map((i) => ({ name: `r${i}.png`, mimeType: 'image/png', buffer: PNG })));
  await expect(ap.getByTestId('upload-count')).toContainText('3 photos added · all uploaded', { timeout: 60_000 });
  await draw(ap, 'sign-renter'); await ap.getByTestId('use-renter').click(); await expect(ap.getByTestId('signed-renter')).toBeVisible({ timeout: 15_000 });
  await draw(ap, 'sign-staff'); await ap.getByTestId('use-staff').click(); await expect(ap.getByTestId('signed-staff')).toBeVisible({ timeout: 15_000 });
  await complete(ap, 'Checked out');
  // nothing is charged for the late return by itself (2710): it waits as a choice, with a To do
  const [lr0] = await sql`select d.status, (select count(*)::int from booking_line_items li where li.booking_id = d.booking_id and li.assessment_key like 'late_return%' and li.voided_at is null) lines,
      (select count(*)::int from tasks t where t.booking_id = d.booking_id and t.task_type = 'late_return_decision' and t.status = 'open') todo from late_return_decisions d where d.booking_id = ${req.booking_id}`;
  expect(lr0).toMatchObject({ status: 'pending', lines: 0, todo: 1 });
  // on the booking: the Admin charges the late return fee of the rental terms
  await ap.goto(`/admin/bookings/${req.booking_number}`, { waitUntil: 'networkidle' });
  await expect(ap.getByTestId('late-return-facts')).toContainText('Late by 3 h');
  await check(ap, 'admin late return choice');
  await ap.getByTestId('late-late_fee').check();
  await ap.getByTestId('late-save').click();
  await expect(ap.getByTestId('late-return-facts')).toContainText('charged the late return fee', { timeout: 15_000 });
  await ap.goto(`/admin/bookings/${req.booking_number}/report`, { waitUntil: 'networkidle' });
  await expect(ap.getByTestId('report-facts')).toContainText('Late by 3 h');
  await expect(ap.getByTestId('report-facts')).toContainText('350 km over');
  await expect(ap.getByTestId('report-facts')).toContainText('25% lower');
  await expect(ap.getByTestId('report-charges')).toContainText('Mileage overage');
  await expect(ap.getByTestId('report-pickup').locator('.hr-photos li')).toHaveCount(3);
  await check(ap, 'admin photo report');
  await ap.screenshot({ path: `${SHOTS}/${w}-admin-report.png`, fullPage: true });
  await ap.getByTestId('waive-late_return_fee').click();
  await ap.locator('dialog[open]').getByLabel('Why it is waived').fill('Traffic on the 401, called ahead');
  await ap.getByTestId('waive-late_return_fee-submit').click();
  await expect(ap.getByTestId('waived-late_return_fee')).toContainText('Traffic on the 401', { timeout: 15_000 });
  const [lines] = await sql`select count(*) filter (where assessment_key = 'mileage_overage' and voided_at is null and amount_cents = 350 * overage_cents_per_km)::int km,
      count(*) filter (where assessment_key = 'late_return_fee' and voided_at is not null and void_reason like 'waived:%')::int waived
    from booking_line_items li join bookings b on b.id = li.booking_id where li.booking_id = ${req.booking_id}`;
  expect(lines).toMatchObject({ km: 1, waived: 1 });

  // the renter: the report from Documents (the "Returned" email links to the same page)
  const rp = await ctx(browser, phone);
  await signIn(rp, renter.email, '/account');
  await rp.goto('/account/documents', { waitUntil: 'networkidle' });
  await rp.getByTestId('photo-reports').getByRole('link', { name: 'View' }).first().click();
  await rp.waitForURL(/\/condition-report$/);
  await expect(rp.getByTestId('report-facts')).toContainText('Late by 3 h');
  await expect(rp.getByTestId('report-return').locator('.hr-photos li')).toHaveCount(3);
  await expect(rp.getByTestId('waive-mileage_overage')).toHaveCount(0);
  await check(rp, 'renter photo report');
  await rp.screenshot({ path: `${SHOTS}/${w}-renter-report.png`, fullPage: true });
  expect(errors.filter((e) => !/favicon|Failed to load resource.*(404|401)/.test(e))).toEqual([]);
  await sql.end();
});

test('customer service collects the renter\'s signature on their own device, and sends the link', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'sn', 'admin');
  const cs = await mkUser(sql, 'sn', 'va', 'cs');
  const renter = await mkUser(sql, 'rsn', 'renter');
  const car = await freeCar(sql, 20, 3);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  await sql`select app.send_offer(${req.booking_id}::uuid, ${admin.id}::uuid)`;
  await giveLicence(sql, req.booking_id);
  await sql`select app.approve_offer(b.id, b.current_offer_version, ${renter.id}::uuid) from bookings b where b.id = ${req.booking_id}`;
  storeFixturePdf('agreements', `bookings/${req.booking_id}/agreement.pdf`);
  await sql`select app.open_rental_agreement(${req.booking_id}::uuid, ${renter.id}::uuid, 'rental-e2e', encode(sha256(${req.booking_number}::bytea), 'hex'), ${`bookings/${req.booking_id}/agreement.pdf`})`;

  const page = await ctx(browser, phone);
  await signIn(page, cs.email, '/staff');
  await page.goto(`/staff/bookings/${req.booking_number}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('sign-waiting')).toContainText('Riley Renter');
  await page.getByTestId('sign-link-email').click();
  await expect(page.getByTestId('sign-link-result')).toContainText('Emailed to');
  await page.getByTestId('sign-now-link').click();
  await page.waitForURL(/\/sign-now$/);
  await expect(page.getByTestId('sign-now-signer-renter')).toContainText('Licence on file');
  await check(page, 'sign now, staff view');
  await expect(page.getByTestId('sn-hand-renter')).toBeDisabled();
  await page.getByTestId('sn-name').check();
  await page.getByTestId('sn-licence').check();
  await page.getByTestId('sn-hand-renter').click();
  await expect(page.getByTestId('sign-now-signer')).toBeVisible();
  await page.getByTestId('sn-consents-all').check();
  // 0154: in person too, the code to the renter's phone, the initials, the consents and the drawn signature
  await strongSign(page);
  await check(page, 'sign now, signer view');
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-sign-now.png`, fullPage: true });
  await page.getByTestId('sn-sign').click();
  await expect(page.getByTestId('sign-now-done')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sign-now-back').click();
  await expect(page.getByTestId('sign-now-all-signed')).toBeVisible({ timeout: 15_000 });
  const [rec] = await sql`select s.method, s.collected_in_person_by = ${cs.id}::uuid by_cs, (s.identity_check ->> 'licence_seen') seen, a.status
    from rental_agreements a join signature_records s on s.signature_request_id = a.signature_request_id and s.signer_role = 'renter' where a.booking_id = ${req.booking_id}`;
  expect(rec).toMatchObject({ method: 'drawn', by_cs: true, seen: 'true', status: 'signed' });
  await sql.end();
});

// 0185: the renter accepted online and left the pay page without signing or paying; at the office the Admin sees
// "Sign now on this device" on the booking (the card was empty), records the rental and fees in cash at once (both parts,
// one step) and the booking is confirmed, waiting for the renter's signature; the car is not released until they sign.
test('waiting for payment and not signed: sign now on this device; the rental and fees in cash at once confirm it', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'pb', 'admin');
  const renter = await mkUser(sql, 'rpb', 'renter');
  const car = await freeCar(sql, 30, 3);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to, 3); // the Protection Plan: card coverage takes no cash (REQ-1424)
  await sql`select app.send_offer(${req.booking_id}::uuid, ${admin.id}::uuid)`;
  await giveLicence(sql, req.booking_id);
  await sql`select app.approve_offer(b.id, b.current_offer_version, ${renter.id}::uuid) from bookings b where b.id = ${req.booking_id}`;
  const [b0] = await sql`select status from bookings where id = ${req.booking_id}`;
  expect(b0!.status).toBe('pending_payment');

  const page = await ctx(browser, phone);
  await signIn(page, admin.email, '/admin');
  const base = `/admin/bookings/${req.booking_number}`;
  await page.goto(base, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('handover-panel')).toBeVisible();
  await expect(page.getByTestId('sign-now-link')).toBeVisible();
  await expect(page.getByTestId('sign-state')).toContainText('Sign now on this device prepares it');
  await check(page, 'waiting for payment, sign now');

  await page.goto(`${base}?tab=money`, { waitUntil: 'networkidle' });
  await page.getByTestId('bm-rental-collect').click();
  await page.getByTestId('bm-rhow-record').check();
  await expect(page.getByTestId('bm-rcovers')).toHaveValue('balance');
  await page.getByTestId('bm-rmethod').selectOption('cash');
  await page.getByTestId('bm-rcollect-go').click();
  await expect(page.getByTestId('bm-message-rental')).toContainText('CarmaCars countersigns the rental agreement when the renter signs', { timeout: 20_000 });
  const [b1] = await sql`select b.status, app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees') as open,
    (select count(*) from manual_payments m where m.booking_id = b.id and m.voided_at is null) as n, app.booking_awaiting_signature(b.id) as awaiting from bookings b where b.id = ${req.booking_id}`;
  expect(`${b1!.status}/${Number(b1!.open)}/${Number(b1!.n) >= 1}/${b1!.awaiting}`).toBe('confirmed/0/true/true');
  const refused = await sql`update bookings set status = 'on_rent' where id = ${req.booking_id}`.then(() => '', (e: Error) => e.message);
  expect(refused).toMatch(/has not signed/);

  await page.goto(base, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('sign-now-link')).toBeVisible();
  await page.getByTestId('sign-now-link').click();
  await page.waitForURL(/\/sign-now$/);
  // the agreement is made by now (a confirmed booking gets it by itself, 0132), or the page prepares it
  await expect(page.getByTestId('sign-now-signer-renter').or(page.getByTestId('sign-now-prepare'))).toBeVisible();
  await check(page, 'paid, sign now');
  await sql.end();
});

test('the licence is uploaded from the request before the offer can be accepted', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'lic', 'admin');
  const renter = await mkUser(sql, 'rlic', 'renter');
  const car = await freeCar(sql, 30, 3);
  await sql`update vehicles set is_sample = false where id = ${car.id}`; // an example car never books instantly; put back below
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  // every test renter has one name and birth date, and another one's claim sends the same person to our team: a birth date of their own
  await sql`update renters set date_of_birth = '1991-07-23' where user_id = ${renter.id}`;
  const page = await ctx(browser, phone);
  await signIn(page, renter.email, '/account');
  await page.goto(`/book/sent/${req.booking_number}`, { waitUntil: 'networkidle' });
  // REQ-1420: the final step after a request, and its pop-up over the open request: once, not on every page view
  await expect(page.getByTestId('sent-book-now')).toContainText('Book right away');
  await check(page, 'request sent, final step');
  // it opens once a day, and signing in lands on My trips, which may have opened it already
  await page.evaluate((k) => window.localStorage.removeItem(k), `cc-book-now.${req.booking_number}`);
  await page.goto(`/account/bookings/${req.booking_number}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('book-now-popup')).toBeVisible({ timeout: 10_000 });
  await check(page, 'book right away pop-up');
  await page.getByTestId('book-now-later').click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('book-now-popup')).toBeHidden();
  await sql`update vehicles set is_sample = true where id = ${car.id}`;
  await sql`select app.send_offer(${req.booking_id}::uuid, ${admin.id}::uuid)`;
  await page.goto(`/account/bookings/${req.booking_number}/offer`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('licence-needed')).toContainText('licence front');
  await expect(page.getByTestId('offer-licence-first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve and continue' })).toHaveCount(0);
  await check(page, 'offer, licence first');
  await page.getByTestId('offer-licence-first').click();
  await page.waitForURL(/\/verify$/);
  await expect(page.getByTestId('licence-details')).toBeVisible();
  await page.getByTestId('lf-number').fill('A1234-12345-12345');
  await page.getByTestId('lf-expiry').fill('2031-06-30');
  await page.getByTestId('lf-save').click();
  await expect(page.getByTestId('licence-details')).toHaveCount(0, { timeout: 15_000 });
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } });
  for (const kind of ['licence_front', 'licence_back', 'selfie']) {
    const card = page.locator(`[data-testid^="upload-${kind}-"]`).first();
    await card.getByTestId(kind === 'selfie' ? 'upload-camera-selfie' : `upload-pick-${kind}`).setInputFiles({ name: `${kind}.png`, mimeType: 'image/png', buffer: png });
    await expect(card.getByText('Received')).toBeVisible({ timeout: 15_000 });
  }
  await page.reload();
  await expect(page.getByTestId('verify-offer-ready')).toBeVisible(); // REQ-1420: the way on to the offer, on the same page
  await check(page, 'licence step');
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-licence.png`, fullPage: true });
  await page.goto(`/account/bookings/${req.booking_number}/offer`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('licence-needed')).toHaveCount(0);
  // REQ-1288: nobody read the expiry date and nobody approved the photos yet: the renter still accepts and goes on to pay
  await sql`update booking_drivers set licence_expiry = null where booking_id = ${req.booking_id}`;
  await sql`update drivers set licence_expiry = null where id in (select driver_id from booking_drivers where booking_id = ${req.booking_id})`;
  await page.reload();
  await page.getByRole('button', { name: 'Approve and continue' }).click();
  await page.waitForURL(/\/checkout$/, { timeout: 30_000 });
  await sql.end();
});

test('field staff open a check-out from their job card in one tap', async ({ browser }, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'the field portal is a phone app');
  test.setTimeout(120_000);
  const sql = db();
  const admin = await mkUser(sql, 'fc', 'admin');
  const field = await mkUser(sql, 'fc', 'field');
  const renter = await mkUser(sql, 'rfc', 'renter');
  const car = await freeCar(sql, 1, 2, 2);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  await confirmBooking(sql, req.booking_id, admin.id);
  // pickup moves to just ahead of now (the request itself must be 2 hours out, so a fixed 10:00 failed after 8 a.m.)
  // the job and the pickup a few minutes ahead, so both are today's even late in the evening (the field list is today's jobs)
  await sql`update bookings set pickup_at = now() + interval '3 minutes', return_at = now() + interval '2 days', billable_days = calc_billable_days(now() + interval '3 minutes', now() + interval '2 days') where id = ${req.booking_id}`;
  const [job] = await sql`select app.create_field_job('handover', ${car.id}::uuid, now() + interval '3 minutes', ${admin.id}::uuid, ${req.booking_id}::uuid, ${field.id}::uuid, '1 Front St W, Toronto') id`;
  const page = await ctx(browser, true);
  await signIn(page, field.email, '/staff/field');
  // the job is in an hour: on Tomorrow's list late in the evening
  const [when] = await sql`select (scheduled_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date today from field_jobs where id = ${job!.id}::uuid`;
  await page.goto(when!.today ? '/staff/field' : '/staff/field?day=tomorrow', { waitUntil: 'networkidle' });
  await check(page, 'field jobs with the check-out button');
  // this job's own card: the booking's automatic handover job (0151) may be on the same list, given to the least busy
  // field staff member, who can be this new one
  await page.getByTestId('job-card').filter({ has: page.locator(`a[href="/staff/field/jobs/${job!.id}"]`) }).getByTestId('field-checkout').click();
  await page.waitForURL(new RegExp(`/staff/field/jobs/${job!.id}`), { timeout: 30_000 });
  // r43 one screen: the ready check is on the page; its six lines fold into one line when everything is ready
  await expect(page.getByTestId('ready-open')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('ready-open').click();
  await expect(page.getByTestId('ready-check')).toBeVisible();
  // REQ-1503 (BR-510, BR-511): with something still to fix, the checklist was wider than the phone in the staff portal too.
  // Every part of the page stays inside the screen, and nothing inside it is cut off at the side.
  const fleet = await mkUser(sql, 'fcf', 'va', 'fleet');
  const office = await ctx(browser, true);
  await signIn(office, fleet.email, '/staff');
  for (const [p, path] of [[page, `/staff/field/jobs/${job!.id}`], [office, '']] as const) {
    let at: string = path;
    if (p === office) {
      await sql`update booking_drivers set identity_method = null, identity_verified_on = null where booking_id = ${req.booking_id}`;
      const [o] = await sql`select app.handover_open(${fleet.id}::uuid, ${req.booking_id}::uuid, 'pickup') id`;
      at = `/staff/bookings/${req.booking_number}/handover/${o!.id}`;
    }
    for (const width of [375, 390]) {
      await p.setViewportSize({ width, height: 812 });
      await p.goto(at, { waitUntil: 'networkidle' });
      await expect(p.getByTestId('checklist')).toBeVisible({ timeout: 20_000 });
      await p.evaluate(() => document.querySelectorAll('[data-testid="checklist"] details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      // what a real booking brings and the seeded one does not: a long choice list, a button that does not wrap, a long plate
      await p.evaluate(() => document.querySelectorAll('[data-testid="checklist"] section, [data-testid="checklist"] .fd-checks > li').forEach((s) => s.insertAdjacentHTML('beforeend',
        `<label class="field"><select class="select"><option>${'A very long choice '.repeat(6)}</option></select></label><button class="btn btn--sm" type="button">${'A button that does not wrap '.repeat(3)}</button><b>${'W'.repeat(60)}</b>`)));
      const wide = await p.getByTestId('checklist').evaluate((root) => [root, ...root.querySelectorAll('*')].filter((e) => !e.closest('.vh')
        && (e.getBoundingClientRect().right > window.innerWidth + 1 || e.getBoundingClientRect().left < -1)).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)} ${(e.textContent ?? '').slice(0, 50)}`));
      expect(wide, `${at} at ${width} px`).toEqual([]);
    }
  }
  await sql.end();
});

test('a profile address fills in from a suggestion', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const sql = db();
  const renter = await mkUser(sql, 'addr', 'renter');
  // the contact details form is for a renter on file (the record a first request makes)
  await sql`insert into renters (user_id, legal_name, email, mobile, date_of_birth) values (${renter.id}, 'Riley Renter', ${renter.email}, '+14165550142', '1990-05-05') on conflict (user_id) do nothing`;
  const page = await ctx(browser, info.project.name.startsWith('phone'));
  await signIn(page, renter.email, '/account');
  await page.goto('/account/profile', { waitUntil: 'networkidle' });
  await page.getByTestId('pt-p-lookup').fill('union station');
  await page.getByRole('option', { name: /Union Station/ }).click();
  await expect(page.locator('#pt-p-address_line1')).toHaveValue('65 Front Street West', { timeout: 10_000 });
  await expect(page.locator('#pt-p-city')).toHaveValue('Toronto');
  await expect(page.locator('#pt-p-province')).toHaveValue('ON');
  await expect(page.locator('#pt-p-postal_code')).toHaveValue('M5J 1E6');
  await check(page, 'profile address');
  await sql.end();
});

// REQ-628 (owner, Nov 12): "make some hot links from the top, from the list of stuff that has to be clicked". On a booking
// becoming a rental, the top list names each step still to do; each link jumps to its tab and section. At 375 and 1440.
test('the steps still to do are listed at the top and each link goes to its place', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'jl', 'admin');
  const renter = await mkUser(sql, 'rjl', 'renter');
  const car = await freeCar(sql, 30, 3);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  await sql`select app.send_offer(${req.booking_id}::uuid, ${admin.id}::uuid)`;
  await sql`select app.approve_offer(b.id, b.current_offer_version, ${renter.id}::uuid) from bookings b where b.id = ${req.booking_id}`;

  const page = await ctx(browser, phone);
  await signIn(page, admin.email, '/admin');
  const base = `/admin/bookings/${req.booking_number}`;
  await page.goto(base, { waitUntil: 'networkidle' });
  // REQ-685: one stepped tracker, From sale to pickup (sale-steps); each open step has a Go there link to its tab and section
  await expect(page.getByTestId('sale-steps')).toBeVisible();
  // the rental is not paid and not signed: those steps are open and link; each goes to its tab and section
  const targets: Array<[string, RegExp, string]> = [['paid', /tab=money/, 'bk-money'], ['agreement', /tab=documents/, 'bk-documents'], ['verified', /tab=documents/, 'bk-documents']];
  for (const [key, tab, anchor] of targets) {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByTestId('sale-steps-ms-all').click(); // REQ-1297: the card opens on the step to do now, the rest behind Show all
    const toggle = page.getByTestId(`sale-steps-ms-${key}-toggle`);
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click(); // the step to do now opens by itself
    const link = page.getByTestId(`sale-steps-ms-${key}-detail`).getByRole('link', { name: 'Go there' });
    await expect(link).toBeVisible();
    await link.click();
    await page.waitForURL(tab);
    await expect(page.locator(`#${anchor}`)).toBeVisible();
    expect(page.url()).toContain(`#${anchor}`);
    await expect(page.locator(`#${anchor}`)).toBeInViewport({ timeout: 10_000 });
  }
  await page.goto(base, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('sale-steps').locator('li[aria-current="step"]')).toHaveCount(1);
  await check(page, 'steps to do');
  await sql.end();
});

// REQ-574, REQ-1306: a staff member starts the customer tablet (their session leaves the device), a customer sends a request
// from it, nothing of the customer stays, no address reaches a staff page, and the request is on In person at once.
test('the customer tablet: no staff session on it, a request sent once, nothing left for the next customer, and on In person at once', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const cs = await mkUser(sql, 'tab', 'va', 'cs');
  const car = await freeCar(sql, 40, 3);
  const [l] = await sql`select slug from vehicle_listings where vehicle_id = ${car.id}`;
  const email = `tablet.${Date.now()}@example.test`;
  const page = await ctx(browser, phone);
  await signIn(page, cs.email, '/staff');
  await page.goto('/staff/in-person', { waitUntil: 'networkidle' });
  await check(page, 'In person');
  await page.getByTestId('open-customer-tablet').click();
  await page.getByTestId('kiosk-begin').click();
  await expect(page.getByTestId('kiosk-welcome')).toBeVisible({ timeout: 20_000 });
  await check(page, 'tablet, welcome');
  // the staff member's session is gone, and no address or link leads anywhere else
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('cc-local-session');
  for (const p of ['/staff', '/admin', '/account', '/cars']) { await page.goto(p); expect(new URL(page.url()).pathname, p).toBe('/kiosk'); }

  await page.getByTestId('kiosk-start').click();
  await page.locator(`a[href^="/cars/${l!.slug}"]`).first().evaluate((a) => (a as HTMLElement).click());
  await expect(page.getByTestId('kiosk-form')).toBeVisible();
  for (const d of [car.from, car.to]) {
    for (let i = 0; i < 4 && !(await page.locator(`[data-date="${d}"]`).count()); i++) await page.getByRole('button', { name: 'Next month' }).click();
    await page.locator(`[data-date="${d}"]`).click();
  }
  await page.getByRole('button', { name: 'Continue to driver details' }).click();
  await page.locator('#rq-first').fill('Shop'); await page.locator('#rq-last').fill('Customer');
  await page.locator('#rq-email').fill(email); await page.locator('#rq-phone').fill('647-555-0142');
  await page.locator('#rq-dobm').selectOption('4'); await page.locator('#rq-dobd').fill('9'); await page.locator('#rq-doby').fill('1990');
  await check(page, 'tablet, the form');
  await page.getByRole('button', { name: 'Continue to licence' }).click();
  await page.locator('label').filter({ hasText: /^Ontario G$/ }).click();
  // a car with insurance included has no coverage to choose
  const opcf = page.locator('label.option', { hasText: 'Option 1' });
  if (await opcf.count()) { await opcf.click(); await page.getByTestId('coverage-opcf-ack').check(); }
  await page.getByRole('button', { name: 'Continue to add-ons' }).click();
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.locator('input[name="agree"]').check();
  // three taps in one moment are one request
  await page.getByRole('button', { name: 'Send request' }).evaluate((b) => { for (let i = 0; i < 3; i++) (b as HTMLElement).click(); });
  await expect(page.getByTestId('kiosk-sent')).toBeVisible({ timeout: 30_000 });
  const sent = await sql`select b.booking_number, b.request_details -> 'kiosk' ->> 'by' as by, b.renter_id from bookings b join renters r on r.id = b.renter_id where r.email = ${email}`;
  expect(sent.map((x) => x.by)).toEqual([cs.id]);
  const left = async () => JSON.stringify([await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, document.cookie]), await page.content()]);
  await page.getByTestId('kiosk-done').click();
  await expect(page.getByTestId('kiosk-welcome')).toBeVisible();
  for (const x of [email, '555-0142', 'Shop']) expect(await left(), x).not.toContain(x);
  await page.getByTestId('kiosk-start').click();
  await page.goBack().catch(() => null);
  await expect(page.getByTestId('kiosk-cars')).toBeVisible();

  // on the staff member's own screen: the request, its next step, and no unfinished copy of it
  const desk = await ctx(browser, phone);
  await signIn(desk, cs.email, '/staff');
  await desk.goto('/staff/in-person', { waitUntil: 'networkidle' });
  await expect(desk.getByTestId('in-person-sent').locator('li', { hasText: String(sent[0]!.booking_number) }).getByRole('link')).toHaveText('Make the offer');
  expect((await sql`select count(*)::int n from form_drafts where data ->> 'email' = ${email} and submitted_at is null`)[0]!.n).toBe(0);
  // leaving takes a staff sign-in
  await page.goto('/kiosk', { waitUntil: 'networkidle' });
  await page.getByTestId('kiosk-again').or(page.getByTestId('kiosk-staff')).first().click();
  if (!/sign-in/.test(page.url())) await page.getByTestId('kiosk-staff').click();
  await page.waitForURL(/\/sign-in\?next=/);
  await page.locator('input[type="email"]').fill(cs.email); await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByTestId('kiosk-leave').click();
  await page.waitForURL((u) => u.pathname.startsWith('/staff'), { timeout: 20_000 });
  await sql.end();
});
