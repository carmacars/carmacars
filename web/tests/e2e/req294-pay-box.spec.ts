import { expect, test } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, claimReady, completeAgreementDetails, db, giveLicence, strongSign, watch } from './helpers';

// REQ-294 (Nov 23): "A few renters are telling me that when they go to pay, that the payment information box is not showing
// up." The payment box shows on Sign and pay for every renter, whatever is still missing: missing details are a notice above
// it, never in its place. REQ-011: a car photo that fails to load shows the site's own sample photo, then the car outline.
// Fictional people only.
const PW = 'correct horse battery';
const STAFF = '00000000-0000-4000-8000-0000000000c5';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const BOX = '[data-testid="pay-box"], [data-testid="pay-card-off"], [data-testid="pay-offline"]';

test('the payment box shows on Sign and pay even when the renter has details missing', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watch(page);
  const sql = db();
  try {
    await sql`delete from app.rate_limit_hits`;
    await sql`insert into users (id, email, full_name) values (${STAFF}, 'e2e.staff@example.test', 'Casey Staff') on conflict do nothing`;
    await sql`insert into user_roles (user_id, role) values (${STAFF}, 'va') on conflict do nothing`;
    await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${STAFF}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'cs') on conflict do nothing`;
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1e4)}`;
    const email = `req294.${stamp}@example.test`;
    const user = randomUUID();
    await sql`insert into local_auth.users (id, email, password_hash) values (${user}, ${email}, ${hash(PW)})`;
    await sql`select public.register_account(${user}, ${email}, 'Pat Payer', null)`;
    const [car] = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
      where l.status = 'published' and app.vehicle_bookable(v.id) and exists (select 1 from public_vehicle_listings pv where pv.vehicle_id = v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable) and app.vehicle_bookable(v.id)
      order by random() limit 1`;
    type Bk = { ok: boolean; booking_id: string; booking_number: string; message?: string };
    let bk = null as Bk | null;
    for (let i = 0; i < 12 && !bk?.ok; i++) {
      const from = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000); const to = new Date(from.getTime() + 3 * 86_400_000);
      const ymd = (d: Date) => d.toISOString().slice(0, 10);
      const req = {
        request_key: randomUUID(), vehicle_id: car!.id, pickup_at: `${ymd(from)}T10:00:00-04:00`, return_at: `${ymd(to)}T10:00:00-04:00`, booking_type: 'standard',
        pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' }, coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
        renter: { email, full_name: 'Pat Payer', mobile: '+16475550172', date_of_birth: '1990-03-14', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
        consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } }, details: { source: 'e2e' }
      };
      const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${user}) v`;
      bk = r!.v as Bk;
    }
    expect(bk?.ok, bk?.message).toBe(true);
    await sql`update bookings set request_details = request_details || '{"source":"e2e"}' where id = ${bk!.booking_id}`;
    await sql`select app.send_offer(${bk!.booking_id}, ${STAFF}, null, null)`;
    await giveLicence(sql, bk!.booking_id);
    await claimReady(sql, bk!.booking_id);

    await page.goto(`/sign-in?next=${encodeURIComponent(`/account/bookings/${bk!.booking_number}/offer`)}`, { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/offer$/, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Approve and continue' }).click();
    await page.waitForURL(/\/checkout$/, { timeout: 30_000 });
    // REQ-360: the details form stands in the place of the signature until it is filled
    await expect(page.getByTestId('complete-details')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('rental-sign')).toHaveCount(0);
    await completeAgreementDetails(page);
    await page.getByTestId('consents-all').check();
    await strongSign(page, page, 'sms', false, true);
    await page.getByTestId('rental-sign').click();
    await page.waitForURL(/\?signed=1/, { timeout: 30_000 });

    // signed: the payment box is there
    await page.goto(`/account/bookings/${bk!.booking_number}/checkout`, { waitUntil: 'networkidle' });
    await expect(page.locator(BOX).first()).toBeVisible({ timeout: 30_000 });

    // now a detail goes missing again (the home address): the box stays, the details form is a notice above it
    await sql`update renters set address_line1 = null where user_id = ${user}`;
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(BOX).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('complete-details')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await sql.end();
  }
});

test('a car photo that fails to load shows the sample photo, then the car outline', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  // a photo box whose file is not there
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.className = 'pu-photo'; d.id = 'fx-photo'; d.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px;z-index:9999';
    const i = document.createElement('img'); i.src = '/photos-missing/nope.jpg'; i.alt = 'a car';
    d.appendChild(i); document.body.appendChild(d);
  });
  const img = page.locator('#fx-photo img');
  await expect(img).toHaveAttribute('src', /\/sample-photos\/sedan\.jpg$/, { timeout: 15_000 });
  await expect(page.locator('#fx-photo .pu-photo__sample')).toHaveText('Sample photo');
  await expect(page.locator('#fx-photo [data-car-placeholder]')).toHaveCount(0);
  // the sample photo fails too: the outline
  await page.route('**/sample-photos/**', (r) => r.abort());
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.className = 'pu-photo'; d.id = 'fx-photo2'; d.style.cssText = 'position:fixed;left:340px;top:0;width:320px;height:200px;z-index:9999';
    const i = document.createElement('img'); i.src = '/photos-missing/nope2.jpg'; i.alt = 'a car';
    d.appendChild(i); document.body.appendChild(d);
  });
  await expect(page.locator('#fx-photo2 [data-car-placeholder]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#fx-photo2 .pu-photo__sample')).toHaveCount(0);
  await expect(page.locator('#fx-photo2')).toHaveClass(/pu-photo--empty/);
});
