import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow, watch } from './helpers';

// REQ-713, REQ-684, REQ-558, REQ-714 (Dec 4): staff add photos and a PDF scan on a check-out from the Returned dialog, skip the
// photos with the skip recorded, reuse the check-in photos with one button, and find what is due on the Check-ins and
// check-outs tab (staff and Admin). Fictional people only (example.test).
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
// a one-page PDF with a real cross-reference table (pdf.js reads it the way it reads a scan)
const PDF = (() => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R>>',
    '<</Length 28>>\nstream\n1 0 0 rg 20 20 160 160 re f\nendstream'];
  let out = '%PDF-1.4\n'; const off: number[] = [];
  objs.forEach((o, n) => { off.push(out.length); out += `${n + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out);
})();
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

async function signIn(page: Page, email: string, expectPath: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 30_000 });
}
async function mkStaff(sql: Sql, role: 'admin' | 'va', t: string) {
  const id = randomUUID(); const email = `${role}.ho.${t}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${role === 'admin' ? 'Ada Admin' : 'Val Assistant'})`;
  await sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
  if (role === 'va') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'fleet')`;
  return { id, email };
}

test('check-out photos and a PDF, skip the photos, reuse the check-in photos, and the Check-ins and check-outs tab', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = watch(page);
  const sql = db();
  const t = randomBytes(3).toString('hex'), T = t.toUpperCase();
  const num = (k: string) => `HO${k}-${T}`;
  try {
    const staff = await mkStaff(sql, 'va', t);
    const admin = await mkStaff(sql, 'admin', t);
    const ruser = randomUUID(), remail = `renter.ho.${t}@example.test`;
    await sql`insert into local_auth.users (id, email, password_hash) values (${ruser}, ${remail}, ${hash(PW)})`;
    await sql`select public.register_account(${ruser}, ${remail}, 'Rami Return', null)`;
    await sql`insert into renters (user_id, legal_name, email, mobile, date_of_birth) values (${ruser}, 'Rami Return', ${remail}, '+14165550143', '1990-05-05') on conflict (user_id) do update set date_of_birth = excluded.date_of_birth`;
    const [r] = await sql`select id from renters where user_id = ${ruser}`;
    const ou = randomUUID(), owner = randomUUID();
    await sql`insert into users (id, email, full_name) values (${ou}, ${`ho.owner.${t}@example.test`}, 'Ola Owner')`;
    await sql`insert into owners (id, user_id, owner_type, legal_name, status, email, phone) values (${owner}, ${ou}, 'individual', 'Ola Owner', 'active', ${`ho.owner.${t}@example.test`}, '416-555-0100')`;
    const car = async (k: string) => {
      const id = randomUUID();
      await sql`insert into vehicles (id, owner_id, fleet_number, year, make, model, vin, plate, class, status, management_mode, onboarding_method, on_fleet_policy, enrollment_date)
        values (${id}, ${owner}, ${`F${k}-${t}`}, 2015, 'Cadillac', 'CTS', ${('HO' + k + randomBytes(8).toString('hex').toUpperCase()).slice(0, 17)}, ${`H${k}${T}`.slice(0, 8)}, 'premium', 'available', 'managed', 'transfer', true, current_date - 60)`;
      return id;
    };
    const booking = async (k: string, status: 'on_rent' | 'confirmed', pickup: string, ret: string) => {
      const v = await car(k);
      await sql`insert into bookings (booking_number, booking_type, status, vehicle_id, renter_id, booked_at, pickup_at, return_at, original_return_at, billable_days,
          daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, rental_charge_cents, km_allowance_per_day, km_allowance_total,
          overage_cents_per_km, deposit_cents, blocks_calendar, total_due_at_booking_cents, handed_over_at, odometer_out_km, fuel_out_pct)
        values (${num(k)}, 'standard', ${status}, ${v}, ${r!.id}, now() - interval '9 days', ${sql.unsafe(pickup)}, ${sql.unsafe(ret)}, ${sql.unsafe(ret)},
          public.calc_billable_days(${sql.unsafe(pickup)}, ${sql.unsafe(ret)}), 10000, 12000, 56000, 180000, 'daily', 20000, 200, 200 * public.calc_billable_days(${sql.unsafe(pickup)}, ${sql.unsafe(ret)}), 25, 30000, true, 20000, ${status === 'on_rent' ? sql.unsafe(pickup) : null}, ${status === 'on_rent' ? 45000 : null}, ${status === 'on_rent' ? 100 : null})`;
      const [b] = await sql`select id from bookings where booking_number = ${num(k)}`;
      return b!.id as string;
    };
    const A = await booking('A', 'on_rent', `now() - interval '4 days'`, `now() - interval '1 day'`);
    const B = await booking('B', 'on_rent', `now() - interval '4 days'`, `now() - interval '2 hours'`);
    const C = await booking('C', 'on_rent', `now() - interval '3 days'`, `now() + interval '20 hours'`);
    const E = await booking('E', 'on_rent', `now() - interval '5 days'`, `now() - interval '3 hours'`);
    await booking('D', 'confirmed', `now() + interval '30 hours'`, `now() + interval '4 days'`);

    // ---- the tab, for staff: the late and due ones, a filter for either kind
    await signIn(page, staff.email, '/staff');
    await page.goto('/staff/handovers', { waitUntil: 'networkidle' });
    for (const k of ['A', 'B', 'C']) await expect(page.getByTestId(`due-return-${num(k)}`)).toBeVisible();
    await expect(page.getByTestId(`due-pickup-${num('D')}`)).toBeVisible();
    await noOverflow(page);
    await page.getByTestId('due-chip-pickup').click();
    await expect(page.getByTestId(`due-pickup-${num('D')}`)).toBeVisible();
    await expect(page.getByTestId(`due-return-${num('A')}`)).toHaveCount(0);
    await page.getByTestId('due-chip-return').click();
    await expect(page.getByTestId(`due-return-${num('A')}`)).toBeVisible();
    await expect(page.getByTestId(`due-pickup-${num('D')}`)).toHaveCount(0);
    await page.getByTestId('due-chip-all').click();

    // ---- A: the Returned dialog takes five photos and a PDF scan, the dashboard and the selfie, and completes the check-out
    await page.getByTestId(`due-returned-${num('A')}`).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByTestId('os-return-photos-input')).toBeVisible();
    expect(await dlg.getByTestId('os-return-photos-input').getAttribute('capture')).toBeNull();
    await dlg.getByTestId('os-return-photos-input').setInputFiles([
      ...[1, 2, 3, 4, 5].map((i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: PNG })),
      { name: 'receipt.pdf', mimeType: 'application/pdf', buffer: PDF }]);
    await expect(dlg.getByTestId('os-return-photos-list').locator('li')).toHaveCount(6, { timeout: 60_000 });
    await dlg.getByTestId('os-return-reading-dash').setInputFiles({ name: 'dash.png', mimeType: 'image/png', buffer: PNG });
    // the reader either asks "correct?" (answer yes) or the person types the reading
    const ask = dlg.getByTestId('os-return-reading-yes'); const km = dlg.getByTestId('os-return-reading-km');
    await expect(ask.or(km)).toBeVisible({ timeout: 60_000 });
    if (await ask.isVisible()) await ask.click();
    else { await km.fill('45210'); await dlg.getByTestId('os-return-reading-fuel').selectOption('75'); }
    await dlg.getByTestId('os-return-reading-selfie').setInputFiles({ name: 'selfie.png', mimeType: 'image/png', buffer: PNG });
    await expect(dlg.getByText('Selfie added.')).toBeVisible({ timeout: 30_000 });
    await dlg.getByTestId('os-return-go').click();
    // saved: the booking leaves the due list, so the dialog goes with its row
    await expect(page.getByTestId(`due-returned-${num('A')}`)).toHaveCount(0, { timeout: 60_000 });
    const [a] = await sql`select b.status::text s, (select count(*)::int from condition_report_photos p join condition_reports c on c.id = p.condition_report_id where c.booking_id = b.id and c.kind = 'return') n from bookings b where b.id = ${A}`;
    expect(a!.s).toBe('returned');
    expect(a!.n).toBe(8);

    // ---- B: skip the photos, the skip recorded, Fleet gets the task
    await page.goto('/staff/handovers', { waitUntil: 'networkidle' });
    await page.getByTestId(`due-returned-${num('B')}`).click();
    const d2 = page.locator('dialog[open]');
    await d2.getByTestId('os-return-skip').locator('summary').click();
    await d2.getByTestId('os-return-skip-go').click();
    await expect(page.getByTestId(`due-returned-${num('B')}`)).toHaveCount(0, { timeout: 60_000 });
    const [bb] = await sql`select b.status::text s, c.details_pending, c.recorded_now ->> 'reason' reason,
        (select count(*)::int from tasks t where t.booking_id = b.id and t.task_type = 'handover_details') tasks
      from bookings b join condition_reports c on c.booking_id = b.id and c.kind = 'return' where b.id = ${B}`;
    expect(bb!.s).toBe('returned');
    expect(bb!.details_pending).toBe(true);
    expect(String(bb!.reason)).toContain('Photos skipped');
    expect(bb!.tasks).toBe(1);

    // ---- C: reuse the check-in photos with one button (no new photos, no selfie)
    const up = await page.request.post('/api/handover-photo', { headers: { origin: new URL(page.url()).origin }, multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: PNG }, scope: 'one-screen', id: C } });
    const upj = (await up.json()) as { ok: boolean; path: string };
    expect(upj.ok).toBe(true);
    const up2 = await page.request.post('/api/handover-photo', { headers: { origin: new URL(page.url()).origin }, multipart: { file: { name: 'b.png', mimeType: 'image/png', buffer: PNG }, scope: 'one-screen', id: C } });
    const upj2 = (await up2.json()) as { ok: boolean; path: string };
    const [pr] = await sql`insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role, performed_at, completed_at, odometer_km, fuel_pct)
      select vehicle_id, id, 'pickup', 'staff', pickup_at, pickup_at, 45100, 100 from bookings where id = ${C} returning id`;
    await sql`insert into condition_report_photos (condition_report_id, seq, shot, angle, storage_path) values (${pr!.id}, 1, 'front', 'front', ${upj.path}), (${pr!.id}, 2, 'instrument_cluster', 'dashboard', ${upj2.path})`;
    await page.goto('/staff/handovers', { waitUntil: 'networkidle' });
    await page.getByTestId(`due-returned-${num('C')}`).click();
    const d3 = page.locator('dialog[open]');
    await d3.getByTestId('os-return-reuse').click();
    // the photos are shown first: both files open, and nothing is copied yet
    await expect(d3.getByTestId('os-return-preview')).toContainText('2 of 2 photos can be reused');
    await expect.poll(() => d3.getByTestId('os-return-preview').locator('img').evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0))).toBe(true);
    expect((await sql`select count(*)::int n from condition_report_photos p join condition_reports c on c.id = p.condition_report_id where c.booking_id = ${C} and c.kind = 'return'`)[0]!.n).toBe(0);
    await d3.getByTestId('os-return-preview-use').click();
    await expect(d3.getByTestId('os-return-reused')).toContainText('Reused the photos');
    await expect(d3.getByTestId('os-return-reading-km')).toHaveValue('45100');
    await d3.getByTestId('os-return-go').click();
    await expect(page.getByTestId(`due-returned-${num('C')}`)).toHaveCount(0, { timeout: 60_000 });
    const [cc] = await sql`select b.status::text s, c.notes, (select count(*)::int from condition_report_photos p where p.condition_report_id = c.id and p.storage_path ~ '/one-screen/') n
      from bookings b join condition_reports c on c.booking_id = b.id and c.kind = 'return' where b.id = ${C}`;
    expect(cc!.s).toBe('returned');
    expect(String(cc!.notes)).toContain('Reused the photos');
    expect(cc!.n).toBe(2);

    // ---- the same tab for an Admin, in its own session
    const ap = await browser.newPage({ baseURL: test.info().project.use.baseURL });
    await signIn(ap, admin.email, '/admin');
    // ---- E: the field checklist (opened from the due list) reuses the check-in photos for the shots it still needs
    const [pe] = await sql`insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role, performed_at, completed_at, odometer_km, fuel_pct)
      select vehicle_id, id, 'pickup', 'staff', pickup_at, pickup_at, 45000, 100 from bookings where id = ${E} returning id`;
    const shots = ['front', 'rear', 'left', 'right'];
    for (const [i, shot] of shots.entries()) {
      const up = await ap.request.post('/api/handover-photo', { headers: { origin: new URL(ap.url()).origin }, multipart: { file: { name: 's.png', mimeType: 'image/png', buffer: PNG }, scope: 'one-screen', id: E } });
      const j = (await up.json()) as { ok: boolean; path: string };
      expect(j.ok).toBe(true);
      await sql`insert into condition_report_photos (condition_report_id, seq, shot, storage_path) values (${pe!.id}, ${i + 1}, ${shot}, ${j.path})`;
    }
    await ap.goto('/admin/handovers', { waitUntil: 'networkidle' });
    await ap.getByTestId(`due-open-return-${num('E')}`).click();
    await expect(ap.getByTestId('checklist')).toBeVisible({ timeout: 60_000 });
    await ap.getByTestId('ck-reuse').click();
    await expect(ap.getByTestId('ck-reuse-preview')).toContainText('4 of 4 photos can be reused');
    await expect.poll(() => ap.getByTestId('ck-reuse-preview').locator('img').evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await ap.getByTestId('ck-reuse-preview-use').click();
    await expect(ap.getByTestId('ck-reuse-msg')).toContainText('4 photos added', { timeout: 60_000 });
    const [pc] = await sql`select count(*)::int n, min(c.notes) notes from condition_report_photos p join condition_reports c on c.id = p.condition_report_id where c.booking_id = ${E} and c.kind = 'return'`;
    expect(pc!.n).toBe(4);
    await expect(ap.getByTestId('upload-count')).toContainText('4 of', { timeout: 30_000 });
    await ap.goto('/admin/handovers', { waitUntil: 'networkidle' });
    await expect(ap.getByTestId('handovers-due')).toBeVisible();
    await expect(ap.getByTestId(`due-pickup-${num('D')}`)).toBeVisible();
    await noOverflow(ap);
    await ap.close();
    await noOverflow(page);
  } finally { await sql.end(); }
  expect(errors.filter((e) => !/favicon|Failed to load resource|net::ERR|dash-read/.test(e))).toEqual([]);
});
