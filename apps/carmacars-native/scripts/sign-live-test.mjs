#!/usr/bin/env node
// REQ-1435: every signing screen of the app against a real local site and database with the live settings (strict signing on,
// typed initials off). The Simulator walks answer from a folder, so they cannot show that the server refuses a signature: a
// version that could not sign at all passed them (Dec 26). Each case ends in the stored, signed document, never in words on screen.
//   DATABASE_URL=... node scripts/sign-live-test.mjs --up http://localhost:3000 --web build/web --out build/sign-live [--only renter,change] [--drawn signature.png]
// The export is made with APP_API_URL=http://localhost:<port> (4610). LOCAL_STORAGE_DIR is the site's own folder.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from './answers.mjs';
import { account, PW, sql } from './local-people.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)); const WEB = path.resolve(here, '../../../web');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const up = arg('up', 'http://localhost:3000'); const port = Number(arg('port', '4610')); const APP = `http://localhost:${port}`;
const out = arg('out', 'build/sign-live'); const only = arg('only', '').split(',').filter(Boolean);
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const STORE = process.env.LOCAL_STORAGE_DIR ?? path.join(WEB, '.local-storage');
const store = (bucket, key, body) => { const f = path.join(STORE, bucket, key); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, body); };
const JPG = readFileSync(path.join(WEB, 'tests/e2e/helpers.ts'), 'utf8').match(/FIXTURE_JPEG = Buffer\.from\('([^']+)'/)[1];
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const need = (ok, what) => { if (!ok) throw new Error(what); };

// the live settings: a copy where they differ proves nothing
const [set] = await sql`select esign_strict, esign_typed_fallback from program_settings limit 1`;
need(set.esign_strict === true && set.esign_typed_fallback === false, 'the local settings must be strict signing on and typed initials off');
await sql`delete from app.rate_limit_hits`;
const adminMail = await account('admin'); const [{ id: ADMIN }] = await sql`select id from users where email = ${adminMail}`;

async function newRenter(name) {
  const mail = `sign.${Date.now()}.${Math.floor(Math.random() * 1e5)}@example.test`; const id = randomUUID();
  await sql`insert into local_auth.users (id, email, password_hash, email_confirmed_at) select ${id}, ${mail}, password_hash, now() from local_auth.users where id = ${ADMIN}`;
  await sql`select public.register_account(${id}, ${mail}, ${name}, null)`;
  return { id, mail, name };
}
/** a request, offered, with what an agreement needs, and accepted by the renter */
async function booked(name, drivers = []) {
  const who = await newRenter(name); let bk = null;
  for (let i = 0; i < 15 && !bk?.ok; i++) {
    const [car] = await sql`select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id where l.status = 'published' and app.vehicle_bookable(v.id) and v.partner_id is null
      and exists (select 1 from public_vehicle_listings p where p.vehicle_id = v.id) and (not v.is_sample or v.sample_bookable) and app.vehicle_on_policy(v.id)
        and not exists (select 1 from bookings o where o.vehicle_id = v.id and o.status = 'pending_payment') order by random() limit 1`;
    const from = Date.now() + (60 + Math.floor(Math.random() * 250)) * 86400000; const day = (d) => new Date(d).toISOString().slice(0, 10);
    const [r] = await sql`select public.submit_booking_request(${sql.json({ request_key: randomUUID(), vehicle_id: car.id, pickup_at: `${day(from)}T10:00:00-04:00`, return_at: `${day(from + 3 * 86400000)}T10:00:00-04:00`,
      booking_type: 'standard', pickup_method: 'collected', return_method: 'returned', pickup_location: { kind: 'our_location' }, return_location: { kind: 'our_location' }, coverage_option: 2, extras: { winter_tire: false, baby_seats: 0 },
      renter: { email: who.mail, full_name: name, mobile: '+16475550171', date_of_birth: '1990-03-14', licence_class: 'G', licence_issuer: 'ON', licence_number: 'S1234-56789-00314', licence_expiry: '2031-01-01', address_line1: '1 Test Street', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2' },
      additional_drivers: drivers, consents: { terms: { accepted: true, version: 'e2e', text: 'I agree.' }, privacy: { accepted: true, version: 'e2e', text: 'I agree.' }, marketing: { opted_in: false, version: 'e2e', text: 'No.' } }, details: { source: 'e2e' } })}, '203.0.113.9', 'e2e', ${who.id}) v`;
    bk = r.v;
  }
  need(bk?.ok, `no booking: ${bk?.message}`);
  const b = bk.booking_id;
  await sql`select app.send_offer(${b}::uuid, ${ADMIN}::uuid)`;
  for (const k of ['licence_front', 'licence_back', 'selfie']) {
    store('identity', `e2e/${b}/${k}.jpg`, Buffer.from(JPG, 'base64'));
    await sql`select app.register_verification_upload(${b}::uuid, null, ${k}, d.driver_id, ${`e2e/${b}/${k}.jpg`}, null, 'image/jpeg', null, 'identity') from booking_drivers d where d.booking_id = ${b}::uuid and d.role = 'renter'`;
  }
  await sql`update booking_drivers set licence_expiry = coalesce(licence_expiry, date '2031-01-01'), licence_issuer = coalesce(nullif(licence_issuer, ''), 'ON') where booking_id = ${b}::uuid`;
  await sql`update vehicles v set plate = coalesce(nullif(v.plate, ''), 'E2E' || upper(substr(md5(v.id::text), 1, 4))), vin = coalesce(nullif(v.vin, ''), '1E2E' || translate(upper(substr(md5(v.id::text || 'vin'), 1, 13)), 'IOQ', '123')) from bookings b where b.id = ${b}::uuid and v.id = b.vehicle_id`;
  await sql`select app.approve_offer(b.id, b.current_offer_version, ${who.id}::uuid) from bookings b where b.id = ${b}`;
  return { ...who, b, n: bk.booking_number };
}
/** paid and confirmed, its agreement signed before (the state a change is made in) */
async function confirmed(name, drivers) {
  const x = await booked(name, drivers); const { b } = x; const doc = randomUUID(); const sig = randomUUID();
  store('agreements', `bookings/${b}/agreement.pdf`, PDF);
  await sql`insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (${doc}, 'rental_agreement', 'agreements', ${`bookings/${b}/agreement.pdf`}, ${b})`;
  await sql`insert into signature_requests (id, document_id, provider, provider_envelope, status, completed_at) values (${sig}, ${doc}, 'esign', ${`env-${b}`}, 'completed', now())`;
  await sql`update bookings set signature_request_id = ${sig}, agreement_document_id = ${doc} where id = ${b}`;
  await sql`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select id, renter_id, 'booking_total', 'charge', 'card', renter_due_at_booking_cents, 'succeeded', now() from bookings where id = ${b}`;
  await sql`insert into payment_methods (renter_id, card_brand, card_last4, cardholder_name, exp_month, exp_year, is_credit) select renter_id, 'visa', '4242', ${name}, 12, 2031, true from bookings where id = ${b}`;
  await sql`update bookings b set card_on_file_id = (select pm.id from payment_methods pm where pm.renter_id = b.renter_id order by pm.created_at desc limit 1) where b.id = ${b}`;
  await sql`insert into coverage_proofs (booking_id, coverage_option, status, card_issuer, card_last4, confirmed_at) values (${b}, 2, 'confirmed', 'Bank', '4242', now())`;
  await sql`update bookings set coverage_confirmed_at = now(), blocks_calendar = true where id = ${b}`;
  await sql`update bookings set status = 'confirmed' where id = ${b}`;
  return x;
}
const open = async (b, by) => { store('agreements', `bookings/${b}/agreement.pdf`, PDF);
  await sql`select app.open_rental_agreement(${b}::uuid, ${by}::uuid, 'rental-e2e', ${createHash('sha256').update(b).digest('hex')}, ${`bookings/${b}/agreement.pdf`})`; };

