import { expect, test } from '@playwright/test';
import { createHmac, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { db, giveLicence, pdfText, storeFixturePdf } from './helpers';

// REQ-186 (migration 5420): a completed rental agreement with no signed copy gets one from the sweep
// (app.job_signed_copies, then the pdf job), and the signed copy prints the renter's drawn signature, the full name they
// typed, the place, the IP address and the device on its audit page. The connector's get_agreement lists the completed
// agreement's signature, not a voided one with the same number. Fictional people only.
type Sql = ReturnType<typeof db>;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const storage = (bucket: string, key: string) => path.join(process.env.LOCAL_STORAGE_DIR ?? path.join(process.cwd(), '.local-storage'), bucket, key);
function jobToken() {
  const env = readFileSync(path.join(process.cwd(), '.env.local'), 'utf8');
  return createHmac('sha256', /^LINK_SIGNING_KEY=(.*)$/m.exec(env)![1]!.trim()).update('carmacars-listing-worker-v1').digest('hex');
}

/** The images painted on the pages of a PDF (pdf.js operator list): the renter's drawn signature is one. */
async function imageCount(body: Buffer): Promise<number> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(body), isEvalSupported: false, useSystemFonts: true }).promise;
  let n = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const ops = await (await doc.getPage(i)).getOperatorList();
    n += ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject || f === pdfjs.OPS.paintInlineImageXObject).length;
  }
  await doc.destroy();
  return n;
}

