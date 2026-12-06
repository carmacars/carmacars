import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, giveLicence, storeFixturePdf, FIXTURE_JPEG } from './helpers';

// REQ-804 (migration 6090): a Fleet VA checks a car out (return) for a field person from the photos they sent: the picker
// "Entering this for a field person", the selfie sent (any photo), the credit to the field person, the audit naming both,
// and a Fleet VA without the picker choice keeps the credit. Both widths.
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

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
async function seedRequest(sql: Sql, renter: { id: string; email: string }, vehicle: string, from: string, to: string) {
  // today's 10:00 once it is less than the two-hour notice away: the next half hour that is (any time of day)
  let pickup = `${from}T10:00:00-04:00`;
  if (new Date(pickup).getTime() < Date.now() + 130 * 60_000) pickup = new Date(Math.ceil((Date.now() + 150 * 60_000) / 1_800_000) * 1_800_000).toISOString();
  const req = {
    request_key: randomUUID(), vehicle_id: vehicle, pickup_at: pickup, return_at: `${to}T10:00:00-04:00`, booking_type: 'standard',
    pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' },
    coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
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

test('Fleet checks a car out for a field person from the photos they sent', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'ob', 'admin');
  const fleet = await mkUser(sql, 'ob', 'va', 'fleet');
  const field = await mkUser(sql, 'ob', 'field');
  const renter = await mkUser(sql, 'rob', 'renter');
  const car = await freeCar(sql, 1, 2, 4);
  const req = await seedRequest(sql, renter, car.id, car.from, car.to);
  await confirmBooking(sql, req.booking_id, admin.id);
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update bookings set status = 'on_rent', pickup_at = now() - interval '2 days', handed_over_at = now() - interval '2 days', return_at = now() + interval '1 hour', billable_days = calc_billable_days(now() - interval '2 days', now() + interval '1 hour'), km_allowance_total = km_allowance_per_day * calc_billable_days(now() - interval '2 days', now() + interval '1 hour'), odometer_out_km = 1000, fuel_out_pct = 100 where id = ${req.booking_id}`;
  });
  const page = await ctx(browser, phone);
  await signIn(page, fleet.email, '/staff');
  await page.goto(`/staff/bookings/${req.booking_number}`, { waitUntil: 'networkidle' });
  await page.getByTestId('one-screen').locator('summary').first().click();
  const behalf = page.getByTestId('os-return-behalf');
  await expect(behalf).toBeVisible({ timeout: 15_000 });
  await behalf.selectOption(field.id);
  const jpg = (n: string) => ({ name: n, mimeType: 'image/jpeg', buffer: FIXTURE_JPEG });
  await page.getByTestId('os-return-photos-input').setInputFiles([jpg('a.jpg'), jpg('b.jpg')]);
  await expect(page.getByTestId('os-return-photos-list').locator('li')).toHaveCount(2, { timeout: 60_000 });
  await page.getByTestId('os-return-reading-dash').setInputFiles(jpg('dash.jpg'));
  // the local stack's reader answers "Odometer 45,210 km, fuel 3/4": confirm it
  await page.getByTestId('os-return-reading-yes').click({ timeout: 60_000 });
  // the selfie picker takes any photo here (no camera-only attribute)
  const selfie = page.getByTestId('os-return-reading-selfie');
  await expect(selfie).not.toHaveAttribute('capture', /.*/);
  await selfie.setInputFiles(jpg('selfie.jpg'));
  await expect(page.getByText('Selfie added.')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('os-return-go').click();
  // show the database's refusal in the failure when there is one, instead of a bare timeout (CI run 47624168215 failed once with no message)
  const done = page.getByText(/Entered for Finn Field, who gets the credit/).or(page.locator('form[data-testid="one-screen-return"] .alert--error'));
  await expect(done.first()).toBeVisible({ timeout: 60_000 });
  expect(await page.locator('form[data-testid="one-screen-return"] .alert--error').allInnerTexts(), 'the check-out was refused').toEqual([]);
  const [r] = await sql`select c.performed_by::text pb, c.entered_by::text eb, b.status::text st,
      (select on_behalf_of::text from handover_readings h where h.booking_id = b.id and h.kind = 'return') ob,
      (select selfie_live from handover_readings h where h.booking_id = b.id and h.kind = 'return') live,
      (select count(*)::int from booking_events e where e.booking_id = b.id and e.kind = 'handover_taken' and e.note like '%Finn Field%') ev
    from bookings b join condition_reports c on c.booking_id = b.id and c.kind = 'return' where b.id = ${req.booking_id}`;
  expect(r).toMatchObject({ pb: field.id, eb: fleet.id, st: 'returned', ob: field.id, live: false, ev: 1 });
  expect((await page.locator('body').innerText()).match(/[\u2014\u2013]/)?.[0]).toBeUndefined();
  await page.screenshot({ path: `/tmp/on-behalf-${info.project.name}.png`, fullPage: true });
});
