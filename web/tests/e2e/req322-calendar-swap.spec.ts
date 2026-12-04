import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';

// REQ-322 and REQ-293 (Nov 29). The owner: "Staff shifts and townhall and interviews and admin calls are still not on my
// calendar. Fix that" and "When swapping a car, u should be able to keep the same price or adjust the price."
//   1. An Admin's profile has "Add to my calendar": one press makes the private link and offers Google, Apple and Outlook;
//      the feed answers text/calendar with the Admin call and the townhall; a shift given to a field staff member sends that
//      person one invite (METHOD:REQUEST) by email.
//   2. Change the car on a confirmed booking: Keep the same price is the default and the preview says the total stays;
//      Adjust the price previews the new total; saved with Keep, the total is as booked and the audit log says keep.
type Sql = ReturnType<typeof db>;
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');

async function mkStaff(sql: Sql, role: 'admin' | 'field') {
  const id = randomUUID(); const email = `req322.${role}.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Cal ${role} ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
  if (role === 'field') await sql`insert into staff_profiles (user_id, staff_type, field_function) values (${id}, 'field', 'driver_detailer')`;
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

test('REQ-322: Add to my calendar on the Admin profile; the feed has the Admin call; a shift sends one invite', async ({ page }) => {
  test.setTimeout(150_000);
  const sql = db();
  const admin = await mkStaff(sql, 'admin');
  const field = await mkStaff(sql, 'field');
  await signIn(page, admin.email);
  await page.goto('/admin/settings/profile', { waitUntil: 'networkidle' });
  const card = page.getByTestId('shift-feed-all');
  await expect(card.getByRole('heading', { name: 'Add shifts, townhalls, interviews and Admin calls to my calendar' })).toBeVisible();
  await card.getByTestId('shift-feed-create-all').click();
  const input = card.getByTestId('shift-feed-url-all');
  await expect(input).toHaveValue(/\/api\/shift-feed\/[0-9a-f]{64}\.ics$/);
  await expect(card.getByTestId('shift-feed-google-all')).toBeVisible();
  await expect(card.getByTestId('shift-feed-google-all')).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal%3A%2F%2F/);
  await expect(card.getByTestId('shift-feed-apple-all')).toHaveAttribute('href', /^webcal:\/\/.+\/api\/shift-feed\/[0-9a-f]{64}\.ics$/);
  await expect(card.getByTestId('shift-feed-outlook-all')).toHaveAttribute('href', /^https:\/\/outlook\.live\.com\/calendar\/0\/addfromweb\?url=https?%3A%2F%2F/);
  await noOverflow(page);

  const r = await page.request.get(new URL(await input.inputValue()).pathname);
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toMatch(/^text\/calendar/);
  const body = await r.text();
  expect(body).toMatch(/UID:admin-call-\d{8}@carmacars\.ca/);
  expect(body).toMatch(/UID:townhall-\d{8}@carmacars\.ca/);

  // the emailed invite: a shift given to the field staff member (the templates are loaded, as after a deploy)
  const tpl = await sql`select code, template_html, template_text from notification_catalogue where code in ('staff_calendar_invite', 'staff_calendar_cancelled')`;
  await sql`update notification_catalogue set template_html = '<p>{{event_title}}</p>', template_text = '{{event_title}}'
            where code in ('staff_calendar_invite', 'staff_calendar_cancelled') and template_html like 'templates/%'`;
  const [slot] = await sql`insert into field_shift_slots (starts_at, ends_at, capacity, note) values (now() + interval '2 days', now() + interval '2 days 6 hours', 1, ${`req322 e2e ${tag()}`}) returning id, starts_at, ends_at`;
  const [plan] = await sql`insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at) values (${slot!.id}, ${field.id}, ${slot!.starts_at}, ${slot!.ends_at}) returning id`;
  const inv = await sql`select method, seq, app.calendar_invite_ics(id) as ics from calendar_invites where user_id = ${field.id} and uid = ${`shift-${plan!.id}@carmacars.ca`}`;
  expect(inv.length).toBe(1);
  expect(inv[0]!.method).toBe('REQUEST');
  expect(inv[0]!.ics).toContain('METHOD:REQUEST');
  expect(inv[0]!.ics).toContain(`mailto:${field.email}`);
  await sql`update field_shift_plans set cancelled_at = now(), cancelled_by = ${admin.id} where id = ${plan!.id}`;
  await sql`update field_shift_slots set cancelled_at = now(), cancelled_by = ${admin.id} where id = ${slot!.id}`;
  for (const t of tpl) await sql`update notification_catalogue set template_html = ${t.template_html}, template_text = ${t.template_text} where code = ${t.code}`;
  await sql.end();
});

test('REQ-293: change the car, Keep the same price by default, Adjust previews the new total', async ({ page }) => {
  test.setTimeout(180_000);
  const sql = db();
  const admin = await mkStaff(sql, 'admin');
  const t = tag();
  const car = async (i: number, daily: number) => (await sql`select (app.vehicle_add(${admin.id}, ${sql.json({ supply_type: 'company', vin: `3RX29${t}${i}`.padEnd(17, '0').slice(0, 17).toUpperCase(),
    plate: `S${t.slice(0, 5)}${i}`.toUpperCase(), year: 2024, make: 'Kia', model: 'Forte', rates: { daily, weekend: daily, weekly: daily * 7, monthly: daily * 30, deposit: 30000 } })}) ->> 'vehicle_id')::uuid as id`)[0]!.id as string;
  const car1 = await car(1, 10000); const car2 = await car(2, 6000);
  const [o] = await sql`select app.door(${admin.id}, 'aal2', 'ops_do', 'offer_create', ${sql.json({ vehicle_id: car1,
    pickup_at: new Date(Date.now() + 6 * 86_400_000).toISOString(), return_at: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    renter: { full_name: 'Sasha Swap', email: `sasha.${t}@example.test`, mobile: '(289) 555-0294', date_of_birth: '1990-04-05' },
    coverage_option: 3, sales_choice: 'sourced', channels: { email: false, text: false }, rental_pay_method: 'e_transfer', deposit_pay_method: 'cash' })}) as r`;
  const bookingId = (o!.r as { booking_id: string }).booking_id;
  // the renter approves (licence on file), then the booking is confirmed as Confirm offline does (99_req293 does the same)
  if (!/^[0-9a-f-]{36}$/.test(bookingId)) throw new Error('not a booking id');
  await sql.unsafe(`do $$
