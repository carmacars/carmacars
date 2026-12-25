import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialHref, nextStep, type StepFacts, diffVersions, lineAmount, mergeParsed, parseClaimText, readDate, rentalDays, totals, type Snapshot } from './model.ts';

const EMAIL = `From: Pat Example <pat.adjuster@definity.example.test>
Subject: Rental authorization, Claim # 000-00-313318

Hi team,
Please set up a replacement vehicle for our insured.
Insured: Dana Example
Phone: (416) 555-0199
Start date: Nov 3, 2026
End date: 11/20/2026
We have authorized 17 days at $65.00 per day.

Regards,
Pat Example
Claims Adjuster
519-555-0163`;

test('reads an adjuster email: claim, renter, adjuster, insurer, dates, days and rate', () => {
  const p = parseClaimText(EMAIL, ['Definity', 'Intact'], 2026);
  assert.equal(p.claim_number, '000-00-313318');
  assert.equal(p.renter_name, 'Dana Example');
  assert.equal(p.renter_phone, '4165550199');
  assert.equal(p.adjuster_name, 'Pat Example');
  assert.equal(p.adjuster_email, 'pat.adjuster@definity.example.test');
  assert.equal(p.adjuster_phone, '5195550163');
  assert.equal(p.insurer_name, 'Definity');
  assert.equal(p.pickup_date, '2026-11-03');
  assert.equal(p.return_date, '2026-11-20');
  assert.equal(p.authorized_days, 17);
  assert.equal(p.daily_rate_cents, 6500);
});

test('never invents what the text does not say', () => {
  assert.deepEqual(parseClaimText('Please call me back about the car.'), {});
});

test('a labelled vehicle and plate are read', () => {
  const p = parseClaimText('Vehicle: 2024 Toyota Corolla LE\nPlate: CDEF 123\nClaimant: Lee Example');
  assert.deepEqual([p.car_year, p.car_make, p.car_model, p.car_plate, p.renter_name], [2024, 'Toyota', 'Corolla LE', 'CDEF123', 'Lee Example']);
});

test('REQ-1302: one line with the name, email and phone, and an insured named in a sentence', () => {
  const p = parseClaimText('Please set up a rental for our insured Dana Example (416-555-0133).\nAdjuster: Pat Example, pat@insurer.example.test, 905-555-0170 ext 22');
  assert.deepEqual([p.renter_name, p.renter_phone, p.adjuster_name, p.adjuster_email, p.adjuster_phone], ['Dana Example', '4165550133', 'Pat Example', 'pat@insurer.example.test', '9055550170 ext 22']);
  assert.equal(parseClaimText('Insured: Example, Dana').renter_name, 'Example, Dana');
});

test('dates in the forms insurers write them', () => {
  assert.equal(readDate('2026-11-3'), '2026-11-03');
  assert.equal(readDate('3 November 2026'), '2026-11-03');
  assert.equal(readDate('Dec 1st', 2026), '2026-12-01');
  assert.equal(readDate('soon'), undefined);
});

test('the AI fills only what the rules left empty, and only well-formed values', () => {
  const m = mergeParsed({ claim_number: 'A-1234' }, { claim_number: 'X-9999', renter_name: 'Ana Example', renter_email: 'not an email', pickup_date: '2026-13', authorized_days: 12, daily_rate_cents: -5 });
  assert.deepEqual(m, { claim_number: 'A-1234', renter_name: 'Ana Example', authorized_days: 12 });
});

test('line amounts and totals: quantity times rate, HST on taxable lines only unless typed', () => {
  assert.equal(lineAmount({ quantity: 3, rate_cents: 6500 }), 19500);
  assert.equal(lineAmount({ quantity: 3, rate_cents: 6500, amount_cents: 100 }), 100);
  const lines = [{ description: 'Rental', quantity: 10, rate_cents: 6500, amount_cents: 65000 }, { description: 'Winter tire fee', amount_cents: 5000 }, { description: 'Admin', amount_cents: 1000, taxable: false }];
  assert.deepEqual(totals(lines, 1300), { amount_cents: 71000, hst_cents: 9100, total_cents: 80100 });
  assert.deepEqual(totals(lines, 1300, 0), { amount_cents: 71000, hst_cents: 0, total_cents: 71000 });
});

test('days count a started day', () => {
  assert.equal(rentalDays('2026-11-01T15:00:00Z', '2026-11-04T15:00:00Z'), 3);
  assert.equal(rentalDays('2026-11-01T15:00:00Z', '2026-11-04T16:00:00Z'), 4);
});

test('a new version lists what changed and nothing else', () => {
  const a: Snapshot = { lines: [{ description: 'Rental', quantity: 10, rate_cents: 6500, amount_cents: 65000 }], amount_cents: 65000, hst_cents: 8450, total_cents: 73450, period_start: '2026-11-01', period_end: '2026-11-11', notes: null };
  const b: Snapshot = { ...a, lines: [{ description: 'Rental', quantity: 14, rate_cents: 6500, amount_cents: 91000 }, { description: 'Winter tire fee', amount_cents: 5000 }],
    amount_cents: 96000, hst_cents: 12480, total_cents: 108480, period_end: '2026-11-15' };
  const d = diffVersions(a, b);
  assert.deepEqual(d.map((r) => r.label), ['Line: Rental', 'Line: Winter tire fee', 'Before HST', 'HST', 'Total', 'Rental period']);
  assert.equal(d[0]!.after, '14 x $65.00 = $910.00');
  assert.equal(d[1]!.before, 'none');
  assert.deepEqual(diffVersions(a, a), []);
  assert.deepEqual(diffVersions(null, a), []);
});