const server = await record({ dir: `${out}/answers`, up, port, web: arg('web', 'build/web') });
let swapped = 0; const { chromium } = createRequire(import.meta.url)('playwright'); const browser = await chromium.launch();
async function phone(mail) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: false, hasTouch: false, reducedMotion: 'reduce' }); const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  // a phone sends a kept file by its address (api/form-files.ts); a browser's form cannot, so its bytes are put in
  await page.addInitScript(() => { const add = FormData.prototype.append; FormData.prototype.append = function (k, v, ...n) { const kept = v?.uri && localStorage.getItem(`fs:${v.uri}`);
    return kept ? add.call(this, k, new Blob([Uint8Array.from(atob(kept), (c) => c.charCodeAt(0))], { type: v.type }), v.name) : add.call(this, k, v, ...n); }; });
  page.refused = []; page.on('pageerror', (e) => page.refused.push(`page error ${e.message.slice(0, 200)}`)); if (arg('log')) page.on('requestfailed', (r) => console.log('      failed ' + r.url())); if (arg('log')) page.on('console', (m) => console.log(`      ${m.text().slice(0, 200)}`)); page.on('response', async (r) => { if (r.request().method() === 'POST' && /esign|sign|fn|change/i.test(r.url()) && r.status() >= 400) page.refused.push(`${r.status()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => '')).slice(0, 200)}`); });
  // --drawn <signature.png>: the picture an iPhone made (sim-sign.mjs) goes to the site in place of the browser's
  if (arg('drawn')) await page.route('**/api/m/v1/**', (r) => { const b = r.request().postData(); const png = `data:image/png;base64,${readFileSync(arg('drawn')).toString('base64')}`;
    return b?.includes('data:image/png;base64,') ? r.continue({ postData: b.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, () => { swapped++; return png; }) }) : r.continue(); });
  if (mail) { await page.goto(`${APP}/sign-in`); await page.locator('input[type=email]').first().fill(mail); await page.locator('input[type=password]').first().fill(PW); await page.getByTestId('submit').click(); await page.waitForFunction(() => !location.pathname.includes('sign-in'), null, { timeout: 30000 }).catch(async (e) => { await page.screenshot({ path: `${out}/sign-in-fail.png` }); throw new Error(`no sign-in: ${page.refused.join(' ')} ${e.message}`); }); await page.waitForTimeout(1500); }
  else await page.goto(`${APP}/`);
  page.open = async (to) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, to); await page.waitForTimeout(1500); };
  return page;
}
const seen = (page, id) => page.getByTestId(id).filter({ visible: true }).first();
async function draw(page, label) {
  const pad = page.locator(`[aria-label*="${label}"][aria-label*="with a finger"]`).filter({ visible: true }).first(); await pad.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); const b = await pad.boundingBox();
  for (const [x1, y1, x2, y2] of [[0.15, 0.75, 0.25, 0.25], [0.25, 0.25, 0.38, 0.75], [0.45, 0.3, 0.6, 0.7], [0.6, 0.6, 0.78, 0.35]]) {
    await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1); await page.mouse.down(); await page.mouse.move(b.x + b.width * x2, b.y + b.height * y2, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(150);
  }
  await page.waitForTimeout(700);
}
/** what the agreement still needs from the renter, asked before the first step */
async function details(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="complete-details"],[data-testid="viewed"]')].some((e) => e.checkVisibility())); if (!(await seen(page, 'complete-details').count())) return;
  await page.screenshot({ path: `${out}/details.png` }); const box = seen(page, 'complete-details');
  for (const [label, value] of [[/^home address$/i, '1 Test Street'], [/^city/i, 'Toronto'], [/postal/i, 'M5H 2N2'], [/licence number/i, 'S1234-56789-00314'], [/last (4|four)/i, '4242'], [/bank/i, 'Test Bank']]) { const f = box.getByLabel(label).filter({ visible: true }).first(); if (await f.count() && await f.evaluate((e) => e.tagName === 'INPUT' && !e.value)) await f.fill(value); }
  await seen(page, 'complete-details-save').click(); await seen(page, 'viewed').waitFor();
}
/** the one-screen-at-a-time steps (ui/renter/esign.tsx) */
async function steps(page, name) {
  await seen(page, 'viewed').click();
  for (let i = 0; i < 12; i++) {
    const box = page.locator('[data-testid^="initial-"]').filter({ visible: true }).first(); await page.waitForTimeout(500);
    if (!(await box.count())) { if (await page.locator('[data-testid^="consent-"]').filter({ visible: true }).count() || await seen(page, 'full-name').count()) break; await page.waitForTimeout(700); continue; }
    const id = await box.getAttribute('data-testid');
    if (await page.locator('[aria-label*="Your initials for"]').filter({ visible: true }).count()) await draw(page, 'Your initials for');
    await box.click(); await page.waitForFunction((t) => ![...document.querySelectorAll(`[data-testid="${t}"]`)].some((e) => e.checkVisibility()), id);
  }
  for (let i = 0; i < 6 && !(await seen(page, 'full-name').count()); i++) {
    const c = page.locator('[data-testid^="consent-"]').filter({ visible: true }); for (let k = 0; k < await c.count(); k++) { await c.nth(k).click().catch(() => {}); await page.waitForTimeout(700); }
  }
  await seen(page, 'full-name').fill(name); await draw(page, 'Sign as'); await seen(page, 'use-signature').click(); await page.waitForTimeout(2500);
}
const drawnFile = async (p) => { need(p, 'no drawn signature is stored'); const f = readFileSync(path.join(STORE, 'agreements', p)); need(f.length > 800 && f.subarray(1, 4).toString() === 'PNG', `the stored signature is empty (${f.length} bytes)`); return f.length; };
const session = async (id) => { const [s] = await sql`select signed_at is not null signed, (select count(*)::int from jsonb_each(initials) e where coalesce(e.value ->> 'path', '') <> '') drawn, coalesce(array_length(required_initials, 1), 0) want from esign_sessions where id = ${id}`; need(s?.signed && s.drawn === s.want, `the session: ${JSON.stringify(s)}`); return `${s.drawn} of ${s.want} initials drawn`; };
const lastSession = async (ref) => (await sql`select id from esign_sessions where signer_ref = ${ref} order by created_at desc limit 1`)[0]?.id;
const agreement = async (b, role) => (await sql`select g.id, g.signed_at is not null signed, s.method, s.provider_signature sig, s.collected_in_person_by by_staff from rental_agreements a join rental_agreement_signers g on g.agreement_id = a.id and g.signer_role = ${role} left join signature_records s on s.signature_request_id = a.signature_request_id and s.signer_role = ${role} where a.booking_id = ${b} order by (a.status in ('open', 'signed', 'completed')) desc limit 1`)[0];
// the site's own link format (web/src/server/links.ts signTokenUntil)
const token = (purpose, body, until) => { const key = readFileSync(path.join(WEB, '.env.local'), 'utf8').match(/^LINK_SIGNING_KEY=(.*)$/m)[1].trim(); const p = Buffer.from(JSON.stringify({ ...body, p: purpose, exp: Math.floor(until / 1000) })).toString('base64url'); return `${p}.${createHmac('sha256', key).update(p).digest('base64url')}`; };