declare v_b uuid := '${bookingId}'; v_driver uuid; v_user uuid; k text;
begin
  select bd.driver_id into v_driver from booking_drivers bd where bd.booking_id = v_b and bd.role = 'renter';
  select r.user_id into v_user from renters r join bookings b on b.renter_id = r.id where b.id = v_b;
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    perform app.register_verification_upload(v_b, v_user, k, v_driver, 'renters/req293/' || k || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity');
  end loop;
  perform public.renter_save_details(v_user, jsonb_build_object('licence_number', 'N1234-12345-12345', 'licence_issuer', 'ON', 'licence_class', 'G',
    'licence_expiry', (now() + interval '3 years')::date), v_b);
  perform public.renter_approve_offer(v_b, 1, v_user);
end $$`);
  // the rental is paid by e-Transfer first (a booking is confirmed only when payment succeeds), as 99_req293 does
  const [bn] = await sql`select booking_number from bookings where id = ${bookingId}`;
  await sql`select app.door(${admin.id}, 'aal2', 'ops_do', 'record_booking_payment', ${sql.json({ booking: bn!.booking_number, covers: 'rental', method: 'e_transfer', reference: `SW-ET-${t}` })})`;
  await sql.unsafe(`do $$ begin
  perform set_config('app.confirm_offline', '${bookingId}', true);
  update bookings set status = 'confirmed' where id = '${bookingId}' and status <> 'confirmed';
end $$`);
  const [b0] = await sql`select booking_number, total_due_at_booking_cents::bigint as total, status from bookings where id = ${bookingId}`;
  expect(b0!.status).toBe('confirmed');

  await signIn(page, admin.email);
  await page.goto(`/admin/bookings/${b0!.booking_number}`, { waitUntil: 'networkidle' });
  // the action sits in the More actions menu (closed on a phone)
  if (!(await page.getByTestId('car-change').isVisible())) await page.getByTestId('more-actions-open').click();
  await page.getByTestId('car-change').click();
  const dlg = page.getByTestId('car-change-form');
  await expect(dlg).toBeVisible();
  await dlg.getByTestId('car-change-vehicle').selectOption(car2);
  await expect(dlg.getByTestId('car-change-keep')).toBeChecked();
  await expect(dlg.getByTestId('car-change-preview')).toContainText('Same price: the total stays');
  await dlg.getByTestId('car-change-adjust').check();
  await expect(dlg.getByTestId('car-change-preview')).toContainText('New total');
  await dlg.getByTestId('car-change-keep').check();
  await dlg.getByTestId('car-change-reason').fill('Car 1 needs a tire');
  await noOverflow(page);
  await dlg.getByTestId('car-change-save').click();
  await expect(page.getByTestId('car-change-done')).toContainText('same price');

  const [b1] = await sql`select vehicle_id, total_due_at_booking_cents::bigint as total from bookings where id = ${bookingId}`;
  expect(b1!.vehicle_id).toBe(car2);
  expect(String(b1!.total)).toBe(String(b0!.total));
  const [a] = await sql`select after ->> 'price' as price from audit_log where action = 'booking_car_changed' and entity_id = ${bookingId} order by at desc limit 1`;
  expect(a!.price).toBe('keep');
  // The fake identity files do not exist in storage: remove them so the admin crawl does not 404 on them.
  const docs = await sql`select document_id from verification_uploads where booking_id = ${bookingId}`;
  await sql`delete from verification_uploads where booking_id = ${bookingId}`;
  for (const d of docs) if (d.document_id) await sql`delete from documents where id = ${d.document_id}`.catch(() => null);
  await sql.end();
});