async function signedBooking(sql: Sql) {
  const id = randomUUID(); const email = `sig.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash('correct horse battery')})`;
  await sql`select public.register_account(${id}, ${email}, 'Sage Signature', null)`;
  const admin = randomUUID();
  await sql`insert into users (id, email, full_name) values (${admin}, ${`admin.${email}`}, 'Ada Admin')`;
  await sql`insert into user_roles (user_id, role) values (${admin}, 'admin')`;
  const [car] = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
    where l.status = 'published' and app.vehicle_bookable(v.id) and v.partner_id is null and (not v.is_sample or v.sample_bookable) and app.vehicle_on_policy(v.id) order by random() limit 1`;
  type Bk = { ok: boolean; booking_id: string; booking_number: string };
  let bk = null as Bk | null;
  for (let i = 0; i < 12 && !bk?.ok; i++) {
    const from = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000); const to = new Date(from.getTime() + 3 * 86_400_000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const req = {
      request_key: randomUUID(), vehicle_id: car!.id, pickup_at: `${ymd(from)}T10:00:00-04:00`, return_at: `${ymd(to)}T10:00:00-04:00`, booking_type: 'standard',
      pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' }, coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
      renter: { email, full_name: 'Sage Signature', mobile: '+16475550186', date_of_birth: '1987-07-07', licence_class: 'G', licence_issuer: 'ON' }, additional_drivers: [],
      consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } }, details: { source: 'e2e' }
    };
    const [r] = await sql`select public.submit_booking_request(${sql.json(req)}, '203.0.113.9', 'e2e', ${id}) v`;
    bk = r!.v as Bk;
  }
  expect(bk?.ok).toBe(true);
  const b = bk!.booking_id;
  await sql`update renters r set address_line1 = '1 Signature Street', city = 'Toronto', province = 'ON', postal_code = 'M5H 2N2' from bookings x where x.id = ${b} and r.id = x.renter_id`;
  await sql`select app.send_offer(${b}::uuid, ${admin}::uuid)`;
  await giveLicence(sql, b);
  await sql`select app.approve_offer(x.id, x.current_offer_version, ${id}::uuid) from bookings x where x.id = ${b}`;
  storeFixturePdf('agreements', `bookings/${b}/agreement.pdf`);
  const sha = 'a'.repeat(64);
  await sql`select public.renter_open_agreement(${b}::uuid, ${id}::uuid, 'e2e', ${sha}, ${`bookings/${b}/agreement.pdf`})`;
  const [g] = await sql`select g.id from rental_agreement_signers g join rental_agreements a on a.id = g.agreement_id where a.booking_id = ${b} and g.signer_role = 'renter' and a.status = 'open'`;
  const [s] = await sql`select (public.server_esign_start(jsonb_build_object('context', 'rental_agreement', 'signer_ref', ${g!.id}::uuid, 'ip', '203.0.113.86', 'user_agent', 'e2e signer device')) ->> 'id') id`;
  await sql`select public.server_esign_code_set(${s!.id}::uuid, 'email', ${'c'.repeat(64)})`;
  await sql`select public.server_esign_code_check(${s!.id}::uuid, ${'c'.repeat(64)})`;
  await sql`select public.server_esign_step(${s!.id}::uuid, 'viewed', '{}')`;
  for (const k of ['damage', 'charges', 'fees', 'coverage', 'cancellation']) await sql`select public.server_esign_step(${s!.id}::uuid, 'initial', ${sql.json({ code: k, path: `esign/${s!.id}/initials-${k}.png` })})`;
  for (const k of ['esign', 'erecords', 'card']) await sql`select public.server_esign_step(${s!.id}::uuid, 'consent', ${sql.json({ code: k, text: 'I agree' })})`;
  const sig = `esign/${s!.id}/signature.png`;
  mkdirSync(path.dirname(storage('agreements', sig)), { recursive: true });
  writeFileSync(storage('agreements', sig), PNG);
  await sql`select public.server_esign_step(${s!.id}::uuid, 'signature', ${sql.json({ method: 'drawn', path: sig, id_match: 'match', id_match_reason: 'Same shapes', ip_place: { city: 'Toronto', region: 'ON', country: 'CA' } })}, '203.0.113.86', 'e2e signer device')`;
  await sql`select public.server_esign_step(${s!.id}::uuid, 'full_name', ${sql.json({ full_name: 'Sage Signature' })}, '203.0.113.86', 'e2e signer device')`;
  await sql`select public.renter_sign_agreement(${b}::uuid, ${id}::uuid, 'I sign.', ${sha}, '[]'::jsonb, null, ${sig}, '203.0.113.86', 'e2e signer device')`;
  await sql`update rental_agreements set status = 'completed', completed_at = now() - interval '20 minutes' where booking_id = ${b} and status = 'signed'`;
  await sql`update signature_requests set status = 'completed', completed_at = now() where id = (select signature_request_id from rental_agreements where booking_id = ${b} and status = 'completed')`;
  await sql`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
            select id, renter_id, 'booking_total', 'charge', 'card', renter_due_at_booking_cents, 'succeeded', now() from bookings where id = ${b}`;
  await sql`insert into payment_methods (renter_id, card_brand, card_last4, cardholder_name, exp_month, exp_year, is_credit)
            select renter_id, 'visa', '4242', 'Sage Signature', 12, 2031, true from bookings where id = ${b}`;
  await sql`update bookings x set card_on_file_id = (select pm.id from payment_methods pm where pm.renter_id = x.renter_id order by pm.created_at desc limit 1) where x.id = ${b}`;
  await sql`update bookings set status = 'confirmed' where id = ${b}`;
  return { booking: b, number: bk!.booking_number };
}

test('a completed agreement gets its signed PDF with the drawn signature and the audit page', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'one width: no page is shown');
  test.setTimeout(180_000);
  const sql = db();
  try {
    const bk = await signedBooking(sql);
    const [n] = await sql`select app.job_signed_copies() n`;
    expect(n!.n).toBeGreaterThanOrEqual(1);
    const token = jobToken();
    await expect.poll(async () => {
      await request.post('/api/jobs/pdf', { headers: { authorization: `Bearer ${token}` } });
      return (await sql`select q.signed_document_id is not null ok from rental_agreements a join signature_requests q on q.id = a.signature_request_id where a.booking_id = ${bk.booking} and a.status = 'completed'`)[0]!.ok;
    }, { timeout: 120_000, intervals: [3000] }).toBe(true);
    const [doc] = await sql`select d.storage_path p from rental_agreements a join signature_requests q on q.id = a.signature_request_id join documents d on d.id = q.signed_document_id where a.booking_id = ${bk.booking}`;
    const text = await pdfText(readFileSync(storage('agreements', doc!.p)));
    // the signature row prints the drawing itself (render.ts leaves the label cell empty when there is an image); the audit page names the method
    expect(await imageCount(readFileSync(storage('agreements', doc!.p)))).toBeGreaterThanOrEqual(1);
    expect(text).toContain('drawn signature');
    expect(text).toContain('Certificate of completion');
    expect(text).toContain('Full name typed by the signer: Sage Signature');
    expect(text).toContain('Signature against the ID on file: looks similar');
    expect(text).toMatch(/Place \(from the IP address, not the device.*Toronto, ON, CA/);
    expect(text).toContain('203.0.113.86');
    expect(text).toContain('e2e signer device');
    expect(text).not.toContain('Electronic acceptance (click)');
    // the connector reads the completed agreement: its signature and the signed PDF
    const [c] = await sql`select app.comms_agreement_files(jsonb_build_object('booking', ${bk.number}::text,
      'agreements', (select jsonb_agg(jsonb_build_object('agreement_number', g.agreement_number, 'status', g.status, 'opened_at', g.opened_at)) from rental_agreements g where g.booking_id = ${bk.booking}))) v`;
    const done = (c!.v.agreements as Array<{ status: string; signed_pdf: unknown; signatures: Array<{ method: string; typed_name: string }> }>).find((a) => a.status === 'completed')!;
    expect(done.signed_pdf).not.toBeNull();
    expect(done.signatures[0]).toMatchObject({ method: 'drawn', typed_name: 'Sage Signature' });
  } finally {
    await sql.end();
  }
});
