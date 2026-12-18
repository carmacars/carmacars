import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow, watch } from './helpers';

// 2026-12-12, a co-owner on a phone: "It's just stuck on working". The offer form's "Total the renter pays" sat on "Working
// out the rental charge..." forever when the total typed was below the other lines (Protection Plan + young driver fee),
// and Send would have sent the old price. Now: plain arithmetic in one step; a total that cannot be reached says why at
// once and cannot be sent; a reachable total, typed before or after tax as the toggle says, is priced and sent.
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');

async function check(page: Page, where: string) {
  await noOverflow(page);
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
  expect((await page.locator('body').innerText()).match(/[—–]/)?.[0], `${where}: long dash`).toBeUndefined();
}
async function mkUser(sql: Sql, role: 'admin' | 'renter') {
  const id = randomUUID(); const email = `ot.${role}.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (role === 'renter') { await sql`select public.register_account(${id}, ${email}, ${'Robin Renter'}, null)`; return { id, email }; }
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${'Avery Admin'})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  return { id, email };
}
// two cars free around the dates (the second is the one the offer moves to)
async function freeCars(sql: Sql) {
  // holiday pricing (5721) adds 10% to a pickup on Valentine's Day and the like: these totals are typed and exact, so the uplifts are off in the throwaway e2e database
  await sql`update reward_holidays set uplift_bps = 0 where uplift_bps > 0`;
  // weeks ahead, where the sample bookings leave cars free (a random day, so runs side by side do not meet)
  const from = new Date(Date.now() + (40 + Math.floor(Math.random() * 20)) * 86_400_000); const to = new Date(from.getTime() + 2 * 86_400_000);   // date-safe: a free window weeks ahead; nothing depends on the day itself
  const rows = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
    where l.status = 'published' and app.vehicle_bookable(v.id) and exists (select 1 from public_vehicle_listings p where p.vehicle_id = v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable) and app.vehicle_on_policy(v.id)
      and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('requested','offered','pending_payment','confirmed','on_rent','returned','closed')
                        and tstzrange(b.pickup_at - interval '1 day', b.return_at + interval '1 day') && tstzrange(${from.toISOString()}::timestamptz - interval '4 days', ${to.toISOString()}::timestamptz + interval '4 days'))
      and not exists (select 1 from vehicle_calendar_blocks k where k.vehicle_id = v.id and k.removed_at is null and k.starts_at < ${to.toISOString()}::timestamptz + interval '4 days' and (k.ends_at is null or k.ends_at > ${from.toISOString()}::timestamptz))
    order by random() limit 2`;
  if (rows.length < 2) throw new Error('two free cars needed');
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return { id: rows[0]!.id as string, other: rows[1]!.id as string, from: ymd(from), to: ymd(to), later: ymd(new Date(to.getTime() + 86_400_000)) };
}
async function request(sql: Sql, renter: { id: string; email: string }, car: { id: string; from: string; to: string }) {
  const req = {
    request_key: randomUUID(), vehicle_id: car.id, pickup_at: `${car.from}T10:00:00-05:00`, return_at: `${car.to}T10:00:00-05:00`, booking_type: 'standard',
    pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' },
    coverage_option: 3, extras: { winter_tire: false, baby_seats: 0 },
    renter: { email: renter.email, full_name: 'Robin Renter', mobile: '+16475550188', date_of_birth: '1987-05-02', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
    consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } },
    details: { source: 'e2e' }
  };
  const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${renter.id}) v`;
  const v = r!.v as { ok: boolean; booking_id: string; booking_number: string; message?: string };
  expect(v.ok, v.message).toBe(true);
  await sql`update bookings set requested_at = now() - interval '2 hours' where id = ${v.booking_id}::uuid`;
  return v;
}
const settled = async (page: Page) => {
  await expect(page.getByTestId('review-updating')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('review-send')).toBeEnabled({ timeout: 20_000 });
};

test('a total typed on the offer form: fees are cut before the rental (REQ-1189), a reachable total is sent (before and after tax)', async ({ page }) => {
  test.setTimeout(240_000);
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkUser(sql, 'admin');
  const renter = await mkUser(sql, 'renter');
  const car = await freeCars(sql);
  const r = await request(sql, renter, car);
  const errors = watch(page);

  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(admin.email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 60_000 });
  await page.goto(`/admin/bookings/${r.booking_number}`, { waitUntil: 'networkidle' });
  // REQ-819: a request starts with the change section folded
  const openChange = async () => { const d = page.getByTestId('review-change'); if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator('> summary').click(); };
  await openChange();

  // 1. REQ-1189: a total a little under the price is cut from the Protection Plan (coverage option 3) before the rental
  // charge: the plan box goes down, the screen says so, the rental part is not cut
  await page.getByTestId('rv-tax-mode-before').click();
  await expect(page.getByTestId('rv-tax-mode')).toHaveAttribute('data-mode', 'before');
  await expect(page.locator('label[for="rv-total-typed"]')).toHaveText('Total before tax ($): HST is added');
  const lineSum = async (types: string[]) => Number((await sql`select coalesce(sum(amount_cents), 0)::int a from booking_line_items where booking_id = ${r.booking_id}::uuid
    and stage = 'booking' and voided_at is null and charge_type = any(${types})`)[0]!.a);
  const PLAN = ['coverage_sold', 'coverage', 'coverage_option', 'carmacars_coverage', 'coverage_daily'];
  const plan0 = await lineSum(PLAN);
  const rent0 = await lineSum(['rental_charge', 'lead_time']);
  expect(plan0, 'the request has a Protection Plan line').toBeGreaterThan(200);
  const [s0] = await sql`select total_due_at_booking_cents::int t, hst_at_booking_cents::int h from bookings where id = ${r.booking_id}::uuid`;
  const lead = Math.max(0, await lineSum(['lead_time']));
  const under = Number(s0!.t) - Number(s0!.h) - lead - Math.floor(plan0 / 2);   // the short notice fee and half the plan
  await page.getByTestId('review-total-typed').fill((under / 100).toFixed(2));
  await expect(page.getByTestId('review-discount-order')).toContainText('Protection Plan', { timeout: 15_000 });
  await expect(page.getByTestId('review-total-breakdown')).toContainText('Before tax:', { timeout: 15_000 });
  await settled(page);
  await page.getByTestId('review-send').click();
  await expect(page.getByTestId('review-done')).toContainText('Offer sent', { timeout: 30_000 });
  expect(await lineSum(PLAN), 'the Protection Plan is cut').toBeLessThan(plan0);
  expect(await lineSum(['rental_charge', 'lead_time', 'price_limit']), 'the rental part is not cut').toBeGreaterThanOrEqual(rent0 - lead - 2);
  // the rest of the test works on the offer that is out
  await page.goto(`/admin/bookings/${r.booking_number}?tab=review`, { waitUntil: 'networkidle' });
  await openChange();
  await page.getByTestId('rv-tax-mode-before').click();
  // 2. a reachable total before tax: priced within seconds, then sent
  const [b0] = await sql`select total_due_at_booking_cents::int t, hst_at_booking_cents::int h from bookings where id = ${r.booking_id}::uuid`;
  const before = Math.round((Number(b0!.t) - Number(b0!.h)) * 0.9 / 100) * 100;   // 10% under the rate sheet, whole dollars
  const t0 = Date.now();
  await page.getByTestId('review-total-typed').fill((before / 100).toFixed(2));
  await expect(page.getByTestId('review-total-breakdown')).toContainText('Before tax:', { timeout: 10_000 });
  expect(Date.now() - t0, 'worked out within 10 seconds').toBeLessThan(10_000);
  await expect(page.getByTestId('review-total-breakdown')).not.toContainText('Working out');
  await settled(page);
  await check(page, 'total typed before tax');
  await page.getByTestId('review-send').click();
  await expect(page.getByTestId('review-done')).toContainText('the renter has the update', { timeout: 30_000 });
  const [b1] = await sql`select status::text s, (total_due_at_booking_cents - hst_at_booking_cents)::int sub, price_tax::text pt from bookings where id = ${r.booking_id}::uuid`;
  expect(b1!.s).toBe('offered');
  expect(Math.abs(Number(b1!.sub) - before), 'subtotal within rounding of the total typed').toBeLessThanOrEqual(2);

  // 3. after tax, on the offer that is out: the total the renter pays, sent as an update
  await page.goto(`/admin/bookings/${r.booking_number}?tab=review`, { waitUntil: 'networkidle' });
  await openChange();
  await page.getByTestId('rv-tax-mode-after').click();
  await expect(page.locator('label[for="rv-total-typed"]')).toHaveText('Total the renter pays (after tax, $)');
  const [b2] = await sql`select total_due_at_booking_cents::int t from bookings where id = ${r.booking_id}::uuid`;
  const after = Math.round(Number(b2!.t) * 1.05 / 100) * 100;
  await page.getByTestId('review-total-typed').fill((after / 100).toFixed(2));
  await expect(page.getByTestId('review-total-breakdown')).toContainText('Before tax:', { timeout: 10_000 });
  await settled(page);
  await page.getByTestId('review-send').click();
  await expect(page.getByTestId('review-done')).toContainText('the renter has the update', { timeout: 30_000 });
  const [b3] = await sql`select status::text s, total_due_at_booking_cents::int t from bookings where id = ${r.booking_id}::uuid`;
  expect(b3!.s).toBe('offered');
  expect(Math.abs(Number(b3!.t) - after), 'total within rounding of the total typed').toBeLessThanOrEqual(2);
  expect(errors.filter((e) => !/Failed to load resource|favicon|the server responded/.test(e))).toEqual([]);
  await sql.end();
});
