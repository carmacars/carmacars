// REQ-037 (Nov 29 14:45): the dispute pack carries every signed agreement version with its certificate, and every
// evidence class the platform holds, under 4.5 MB.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { PDFArray, PDFDocument, StandardFonts, type PDFRawStream } from 'pdf-lib';
import { encodePng } from '../listing/subject-frame.ts';
import { renderDisputePack, renderWithinLimit, signerLines, PACK_LIMIT, type PackEvidence, type PackSigner } from './pack-pdf.ts';

/** The text drawn on every page: each content stream inflated, each hex string decoded (pdf-lib writes text as hex). */
function pdfText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString('latin1'); const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let s: string; try { s = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1'); } catch { s = m[1]!; }
    for (const h of s.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out.push(Buffer.from(h[1]!, 'hex').toString('latin1'));
  }
  return out.join('\n');
}

/** The text of one page (0-based), from its own content streams. */
async function pageText(bytes: Uint8Array, i: number): Promise<string> {
  const d = await PDFDocument.load(bytes);
  const c = d.getPage(i).node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((x) => d.context.lookup(x)) : [c];
  return streams.map((x) => { const raw = (x as PDFRawStream).contents; let t: string; try { t = inflateSync(raw).toString('latin1'); } catch { t = Buffer.from(raw).toString('latin1'); }
    return [...t.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((h) => Buffer.from(h[1]!, 'hex').toString('latin1')).join('\n'); }).join('\n');
}

async function signedAgreementPdf(pages: number): Promise<Uint8Array> {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) d.addPage([612, 792]).drawText(`SIGNED-AGREEMENT-PAGE-${i}`, { x: 50, y: 700, size: 12, font: f });
  return d.save();
}
function photo(w: number, h: number): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = (i * 7) % 255; data[i + 1] = (i * 13) % 251; data[i + 2] = (i * 3) % 241; data[i + 3] = 255; }
  return new Uint8Array(jpeg.encode({ width: w, height: h, data: data as unknown as Buffer }, 95).data);
}
const drawing = () => encodePng({ width: 40, height: 16, data: new Uint8ClampedArray(40 * 16 * 4).fill(200) });

const drawn: PackSigner = { role: 'renter', name: 'Hana Signer', signed_at: '2026-11-13T23:08:28Z', method: 'drawn', drawing: 'esign/s1/signature-a.png', ip_address: '203.0.113.68',
  user_agent: 'Example Phone Browser', full_name: 'Hana Signer', place: { source: 'ip', city: 'Toronto', region: 'ON', country: 'CA' }, id_match: 'match', id_match_reason: 'Same shapes',
  collected_in_person_by: null, session: null };