// REQ-975 (6568): authorized vs entered, the CSV and the PDF of the report
test('REQ-975: entered above authorized warns on each figure that is above; the CSV ties each line to its booking', async () => {
  const { aboveWarning, compareRows, rateReportCsv, rateReportFileName } = await import('./rates.ts');
  const { rateReportPdf } = await import('./rates-pdf.ts');
  const c = { authorized: { daily_rate_cents: 6000, days: 10, total_cents: 60000, authorized_on: '2026-12-01', reference: 'AUTH-1', kind: 'initial' as const, recorded_at: null, unrecorded: false },
    entered: { daily_rate_cents: 6500, days: 10, total_cents: 65000, source: 'draft' as const, invoice_number: 'INS-1', invoice_status: 'draft' },
    last_sent: null, paid_cents: 0, difference: { daily_rate_cents: 500, days: 0, total_cents: 5000, above_authorized: true }, history: [] };
  const [rate, days, total] = compareRows(c);
  assert.deepEqual([rate.gap, rate.above, days.gap, days.above, total.gap], ['+$5.00', true, 'none', false, '+$50.00']);
  assert.match(aboveWarning(c) ?? '', /daily rate \+\$5\.00, total \+\$50\.00/);
  assert.equal(aboveWarning({ ...c, difference: { daily_rate_cents: -500, days: 0, total_cents: -5000, above_authorized: false } }), null);
  const report = { rows: [{ booking_number: 'CC-1', claim_number: '=HYPERLINK("x")', insurer: 'Example Mutual', pickup_at: '2026-12-01T15:00:00Z', return_at: '2026-12-11T15:00:00Z',
    booking_status: 'on_rent', authorized: c.authorized, entered: c.entered, last_sent: null, paid_cents: 0, difference: { ...c.difference, days: -1, total_cents: -100 }, authorizations: 2 }],
    count: 1, from: null, to: null, today: '2026-12-12', insurer: null, above_count: 1, authorized_cents: 60000, entered_cents: 65000, paid_cents: 0 };
  const [head, line] = rateReportCsv(report).split('\r\n');
  assert.match(head ?? '', /^Booking,Insurer,Claim/);
  assert.match(line ?? '', /^CC-1,Example Mutual,"'=HYPERLINK\(""x""\)",2026-12-01,2026-12-11,on rent,60.00,10,600.00,2026-12-01,AUTH-1,2,65.00,10,650.00/);
  assert.match(line ?? '', /,5.00,-1,-1.00,yes$/);
  assert.equal(rateReportFileName('2026-12-12', 'pdf'), 'insurer-authorized-vs-billed-2026-12-12.pdf');
  const pdf = await rateReportPdf(report);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), '%PDF-');
});

test('REQ-1302: the next step of a rental, the most urgent first, and none when it is settled', () => {
  const f: StepFacts = { now: Date.parse('2026-11-20T15:00:00Z'), booking: 'on_rent', return_at: '2026-11-22T15:00:00Z', claim_number: 'C-1', invoice_email: 'a@example.test', bounced: false, invoice: null, cheque_mailed: false };
  const inv = { status: 'sent', balance_cents: 98875, aging_days: 3, negotiating: false };
  assert.equal(nextStep(f), null);
  assert.equal(nextStep({ ...f, return_at: '2026-11-19T15:00:00Z', invoice: { ...inv, status: 'paid' } })?.tab, 'rental');
  assert.match(nextStep({ ...f, claim_number: null })!.text, /claim number/);
  assert.match(nextStep({ ...f, invoice_email: null })!.text, /adjuster's email/);
  assert.deepEqual([nextStep({ ...f, booking: 'returned' })!.tab, nextStep({ ...f, booking: 'returned' })!.urgent], ['invoice', true]);
  assert.equal(nextStep({ ...f, booking: 'returned', invoice: inv }), null);
  assert.match(nextStep({ ...f, booking: 'returned', invoice: { ...inv, aging_days: 41 } })!.text, /\$988\.75 owed for 41 days/);
  assert.match(nextStep({ ...f, booking: 'returned', invoice: inv, bounced: true })!.text, /bounced/);
  assert.match(nextStep({ ...f, booking: 'returned', invoice: inv, cheque_mailed: true })!.text, /cheque/);
  assert.equal(nextStep({ ...f, booking: 'completed', invoice: { ...inv, status: 'paid' } }), null);
});

test('REQ-1302: a phone number dials with its extension', () => {
  assert.equal(dialHref('905-555-0170 ext 22'), 'tel:+19055550170,22');
  assert.equal(dialHref('+1 (416) 555-0133'), 'tel:+14165550133');
  assert.equal(dialHref('call the desk'), null);
});
