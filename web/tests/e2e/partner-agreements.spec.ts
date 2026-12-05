import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { acceptCookies, completeAgreementDetails, db, giveLicence, noOverflow, pdfText, strongSign, watch } from './helpers';

// Partner rental agreements (REQ-157, migration 5280), end to end on a phone:
// - an Admin opens a partner's PDF (made here: a partner's real agreement is never in the repository) filed as a company
//   document; the site finds its fields from the text layer; the Admin chooses the partner and this booking, turns it on
//   and saves;
// - the renter of the booking sees the partner agreement beside ours on Sign and pay, signs once (the code, the reading,
//   the initials, the consents, the drawing) and the database records the partner agreement signed in the same session.
// The agreement is turned off at the end, so no other spec sees it. Fictional people only.
const PW = 'correct horse battery';
const STAFF = '00000000-0000-4000-8000-0000000000c5';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

async function partnerPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  p.drawText('EXAMPLE PARTNER RENTALS: RENTAL TERMS (made for the test)', { x: 50, y: 740, size: 12, font });
  p.drawText('1. The renter returns the car with the same fuel.', { x: 50, y: 700, size: 10, font });
  p.drawText('Renter initials: ________', { x: 50, y: 660, size: 10, font });
  p.drawText('Renter signature: ______________________________', { x: 50, y: 300, size: 10, font });
  p.drawText('Date: ______________', { x: 380, y: 300, size: 10, font });
  return Buffer.from(await doc.save());
}
async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 20_000 });
}
async function freeWindow(sql: Sql, slug: string, start: number, days = 3) {
  for (let off = start; off < start + 200; off += 5) {
    const d = new Date(); d.setUTCDate(d.getUTCDate() + off);
    const from = d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + days);
    const to = d.toISOString().slice(0, 10);
    const busy = await sql`select count(*)::int n from bookings b join vehicle_listings l using (vehicle_id)
      where l.slug = ${slug} and (b.status in ('confirmed','on_rent') or (b.status in ('requested','offered','pending_payment') and b.request_details ->> 'source' = 'e2e'))
        and tstzrange(b.pickup_at - interval '1 day', b.return_at + interval '1 day') && tstzrange(${from}::date::timestamptz, ${to}::date::timestamptz + interval '1 day')`;
    if (busy[0]!.n === 0) return { from, to };
  }
  throw new Error('no free window');
}