function evidence(over: Partial<PackEvidence> = {}): PackEvidence {
  const sig = { title: 'Rental agreement RA-90001, signed', bucket: 'agreements', path: 'bookings/b1/agreement-RA-90001-signed.pdf', sha256: 'a'.repeat(64), mime: 'application/pdf' };
  return {
    pack: { id: 'p1', stripe_dispute_ref: 'du_test' },
    dispute: { amount_cents: 87000, reason: 'fraudulent', evidence_due_at: '2026-12-07T23:59:59Z', charge_id: 'ch_test', intent_id: null },
    booking: { id: 'b1', booking_number: 'CC-90001', agreement_number: 'RA-90001', status: 'returned', pickup_at: '2026-11-14T14:00:00Z', return_at: '2026-11-21T14:00:00Z',
      handed_over_at: '2026-11-14T14:10:00Z', checked_in_at: '2026-11-23T12:30:00Z', vehicle: { year: 2024, make: 'Example', model: 'Sedan', plate: 'TEST 001', vin: 'TESTVIN' }, total_cents: 87000, deposit_cents: 50000 },
    renter: { legal_name: 'Hana Signer', email: 'hana@example.test', mobile: '+14165550167', address: '67 Example Street, Toronto', postal_code: 'M5H 2N2', created_at: '2026-11-13T22:50:00Z' },
    documents: [{ id: 'd-sig', kind: 'rental_agreement', ...sig }, { id: 'd-rcpt', kind: 'receipt', title: 'Receipt CC-90001', bucket: 'documents', path: 'receipts/r1.pdf', sha256: 'b'.repeat(64), mime: 'application/pdf' }],
    licence: [{ kind: 'licence_front', status: 'approved', driver: 'Hana Signer', bucket: 'identity', path: 'lic-front.jpg', mime: 'image/jpeg', uploaded_at: '2026-11-13T22:56:42Z' },
      { kind: 'licence_back', status: 'approved', driver: 'Hana Signer', bucket: 'identity', path: 'lic-back.jpg', mime: 'image/jpeg', uploaded_at: '2026-11-13T22:56:59Z' },
      { kind: 'selfie', status: 'approved', driver: 'Hana Signer', bucket: 'identity', path: 'selfie.jpg', mime: 'image/jpeg', uploaded_at: '2026-11-13T22:57:37Z' }],
    reports: [{ kind: 'pickup', performed_at: '2026-11-14T14:00:00Z', completed_at: '2026-11-14T14:08:00Z', odometer_km: 12000, fuel_pct: 90, keys: 1, by: 'Staff Example', renter_signed_at: '2026-11-14T14:09:00Z', plate: 'TEST 001',
      damages: [], photos: [{ shot: 'front', bucket: 'photos', path: 'ph1.jpg', taken_at: '2026-11-14T14:01:00Z', latitude: 43.7, longitude: -79.3 }] }],
    payments: [{ purpose: 'booking_total', kind: 'charge', method: 'card', amount_cents: 87000, status: 'succeeded', card_brand: 'visa', card_last4: '0000', at: '2026-11-13T23:12:00Z', charge_id: 'ch_test' }],
    lines: [], messages: [{ at: '2026-11-13T23:17:00Z', channel: 'email', code: 'renter_agreement_signed', status: 'sent', to: 'h***@example.test' }],
    events: [{ at: '2026-11-13T23:12:30Z', kind: 'agreement_completed', note: null }],
    signing: { rental_agreement: [], amendments: [], versions: [] }, trips: { previous_completed: 1 }, variant: 'card',
    identity: [{ driver: 'Hana Signer', method: 'staff_review', status: 'verified', provider: null, face_match_score: null, verified_at: '2026-11-13T22:58:56Z', verified_by: 'Staff Example' }],
    history: { same_person: [{ booking_number: 'CC-90000', pickup_at: '2026-10-01T14:00:00Z', status: 'closed', disputed: false }], same_card: [] },
    staff_notes: [{ at: '2026-11-22T01:45:00Z', by: 'Staff Example', body: 'Customer says the charge is hers.' }],
    tracker_events: [],
    agreements: [{ kind: 'rental_agreement', number: 'RA-90001', status: 'completed', completed_at: '2026-11-13T23:12:30Z', document_sha256: 'c'.repeat(64), signed_document: { id: 'd-sig', ...sig }, companion_document: null,
      signers: [drawn, { ...drawn, role: 'carmacars', name: 'CarmaCars', method: 'automatic', drawing: null, ip_address: null, user_agent: null, place: null, id_match: null, full_name: 'Staff Example' }] },
      { kind: 'version', number: 'version 2', status: 'signed', completed_at: '2026-11-22T02:00:00Z', document_sha256: 'e'.repeat(64),
        signed_document: { id: 'd-v2', title: 'Signed rental agreement, version 2', bucket: 'agreements', path: 'bookings/b1/agreement-version-2-signed.pdf', sha256: 'f'.repeat(64), mime: 'application/pdf' }, companion_document: null, signers: [drawn] }],
    comms: { full: true, cut_at: null, more: false, items: [
      { kind: 'call', at: '2026-11-22T01:30:12Z', direction: 'in', outcome: 'answered', duration_seconds: 793, has_recording: true, summary: 'The customer confirms the charge.', transcript_text: 'them: Yeah.\nus: This charge is legitimate then?\nthem: Yeah.' },
      { kind: 'sms', at: '2026-11-22T02:00:00Z', direction: 'out', sender: 'Staff Example', body: 'The extension total is ready.', status: 'delivered' },
      { kind: 'portal', at: '2026-11-22T03:00:00Z', direction: 'in', sender: 'renter', body: 'May I keep it one more day?', status: 'received' },
      { kind: 'chat', at: '2026-11-13T22:40:00Z', direction: 'in', sender: 'renter', body: 'Is the Jetta free today?' },
      { kind: 'email', at: '2026-11-13T23:17:00Z', direction: 'out', subject: 'Your signed agreement', body: 'Attached.', status: 'sent' }] },
    activity: { sessions: [{ started_at: '2026-11-13T22:30:00Z', last_seen_at: '2026-11-13T23:20:00Z', city: 'Toronto', region: 'ON', country: 'CA', device: 'phone', via: 'web', referrer: null, landing_path: '/cars', page_views: 14, identified_by: 'request' }],
      events: [{ at: '2026-11-13T22:31:00Z', kind: 'car_view', path: '/cars/example' }, { at: '2026-11-13T23:10:00Z', kind: 'pay_viewed', path: '/pay' }], event_count: 2 },
    tracker: { trips: [{ started_at: '2026-11-15T10:00:00Z', ended_at: '2026-11-15T10:40:00Z', km: 31.5, max_speed_kmh: 96, start_lat: 43.7, start_lng: -79.3, end_lat: 43.8, end_lng: -79.2 }],
      points: [{ at: '2026-11-15T10:00:00Z', lat: 43.7, lng: -79.3, speed_kmh: 0 }, { at: '2026-11-15T10:40:00Z', lat: 43.8, lng: -79.2, speed_kmh: 0 }], point_count: 2 },
    invoice: { lines: [{ label: 'Daily rate', description: '7 days', quantity: 7, amount_cents: 70000, hst_cents: 9100, total_cents: 79100, stage: 'booking', paid: true }], totals: { subtotal_cents: 70000, hst_cents: 9100, total_cents: 79100 } },
    card_charge: 'ch_test',
    ...over
  };
}