const CASES = {
  async renter() {
    const x = await booked('Pat Renter'); const page = await phone(x.mail); await page.open(`/trip/${x.n}/sign`);
    return [page, async () => { await details(page); await page.screenshot({ path: `${out}/renter-2.png` }); await steps(page, x.name); await seen(page, 'consents-all').click(); await seen(page, 'rental-sign').click(); await page.waitForTimeout(6000);
      const a = await agreement(x.b, 'renter'); need(a?.signed && a.method === 'drawn', `the agreement: ${JSON.stringify(a)}`); return `signed, signature ${await drawnFile(a.sig)} bytes, ${await session(await lastSession(a.id))}`; }];
  },
  async change() {
    const x = await confirmed('Chris Change'); const [bk] = await sql`select return_at + interval '1 day' r from bookings where id = ${x.b}`;
    const [{ r }] = await sql`select app.calendar_apply_change(${x.b}::uuid, ${ADMIN}::uuid, ${sql.json({ return_at: bk.r.toISOString() })}, 'asked by phone', true) r`; need(r.change_request_id, `no change: ${JSON.stringify(r)}`);
    const page = await phone(x.mail); await page.open(`/trip/${x.n}/change`);
    return [page, async () => { await steps(page, x.name); await seen(page, 'amend-agree').click(); await seen(page, 'change-accept').click(); await page.waitForTimeout(7000);
      const [m] = await sql`select a.status, s.method, s.provider_signature sig, s.signed_at is not null signed from booking_amendments a left join signature_records s on s.signature_request_id = a.signature_request_id and s.signer_role = 'renter' where a.change_request_id = ${r.change_request_id} order by a.created_at desc limit 1`;
      need(m?.signed && m.method === 'drawn', `the amendment: ${JSON.stringify(m)}`); return `amendment ${m.status}, signature ${await drawnFile(m.sig)} bytes`; }];
  },
  async driver() {
    const x = await booked('Riley Renter', [{ full_name: 'Dana Driver', date_of_birth: '1988-02-02', email: 'dana.driver@example.test', licence_class: 'G', licence_issuer: 'ON' }]);
    // the renter opens the signing page first: the site makes the agreement and the driver's link
    const p0 = await phone(x.mail); await p0.open(`/trip/${x.n}/sign`); await details(p0); await seen(p0, 'viewed').waitFor(); await p0.context().close();
    const [l] = await sql`select public.server_booking_driver_links(${x.b}::uuid, ${ADMIN}::uuid) v`; const d = l.v?.[0]; need(d, 'no driver link');
    const page = await phone(null); await page.goto(APP + `/link/sign/driver/${token('driver-sign', { s: d.signer_id, v: d.version }, Date.parse(d.expires_at))}`);
    return [page, async () => { await steps(page, 'Dana Driver'); await seen(page, 'consents-all').click(); await seen(page, 'rental-sign').click(); await page.waitForTimeout(5000);
      const a = await agreement(x.b, 'additional_driver'); need(a?.signed && a.method === 'drawn', `the driver: ${JSON.stringify(a)}`); return `signed, signature ${await drawnFile(a.sig)} bytes, ${await session(await lastSession(a.id))}`; }];
  },
  async staff() {
    const x = await booked('Sam Signer'); await open(x.b, x.id); const page = await phone(adminMail); await page.open(`/s?path=${encodeURIComponent(`/admin/bookings/${x.n}/sign-now`)}`);
    return [page, async () => { await seen(page, 'sn-name').click(); await seen(page, 'sn-licence').click(); await seen(page, 'sn-hand-renter').click(); await seen(page, 'sn-consents-all').click(); await seen(page, 'esign-viewed').click();
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(900); if (await page.locator('[data-testid^="esign-consent-"]').filter({ visible: true }).count()) break;
        const again = page.locator('[data-testid^="esign-reuse-initials-"]').filter({ visible: true }).first(); if (await again.count()) { await again.click(); continue; }
        if (await page.locator('[aria-label*="Initials box for"]').filter({ visible: true }).count()) { await draw(page, 'Initials box for'); await page.locator('[data-testid^="esign-save-initials-"]').filter({ visible: true }).first().click(); } }
      const c = page.locator('[data-testid^="esign-consent-"]').filter({ visible: true }); for (let k = 0; k < await c.count(); k++) { await c.nth(k).click(); await page.waitForTimeout(1200); }
      await seen(page, 'esign-full-name').fill(x.name); await draw(page, 'Your signature'); await seen(page, 'sn-sign').click(); await seen(page, 'sign-now-done').waitFor({ timeout: 40000 });
      const a = await agreement(x.b, 'renter'); need(a?.signed && a.method === 'drawn' && a.by_staff === ADMIN, `in person: ${JSON.stringify(a)}`); return `signed in person, recorded for the staff member, signature ${await drawnFile(a.sig)} bytes, ${await session(await lastSession(a.id))}`; }];
  },
  async owner() {
    // another Owner on the title signs with a link; the documents are opened first, as the owner's own page does
    const olga = await newRenter('Olga Owner'); const vin = createHash('md5').update(olga.id).digest('hex').slice(0, 17).toUpperCase();
    const [{ r }] = await sql`select public.server_submit_owner_application(${sql.json({ source: 'web', owner: { owner_type: 'individual', legal_name: olga.name, first_name: 'Olga', last_name: 'Owner', email: olga.mail, phone: '+16475550182', address_line1: '30 King Street West', city: 'Toronto', province: 'ON', postal_code: 'M5H 1A1', licence_number: `O${String(Date.now()).slice(-4)}-56789-01821`, date_of_birth: '1985-05-05' },
      vehicles: [{ vin, plate: `SG${vin.slice(0, 4)}`, year: 2023, make: 'Honda', model: 'Civic', colour: 'Grey', odometer_km: 15000, title_status: 'financed', finance_party_name: 'A bank', management_mode: 'managed', onboarding_method: 'transfer', current_insurer: 'Aviva' }] })}, ${olga.id}) r`;
    const o = r.owner_id; await sql`select public.admin_set_vehicle_terms(v.id, ${ADMIN}::uuid, '{}') from vehicles v where v.owner_id = ${o}`;
    await sql`select public.door(${ADMIN}::uuid, null, 'ops_do', 'owner_cosigner_add', ${sql.json({ owner_id: o, name: 'Cora Coowner', email: 'cora.coowner@example.test' })})`;
    const doc = (k) => { const key = `owners/${o}/${k}.pdf`; store('agreements', key, PDF); return { key: k, template_version: `${k}-test`, sha256: createHash('sha256').update(PDF).digest('hex'), storage_path: key }; };
    await sql`select public.owner_open_agreements(${o}::uuid, ${olga.id}::uuid, ${sql.json([doc('enrollment'), doc('title_holding')])})`;
    const [co] = await sql`select id, token from owner_cosigners where owner_id = ${o} and status <> 'removed' limit 1`;
    const page = await phone(null); await page.goto(APP + `/link/sign/owner/${co.token}`);
    return [page, async () => { await steps(page, 'Cora Coowner'); await seen(page, 'package-sign').click(); await seen(page, 'package-signed').waitFor({ timeout: 40000 });
      const [c] = await sql`select status from owner_cosigners where id = ${co.id}`; need(c.status === 'signed', `the other Owner: ${c.status}`); return `signed, ${await session(await lastSession(co.id))}`; }];
  },
  async payway() {
    // REQ-1424: card coverage, then e-Transfer: the app shows the new total, and the yes moves the booking to the Protection Plan at that total
    const x = await booked('Pia Payway'); const page = await phone(x.mail); await page.open(`/trip/${x.n}/sign`);
    return [page, async () => { await details(page); await steps(page, x.name); await seen(page, 'consents-all').click(); await seen(page, 'rental-sign').click(); await page.waitForTimeout(6000); await page.open(`/trip/${x.n}/pay`);
      await seen(page, 'pay-choice-e_transfer').click(); const plan = seen(page, 'pay-choice-plan'); await plan.waitFor({ timeout: 15000 }); await page.screenshot({ path: `${out}/payway-asked.png`, fullPage: true });
      await seen(page, 'pay-choice-plan-yes').click(); await page.waitForTimeout(6000); await page.screenshot({ path: `${out}/payway-done.png`, fullPage: true });
      const [b] = await sql`select coverage_option c, renter_pay_choice p, total_due_at_booking_cents t from bookings where id = ${x.b}`;
      need(b.c === 3 && b.p === 'e_transfer', `coverage ${b.c}, pays by ${b.p}`); return `card coverage to the Protection Plan, pays by e-Transfer, total ${b.t}`; }];
  },
  async checkin() {
    // REQ-1433: the renter accepts the car's last check-out in one tap: its km, fuel and photo become their check-in
    const x = await confirmed('Cleo Checkin'); const old = randomUUID(); const rep = randomUUID(); const pic = `reports/${rep}/front.jpg`; store('condition-photos', pic, Buffer.from(JPG, 'base64'));
    await sql.begin(async (t) => { await t`set local session_replication_role = replica`;
      await t`update bookings set pickup_at = now() - interval '20 minutes', return_at = now() - interval '20 minutes' + interval '3 days' where id = ${x.b}`;
      const [b] = await t`select * from bookings where id = ${x.b}`;
      // the trip before: this one again, over
      const cols = (await t`select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER'`).map((r) => r.c);
      await t`insert into bookings ${t({ ...Object.fromEntries(cols.map((c) => [c, b[c]])), id: old, booking_number: `OLD-${old.slice(0, 6)}`, status: 'closed', blocks_calendar: false, request_key: randomUUID(), calendar_token: randomUUID(), return_link_token: randomUUID(), agreement_number: null, pickup_at: new Date(Date.now() - 9 * 86400000), return_at: new Date(Date.now() - 6 * 86400000) })}`;
      await t`insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by, odometer_km, fuel_pct, completed_at) values (${rep}, ${b.vehicle_id}, ${old}, 'return', ${ADMIN}, 41250, 75, now() - interval '6 days')`;
      await t`insert into condition_report_photos (condition_report_id, seq, shot, angle, storage_path) values (${rep}, 1, 'front', 'front', ${pic}), (${rep}, 2, 'instrument_cluster', 'dashboard', ${pic})`; });
    const page = await phone(x.mail); await page.open(`/trip/${x.n}/checkin`);
    return [page, async () => { await seen(page, 'os-pickup-previous').waitFor(); await page.screenshot({ path: `${out}/checkin-asked.png`, fullPage: true }); const said = (await seen(page, 'os-pickup-previous').innerText()).replace(/\s+/g, ' ');
      need(/41,250 km/.test(said), `the last check-out: ${said}`); need(!(await seen(page, 'os-pickup-go').count()), 'the form stands under the question'); 
      // no signal on the first tap: the question stays with the reason, and the second tap works
      let cut = 0; await page.route(/\/trips\/[^/]+\/checkin$/, (r) => (r.request().method() === 'POST' && !cut++ ? r.abort() : r.fallback()));
      await seen(page, 'os-pickup-previous-yes').click(); await page.waitForTimeout(4000); await page.screenshot({ path: `${out}/checkin-cut.png`, fullPage: true });
      need(cut === 1 && await seen(page, 'os-pickup-previous').getByRole('alert').count(), `the reason is not in the question (${cut} tries)`); need(!(await seen(page, 'os-pickup-go').count()), 'the form opened after a lost signal');
      await seen(page, 'os-pickup-previous-yes').click(); await page.getByText(/You are checked in|we have your photos/).first().waitFor({ timeout: 40000 });
      const [h] = await sql`select status, odometer_km, fuel_pct, jsonb_array_length(photos) n, note from self_handovers where booking_id = ${x.b}`; need(h && Number(h.odometer_km) === 41250 && Number(h.fuel_pct) === 75 && h.n === 2 && /confirmed the photos/.test(h.note), `the check-in: ${JSON.stringify(h)}`); return `the last check-out accepted (${h.status}), 41250 km, 75 %, ${h.n} photos`; }];
  },
  async job() {
    // REQ-1371: a driver's check-in in the app: three photos at once in no set order, the readings, both signatures, done
    const x = await confirmed('Jo Jobs'); const id = randomUUID(); const mail = await account('field');
    await sql.begin(async (t) => { await t`set local session_replication_role = replica`;
      // an earlier run's trip with the same car, in this local database only
      await t`update bookings set status = 'cancelled', blocks_calendar = false where id <> ${x.b} and vehicle_id = (select vehicle_id from bookings where id = ${x.b}) and status in ('confirmed', 'on_rent')`;
      await t`update vehicles set status = 'available' where status = 'on_rent' and id = (select vehicle_id from bookings where id = ${x.b})`;
      await t`update bookings set pickup_at = now() - interval '10 minutes', return_at = now() - interval '10 minutes' + interval '3 days' where id = ${x.b}`;
      await t`update renters set address_line1 = '1 Test Street', city = 'Toronto', province = 'ON', postal_code = 'M5H 2N2', identity_status = 'verified' where id = (select renter_id from bookings where id = ${x.b})`;
      await t`update booking_drivers set licence_number = 'S1234-56789-00314', licence_class = 'G', identity_verified_on = current_date where booking_id = ${x.b}`;
      await t`insert into deposits (booking_id, amount_cents, method, status, captured_cents) select id, greatest(deposit_cents, 100), 'card_hold', 'captured', greatest(deposit_cents, 100) from bookings where id = ${x.b}`;
      await t`insert into tracker_devices (id, serial_number, vehicle_id, status, installed_at, tested_at) select gen_random_uuid(), ${`T-${id.slice(0, 8)}`}, vehicle_id, 'installed', now(), now() from bookings k where id = ${x.b} and not exists (select 1 from tracker_devices d where d.vehicle_id = k.vehicle_id and d.status = 'installed')`;
      await t`delete from tracker_status s using tracker_devices d, bookings k where s.tracker_device_id = d.id and d.vehicle_id = k.vehicle_id and k.id = ${x.b}`;
      await t`insert into tracker_status (tracker_device_id, reported_at) select d.id, now() from tracker_devices d join bookings k on k.vehicle_id = d.vehicle_id where k.id = ${x.b} and d.status = 'installed'`;
      await t`insert into field_jobs (id, booking_id, vehicle_id, kind, status, scheduled_at, started_at, assigned_to) select ${id}, id, vehicle_id, 'handover', 'in_progress', now(), now(), (select id from users where email = ${mail}) from bookings where id = ${x.b}`; });
    const page = await phone(mail); await page.open(`/field/job/${id}`);
    return [page, async () => { await seen(page, 'add-photos').waitFor(); const pick = page.waitForEvent('filechooser'); await seen(page, 'add-photos').click();
      await (await pick).setFiles(['a', 'b', 'c'].map((n) => ({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(JPG, 'base64') })));
      await page.getByText('Photos (3)').waitFor({ timeout: 20000 }); await seen(page, 'photos-waiting').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await seen(page, 'odometer').fill('41250'); for (const t of ['Full', '2', 'Standard']) await page.getByText(t, { exact: true }).filter({ visible: true }).first().click();
      await seen(page, 'add-damage').click(); await page.getByPlaceholder('4 cm scratch, left of the plate').filter({ visible: true }).fill('4 cm scratch'); const close = page.waitForEvent('filechooser'); await seen(page, 'closeup-D1').click();
      await (await close).setFiles({ name: 'd.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(JPG, 'base64') }); await page.getByText('Photographed: take again').waitFor({ timeout: 20000 });
      await seen(page, 'licence-seen').click(); await seen(page, 'card-seen').click(); await draw(page, `${x.name} signs`); await page.getByText("Renter's signature saved.").waitFor({ timeout: 20000 });
      await draw(page, 'You sign, for CarmaCars'); await page.getByText('Your signature saved.').waitFor({ timeout: 20000 }); await page.screenshot({ path: `${out}/job-ready.png` });
      await seen(page, 'complete').click(); await page.getByText('The car is handed over.').waitFor({ timeout: 30000 });
      const [r] = await sql`select b.status, c.completed_at is not null done, c.staff_signature_ref is not null and c.renter_signature_ref is not null signed, (select count(*)::int from condition_report_photos p where p.condition_report_id = c.id and p.shot <> 'damage_closeup') n, (select count(*)::int from condition_report_photos p join condition_report_damages m on m.id = p.damage_id where p.condition_report_id = c.id and m.label = 'D1') close from bookings b join condition_reports c on c.booking_id = b.id and c.kind = 'pickup' where b.id = ${x.b}`;
      need(r?.done && r.signed && r.n === 3 && r.close === 1 && r.status === 'on_rent', `the check-in: ${JSON.stringify(r)}`); // REQ-1546: the car comes back days before the booked end: refused until staff tick that it is here, then recorded
      const back = randomUUID(); await sql.begin(async (t) => { await t`set local session_replication_role = replica`; await t`insert into field_jobs (id, booking_id, vehicle_id, kind, status, scheduled_at, started_at, assigned_to) select ${back}, id, vehicle_id, 'return_check_in', 'in_progress', now(), now(), (select id from users where email = ${mail}) from bookings where id = ${x.b}`; });
      await page.open(`/field/job/${back}`); await seen(page, 'add-photos').waitFor(); const more = page.waitForEvent('filechooser'); await seen(page, 'add-photos').click(); await (await more).setFiles({ name: 'e.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(JPG, 'base64') }); await page.getByText('Photos (1)').waitFor({ timeout: 20000 });
      await seen(page, 'odometer').fill('41300'); for (const t of ['Full', '2', 'Standard']) await page.getByText(t, { exact: true }).filter({ visible: true }).first().click();
      await page.getByText('The renter is here').filter({ visible: true }).first().click(); await draw(page, 'You sign, for CarmaCars'); await page.getByText('Your signature saved.').filter({ visible: true }).waitFor({ timeout: 20000 });
      await page.waitForTimeout(3000); await seen(page, 'complete').click(); await seen(page, 'return-here').waitFor({ timeout: 20000 }); await page.screenshot({ path: `${out}/return-asked.png` });
      const [no] = await sql`select status from bookings where id = ${x.b}`; need(no.status === 'on_rent', `recorded without the tick: ${no.status}`);
      await seen(page, 'return-here').click(); await seen(page, 'complete').click(); await page.getByText('The car is back.').waitFor({ timeout: 30000 });
      const [e] = await sql`select b.status, exists (select 1 from condition_reports c where c.booking_id = b.id and c.kind = 'return' and c.completed_at is not null) done from bookings b where b.id = ${x.b}`; need(e.done && e.status !== 'on_rent', `the early return: ${JSON.stringify(e)}`);
      return `checked in with ${r.n} photos, one damage with its close-up and both signatures; an early return asked first, then recorded`; }];
  },
  async version() {
    // a new version is signed again only with the switch off (rental terms 15.4); the link and its page are the same
    await sql`update program_settings set amend_without_signature = false`;
    const x = await booked('Vera Version'); const p0 = await phone(x.mail); await p0.open(`/trip/${x.n}/sign`); await details(p0); await steps(p0, x.name); await seen(p0, 'consents-all').click(); await seen(p0, 'rental-sign').click(); await p0.waitForTimeout(6000); await p0.context().close();
    // countersigned as signed (version 1 keeps what it printed), then two days longer
    await sql`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select id, renter_id, 'booking_total', 'charge', 'card', renter_due_at_booking_cents, 'succeeded', now() from bookings where id = ${x.b}`;
    await sql`update rental_agreements set status = 'completed', completed_at = now() where booking_id = ${x.b} and status = 'signed'`;
    await sql`update signature_requests set status = 'completed', completed_at = now() where id = (select signature_request_id from bookings where id = ${x.b})`;
    await sql.begin(async (t) => { await t`set local session_replication_role = replica`; await t`update bookings set status = 'confirmed' where id = ${x.b}`; });
    await sql`select app.agreement_plan(${x.b}::uuid)`;
    await sql.begin(async (t) => { await t`set local session_replication_role = replica`;
      await t`update bookings set return_at = return_at + interval '2 days', billable_days = public.calc_billable_days(pickup_at, return_at + interval '2 days'), km_allowance_total = km_allowance_per_day * public.calc_billable_days(pickup_at, return_at + interval '2 days') where id = ${x.b}`; });
    const [{ p }] = await sql`select app.agreement_plan(${x.b}::uuid) p`; need(p.state === 'version' && p.material, `the plan: ${JSON.stringify(p).slice(0, 200)}`);
    const key = `bookings/${x.b}/v2.pdf`; store('agreements', key, PDF);
    const [{ v: add }] = await sql`select public.server_agreement_version_add(${x.b}::uuid, ${sql.json({ snapshot_sha: p.snapshot_sha, carmacars: { path: key, sha256: createHash('sha256').update(PDF).digest('hex') } })}) v`; need(add.recorded !== false, `not recorded: ${JSON.stringify(add)}`);
    const [g] = await sql`select g.id, g.link_token from agreement_version_signers g join agreement_versions v on v.id = g.version_id where v.booking_id = ${x.b} and g.role = 'renter' order by v.version_no desc limit 1`; need(g, 'no link');
    const page = await phone(null); await page.goto(APP + `/link/sign/agreement/${g.link_token}`);
    return [page, async () => { await steps(page, x.name); await page.locator('[data-testid="version-sign"]').filter({ visible: true }).last().click(); await seen(page, 'version-signed').waitFor({ timeout: 40000 });
      const [v] = await sql`select status, method, signature_path sig from agreement_version_signers where id = ${g.id}`; need(v.status === 'signed' && v.method === 'drawn', `the version: ${JSON.stringify(v)}`); return `signed, signature ${await drawnFile(v.sig)} bytes`; }];
  },
  async type() {
    // REQ-1515: a type of car from the Cars tab to the request: the app gives no car, the server holds one of that type and keeps the promise on the booking
    const who = await newRenter('Tia Type'); const page = await phone(who.mail); const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const tap = async (id) => { await seen(page, id).click(); await page.waitForTimeout(1500); };
    await page.open(`/book?from=${day(40)}&to=${day(44)}`);
    return [page, async () => { await tap('request-car'); await page.screenshot({ path: `${out}/type-list.png` }); await tap('rq-type-luxury_suv'); await page.waitForTimeout(4000); await page.screenshot({ path: `${out}/type-1.png`, fullPage: true });
      const note = await seen(page, 'rq-type-note').innerText(); await tap('rq-next-1');
      await seen(page, 'rq-phone').fill('6475550171'); await page.getByLabel(/^month/i).filter({ visible: true }).first().click(); await page.getByText('March', { exact: true }).filter({ visible: true }).first().click();
      await page.getByPlaceholder('DD').filter({ visible: true }).first().fill('14'); await page.getByPlaceholder('YYYY').filter({ visible: true }).first().fill('1990'); await tap('rq-next-2');
      await page.getByText("Ontario G", { exact: true }).filter({ visible: true }).first().click(); await tap('rq-coverage-3'); await tap('rq-next-3'); await page.screenshot({ path: `${out}/type-4.png` }); await tap('rq-next-4');
      await page.screenshot({ path: `${out}/type-5.png`, fullPage: true }); await seen(page, 'agree').click(); await tap('rq-send'); await page.waitForTimeout(7000);
      const [b] = await sql`select b.booking_number n, b.status s, b.request_details ->> 'category' cat, v.body_type body from bookings b join vehicles v on v.id = b.vehicle_id where b.renter_id in (select id from renters where user_id = ${who.id}) order by b.created_at desc limit 1`;
      need(b?.cat === 'luxury_suv', `the request: ${JSON.stringify(b)}`); return `request sent for a type (${b.cat}), status ${b.s}; said on step 1: ${note}`; }];
  },
};
let bad = 0; if (arg('drawn')) console.log(`the drawing sent: ${readFileSync(arg('drawn')).length} bytes`);
for (const [name, make] of Object.entries(CASES)) {
  if (only.length && !only.includes(name)) continue;
  let page = null;
  try { const [p, run] = await make(); page = p; const said = await run(); await page.screenshot({ path: `${out}/${name}.png` }); console.log(`ok    ${name}: ${said}`); }
  catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n')[0].slice(0, 400)}`); if (page) { console.log(`      ${page.refused.join('\n      ')}`); console.log(`      ${(await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(-500)}`); await page.screenshot({ path: `${out}/${name}-fail.png` }); } }
  await page?.context().close();
}
await browser.close(); server.close(); await sql.end(); console.log(`${swapped ? `${swapped} drawings sent as the iPhone made them. ` : ''}${bad} fault(s)`); process.exit(bad ? 1 : 0);