test('a partner agreement: fields found and saved by an Admin, signed by the renter with ours in one flow on a phone', async ({ browser, page }, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'the phone run');
  test.setTimeout(240_000);
  const errors = watch(page);
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  await sql`insert into users (id, email, full_name) values (${STAFF}, 'e2e.staff@example.test', 'Casey Staff') on conflict do nothing`;
  await sql`insert into user_roles (user_id, role) values (${STAFF}, 'va') on conflict do nothing`;
  await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${STAFF}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'cs') on conflict do nothing`;
  const stamp = `${Date.now()}`;
  const docId = randomUUID();
  const partnerId = randomUUID();
  try {
    // the booking: approved offer, licence on file
    const email = `pa.${stamp}@example.test`;
    const user = randomUUID();
    await sql`insert into local_auth.users (id, email, password_hash) values (${user}, ${email}, ${hash(PW)})`;
    await sql`select public.register_account(${user}, ${email}, 'Jordan Partner', null)`;
    const slug = 'toyota-camry';
    const [car] = await sql`select vehicle_id from vehicle_listings where slug = ${slug}`;
    const range = await freeWindow(sql, slug, 90);
    const req = {
      request_key: randomUUID(), vehicle_id: car!.vehicle_id, pickup_at: `${range.from}T10:00:00-05:00`, return_at: `${range.to}T10:00:00-05:00`, booking_type: 'standard',
      pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' },
      coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
      renter: { email, full_name: 'Jordan Partner', mobile: '+16475550188', date_of_birth: '1988-03-14', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
      consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } },
      details: { source: 'e2e' }
    };
    const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${user}) v`;
    const bk = r!.v as { ok: boolean; booking_id: string; booking_number: string; message?: string };
    expect(bk.ok, bk.message).toBe(true);
    await sql`update bookings set request_details = request_details || '{"source":"e2e"}' where id = ${bk.booking_id}`;
    await sql`select app.send_offer(${bk.booking_id}, ${STAFF}, null, null)`;
    await giveLicence(sql, bk.booking_id);

    // the partner and its PDF, filed as a company document (the Admin's upload is tested by r50-company-documents.spec.ts)
    const admin = randomUUID(); const adminEmail = `admin.pa.${stamp}@example.test`;
    await sql`insert into local_auth.users (id, email, password_hash) values (${admin}, ${adminEmail}, ${hash(PW)})`;
    await sql`insert into users (id, email, full_name) values (${admin}, ${adminEmail}, 'Robin Admin')`;
    await sql`insert into user_roles (user_id, role) values (${admin}, 'admin')`;
    await sql`insert into owners (id, owner_type, legal_name, corporation_name, kind, status, email) values (${partnerId}, 'corporation', 'Example Partner', ${`Example Partner Rentals ${stamp}`}, 'partner', 'active', ${`partner.${stamp}@example.test`})`;
    const pdf = await partnerPdf();
    const key = `company-documents/${docId}/${randomUUID()}.pdf`;
    const file = join(process.env.LOCAL_STORAGE_DIR ?? join(process.cwd(), '.local-storage'), 'documents', key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, pdf);
    await sql`select public.door(${admin}::uuid, 'aal2', 'admin_do', 'company_document_save', ${sql.json({ kind: 'partner_rental_agreement', title: `Example Partner Rentals agreement ${stamp}`,
      path: key, size_bytes: pdf.length, sha256: createHash('sha256').update(pdf).digest('hex') })})`;
    const [cd] = await sql`select id from company_documents where title = ${`Example Partner Rentals agreement ${stamp}`}`;

    // 1. the Admin on a phone: the fields found, the partner and this booking chosen, on
    const ap = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, baseURL: info.project.use.baseURL })).newPage();
    await signIn(ap, adminEmail, `/admin/company-documents/${cd!.id}`);
    await ap.goto(`/admin/company-documents/${cd!.id}`, { waitUntil: 'networkidle' });
    await expect(ap.getByTestId('pa-status')).toContainText('Found 3 fields', { timeout: 30_000 });
    await expect(ap.getByTestId('pa-field')).toHaveCount(3);
    await noOverflow(ap);
    // a field moved with the keyboard, relabelled
    await ap.getByTestId('pa-field').first().click();
    await ap.getByTestId('pa-label').fill('Initials (page 1)');
    await ap.getByTestId('pa-field').first().press('ArrowDown');
    await ap.getByTestId('pa-owner').selectOption(partnerId);
    await ap.getByTestId('pa-applies-chosen').check();
    await ap.getByTestId('pa-bookings').fill(bk.booking_number);
    await ap.getByTestId('pa-active').check();
    await ap.getByTestId('pa-save').click();
    await expect(ap.getByTestId('pa-msg')).toContainText('Saved: 3 fields', { timeout: 20_000 });
    const [pa] = await sql`select id, active, jsonb_array_length(fields) n, fields -> 0 ->> 'label' l from partner_agreements where company_document_id = ${cd!.id}`;
    expect(pa).toMatchObject({ active: true, n: 3, l: 'Initials (page 1)' });

    // 2. the renter on a phone: both agreements, one signature
    await signIn(page, email, `/account/bookings/${bk.booking_number}/offer`);
    await page.goto(`/account/bookings/${bk.booking_number}/offer`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Approve and continue' }).click();
    await page.waitForURL(/\/checkout$/, { timeout: 30_000 });
    await completeAgreementDetails(page, { address: '200 Example Avenue', postal: 'M4M 1A1', licence: 'S1234-56789-03144', expiry: '2031-03-14' });
    const block = page.getByTestId('sign-partner');
    await expect(block).toContainText(`Example Partner Rentals agreement ${stamp}`, { timeout: 20_000 });
    const unsigned = await page.request.get(await page.getByTestId('partner-pdf').getAttribute('href') as string);
    expect(unsigned.status()).toBe(200);
    expect(await pdfText(await unsigned.body())).toContain('EXAMPLE PARTNER RENTALS');
    await noOverflow(page);
    await page.getByTestId('consents-all').check();
    await strongSign(page);
    await page.getByRole('button', { name: /^Sign, then pay/ }).click();
    await page.waitForURL(/\/checkout\?signed=1/, { timeout: 30_000 });
    const [row] = await sql`select c.status, s.signer_role, (c.esign_session_id = e.id) same, e.documents::text docs
      from booking_partner_agreements c join signature_records s on s.id = c.renter_record_id join esign_sessions e on e.signature_record_id = s.id
      where c.booking_id = ${bk.booking_id} and c.status <> 'superseded'`;
    expect(row).toMatchObject({ status: 'signed', signer_role: 'renter', same: true });
    expect(String(row!.docs)).toContain(`Partner rental agreement: Example Partner Rentals agreement ${stamp}`);
    expect(errors).toEqual([]);
  } finally {
    await sql`update partner_agreements set active = false where company_document_id in (select id from company_documents where title like 'Example Partner Rentals agreement %')`;
    await sql.end();
  }
});