async function files(bigPhotos = 0) {
  const map = new Map<string, Uint8Array>([
    ['agreements/bookings/b1/agreement-RA-90001-signed.pdf', await signedAgreementPdf(3)],
    ['agreements/bookings/b1/agreement-version-2-signed.pdf', await signedAgreementPdf(2)],
    ['agreements/esign/s1/signature-a.png', await drawing()],
    ['documents/receipts/r1.pdf', await signedAgreementPdf(1)],
    ['identity/lic-front.jpg', photo(320, 200)], ['identity/lic-back.jpg', photo(320, 200)], ['identity/selfie.jpg', photo(200, 240)], ['photos/ph1.jpg', photo(320, 240)]]);
  for (let i = 0; i < bigPhotos; i++) map.set(`photos/big${i}.jpg`, photo(1600, 1200));
  return { get: async (b: string, p: string) => map.get(`${b}/${p}`) ?? null, charge: { brand: 'visa', last4: '0000', funding: 'credit', country: 'CA', cvc: 'pass', line1: 'pass', postal: 'pass', three_ds: null, risk: 'normal', billing_name: 'Hana Signer', wallet: 'apple_pay' }, appUrl: 'https://example.test' };
}

test('an e-signed agreement: every signed version goes in as its signed PDF, each with a certificate page', async () => {
  const out = await renderDisputePack(evidence(), await files());
  const text = pdfText(out.bytes);
  for (const p of ['SIGNED-AGREEMENT-PAGE-1', 'SIGNED-AGREEMENT-PAGE-2', 'SIGNED-AGREEMENT-PAGE-3']) assert.ok(text.includes(p), `${p} missing`);
  assert.equal((text.match(/SIGNED-AGREEMENT-PAGE-2/g) ?? []).length, 2, 'version 2 and the original both carry their pages');
  assert.equal(out.contents.agreement_pages, 5);
  assert.match(text, /The signature Hana Signer drew/);
  assert.match(text, /drawn signature/);
  assert.match(text, /IP address: 203\.0\.113\.68; device: Example Phone Browser/);
  assert.match(text, /Place \(from the IP address\): Toronto, ON, CA/);
  assert.match(text, /Signature against the ID on file: looks similar/);
  assert.equal(out.sections.find((s) => s.key === 'agreement')?.status, 'included');
  assert.equal((await PDFDocument.load(out.bytes)).getPageCount() >= 10, true);
});

