import { expect, test } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, claimReady, completeAgreementDetails, db, giveLicence, noOverflow, strongSign, watch } from './helpers';

// REQ-671 (Dec 4): renters on iPhones could not finish signing. The name field saved only when it was left, and a finger
// on the signature box does not leave it, so Sign said "Finish the steps above: the code, the initials, the consents and
// your signature" with every step done. Now the name saves as it is typed, and the error names the first step missing.
// This test signs the way a phone does (the name field keeps the focus) and checks the error words. Fictional people only.
const PW = 'correct horse battery';
const STAFF = '00000000-0000-4000-8000-0000000000c5';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

test('a renter signs on a phone without leaving the name field, and a missing step is named', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watch(page);
  const sql = db();
  try {
    await sql`delete from app.rate_limit_hits`;
    await sql`insert into users (id, email, full_name) values (${STAFF}, 'e2e.staff@example.test', 'Casey Staff') on conflict do nothing`;
    await sql`insert into user_roles (user_id, role) values (${STAFF}, 'va') on conflict do nothing`;
    await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${STAFF}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'cs') on conflict do nothing`;
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1e4)}`;
    const email = `req671.${stamp}@example.test`;
    const user = randomUUID();
    await sql`insert into local_auth.users (id, email, password_hash) values (${user}, ${email}, ${hash(PW)})`;
    await sql`select public.register_account(${user}, ${email}, 'Pat Phone', null)`;
    const [car] = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
      where l.status = 'published' and app.vehicle_bookable(v.id) and exists (select 1 from public_vehicle_listings pv where pv.vehicle_id = v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable) and app.vehicle_on_policy(v.id)
      order by random() limit 1`;
    type Bk = { ok: boolean; booking_id: string; booking_number: string; message?: string };
    let bk = null as Bk | null;
    for (let i = 0; i < 12 && !bk?.ok; i++) {
      const from = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000); const to = new Date(from.getTime() + 3 * 86_400_000); // date-safe: a random far-off trip, only the gap between the two matters
      const ymd = (d: Date) => d.toISOString().slice(0, 10);
      const req = {
        request_key: randomUUID(), vehicle_id: car!.id, pickup_at: `${ymd(from)}T10:00:00-04:00`, return_at: `${ymd(to)}T10:00:00-04:00`, booking_type: 'standard',
        pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' }, coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
        renter: { email, full_name: 'Pat Phone', mobile: '+16475550171', date_of_birth: '1990-03-14', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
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
    await completeAgreementDetails(page);
    await page.getByTestId('consents-all').check();
    const flow = page.getByTestId('esign-flow');
    await expect(flow.getByTestId('esign-send').or(flow.getByTestId('esign-code-open'))).toBeVisible({ timeout: 20_000 });

    // Sign pressed too early: the error names the first missing step, never the old list of every step
    await page.getByTestId('rental-sign').click();
    const err = page.locator('#pt-sig-err');
    await expect(err).toHaveText(/send the code|I have read/);
    await expect(err).not.toHaveText(/the code, the initials, the consents and your signature/);

    // the phone way: the name typed, then straight to the signature box (the field is never left)
    await strongSign(page, page, 'sms', false, true);
    await expect(flow.getByTestId('esign-sig-saving')).toHaveCount(0);
    await noOverflow(page);
    // REQ-1287: days later, after a reload, the ticks, the name and the drawn signature are still there
    await sql`update esign_sessions set created_at = now() - interval '3 days' where booking_id = ${bk!.booking_id}`;
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('consents-all')).toBeChecked({ timeout: 20_000 });
    await expect(page.getByTestId('esign-full-name')).not.toHaveValue('');
    await expect(page.getByTestId('esign-kept-signature').locator('img')).toBeVisible();
    await expect(page.getByTestId('esign-flow')).toHaveAttribute('data-complete', 'true');
    await noOverflow(page);
    await page.getByTestId('rental-sign').click();
    await page.waitForURL(/\?signed=1/, { timeout: 30_000 });
    // the booking can hold earlier agreements voided when the details were saved: exactly one carries the renter's signature
    const [a] = await sql`select count(*)::int n from rental_agreements a join rental_agreement_signers g on g.agreement_id = a.id
      where a.booking_id = ${bk!.booking_id} and g.signer_role = 'renter' and g.signed_at is not null`;
    expect(a?.n).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await sql.end();
  }
});