test('every evidence class is in the pack when its data exists, with a contents page first', async () => {
  const out = await renderDisputePack(evidence(), await files());
  const want = ['summary', 'letter', 'agreement', 'identity', 'card', 'invoice', 'reports', 'tracker', 'comms', 'notes', 'timeline', 'activity', 'history'];
  for (const k of want) assert.equal(out.sections.find((s) => s.key === k)?.status, 'included', `${k} not included`);
  const text = pdfText(out.bytes);
  const first = await pageText(out.bytes, 0);
  assert.match(first, /^Contents$/m, 'the contents come first');
  assert.match(first, /Signed rental agreement and certificate of each signature {2}\.{5} {2}page \d+/);
  for (const t of ['Portal message from the customer', 'This charge is legitimate then?', 'Is the Jetta free today?', 'The extension total is ready.', 'Your signed agreement', 'Wallet: apple_pay', 'CVC check: pass',
    'licence front (approved)', 'front 2026-11-14', 'Trip 2026-11-15', 'Daily rate', 'car view', 'CC-90000', 'Customer says the charge is hers.', 'reason: fraudulent'])
    assert.ok(text.includes(t), `"${t}" missing`);
  assert.deepEqual(out.notIncluded, []);
});

test('a class with no data is named on the contents page, never left out silently', async () => {
  const out = await renderDisputePack(evidence({ reports: [], tracker: { trips: [], points: [], point_count: 0 }, comms: { full: true, cut_at: null, more: false, items: [] }, messages: [], activity: { sessions: [], events: [], event_count: 0 } }), { ...(await files()), charge: null });
  for (const k of ['reports', 'tracker', 'comms', 'activity', 'card']) assert.equal(out.sections.find((s) => s.key === k)?.status, 'no data', k);
  assert.match(pdfText(out.bytes), /Not in this file: no completed check-in or check-out report on record/);
});

test('a signature with no drawing on record is "accepted by click"; missing facts are not recorded, not guessed', () => {
  const click: PackSigner = { ...drawn, method: 'click', drawing: null, ip_address: null, user_agent: null, place: null, id_match: null, full_name: null };
  const t = signerLines(click, { document: 'Rental agreement RA-1', sha256: null, verifyUrl: 'https://example.test/verify' }).map((l) => l.text).join('\n');
  assert.match(t, /accepted by click \(no drawn signature on record\)/);
  assert.doesNotMatch(t, /drawn signature\b(?! on record)/);
  assert.match(t, /IP address: not recorded; device: not recorded/);
  assert.match(t, /Place: not recorded/);
  assert.match(t, /no comparison on record/);
  // "drawn" without its image on record is not a drawn signature either
  assert.match(signerLines({ ...drawn, drawing: null }, { document: 'x', sha256: null, verifyUrl: 'v' })[1]!.text, /electronic acceptance \(click\)/);
});

test('under 4.5 MB: large photos are made smaller, and any photo that still does not fit is listed', async () => {
  const ev = evidence();
  ev.reports[0]!.photos = Array.from({ length: 24 }, (_, i) => ({ shot: `angle_${i}`, bucket: 'photos', path: `big${i}.jpg`, taken_at: '2026-11-14T14:01:00Z', latitude: 43.7, longitude: -79.3 }));
  const out = await renderWithinLimit(ev, await files(24));
  assert.ok(out.bytes.length <= PACK_LIMIT, `${out.bytes.length} bytes`);
  assert.equal(Number(out.contents.photos) + out.notIncluded.filter((t) => t.startsWith('Photo ')).length, 24, 'every photo is in the pack or listed');
  assert.ok(Number(out.contents.photos_shrunk) > 0);
  assert.ok(pdfText(out.bytes).includes('SIGNED-AGREEMENT-PAGE-3'), 'the signed agreement is kept first');
});
