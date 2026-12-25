import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessCategory, mergeReads, normalizeReceipt } from './receipt-read.ts';
import { bestText, fillRead, normalizeQuote, priceText, quoteAccepted, quoteFields, quotePayload, readAnswer, readQuote, startVals, type FormCtx } from '../sourcing/quote.ts';

const CARS = [{ id: 'c1', name: '2021 Toyota RAV4', plate: 'CCAB123', vin: '2T3W1RFV5MW000001' }, { id: 'c2', name: '2019 Honda Civic', plate: 'TXYZ789', vin: null }];
const CATS = ['maint_oil', 'maint_tires', 'maint_tire_service', 'maint_service', 'field_fuel', 'field_cleaning', 'field_parking', 'field_parts', 'other'];
const ctx = { cars: CARS, categories: CATS, today: '2026-11-27' };

test('a receipt read: amount before tax, the tax, the date, the vendor, the category and the car by its plate', () => {
  const r = normalizeReceipt({ vendor: 'Quick Lube Ltd', date: '2026-11-23', subtotal: 85, tax: 11.05, total: 96.05, what: 'Synthetic oil change', plate: 'ccab 123', confidence: 92 }, ctx);
  assert.deepEqual([r.amount_cents, r.hst_cents, r.expense_on, r.vendor, r.category, r.vehicle_id, r.problems], [8500, 1105, '2026-11-23', 'Quick Lube Ltd', 'maint_oil', 'c1', []]);
  assert.equal(r.confidence, 92);
});

test('what is missing is worked out from the rest, and said', () => {
  const a = normalizeReceipt({ total: '$56.50', tax: '6.50', date: 'Nov 20, 2026', vendor: 'Esso' }, ctx);
  assert.deepEqual([a.amount_cents, a.hst_cents, a.expense_on, a.category], [5000, 650, '2026-11-20', 'field_fuel']);
  const b = normalizeReceipt({ total: 20, vendor: 'Spotless Car Wash' }, ctx);
  assert.deepEqual([b.amount_cents, b.hst_cents, b.expense_on, b.category], [2000, null, '2026-11-27', 'field_cleaning']);
  assert.match(b.problems.join(' | '), /No tax was read.*No date was read/);
  assert.ok(b.confidence < 50);
});

test('nothing made up: a date ahead, amounts that do not add up, a tax above the amount, no car', () => {
  const r = normalizeReceipt({ total: 100, subtotal: 80, tax: 13, date: '2027-01-05', vin: '2T3W1RFV5MW000009' }, ctx);
  assert.equal(r.expense_on, '2026-11-27');
  assert.match(r.problems.join(' | '), /ahead of today/);
  assert.match(r.problems.join(' | '), /add up to 93\.00, the total says 100\.00/);
  assert.equal(r.vehicle_id, null);
  assert.equal(normalizeReceipt({ subtotal: 10, tax: 50 }, ctx).hst_cents, null);
  assert.equal(normalizeReceipt(null, ctx).amount_cents, null);
});

test('the car by its VIN on a repair invoice; the category from the words, only an allowed one', () => {
  assert.equal(normalizeReceipt({ total: 450, tax: 51.77, what: 'Front brake pads and rotors', vin: '2T3W1RFV5MW000001' }, ctx).vehicle_id, 'c1');
  assert.equal(guessCategory('Front brake pads', [...CATS, 'maint_brakes']), 'maint_brakes');
  assert.equal(guessCategory('Brake repair labour', CATS), 'maint_service', 'a category not offered falls to the next that fits');
  assert.equal(guessCategory('Winter tires install and balance', CATS), 'maint_tire_service');
  assert.equal(guessCategory('Green P parking', CATS), 'field_parking');
  assert.equal(guessCategory('Office chair', CATS), null);
});

test('several photos of one expense: the amounts from the clearest read, the other fields from any', () => {
  const a = normalizeReceipt({ vendor: 'Tire Town', what: 'tires', confidence: 40 }, ctx);
  const b = normalizeReceipt({ total: 904, tax: 104, date: '2026-11-21', plate: 'TXYZ789', confidence: 88 }, ctx);
  const m = mergeReads([a, b])!;
  assert.deepEqual([m.amount_cents, m.hst_cents, m.vendor, m.category, m.vehicle_id, m.expense_on], [80000, 10400, 'Tire Town', 'maint_tires', 'c2', '2026-11-21']);
  assert.equal(mergeReads([]), null);
});

// REQ-1340 (7555): a supplier's quote, read by features/sourcing/quote.ts (here: the unit test file budget is full)
const quoteCtx = { today: '2026-12-24', suppliers: [{ name: 'Example Lamp Factory' }] };

test('REQ-1340: a supplier email is read by plain code, with the EXW price and not the freight, the sample or our own question', () => {
  const r = readQuote(`Dear friend,
Quotation date: 2026-12-10
EXW price: USD 1.255/pc, MOQ: 1,000 pcs
FOB Ningbo price: USD 1.40/pc
Lead time: 15-20 working days after deposit.
Shipping by sea to Toronto is USD 320.
Sample fee USD 30.
We accept T/T and Alipay. Sorry, we do not accept credit card.
Example Lamp Factory
On Mon, Dec 7, 2026 buyer wrote:
> Can you do USD 0.80? Do you accept PayPal?`, quoteCtx);
  assert.deepEqual([r.unit_price, r.currency, r.price_terms, r.moq, r.lead_time, r.quoted_on, r.supplier], [1.255, 'USD', 'exw', 1000, '15-20 working days', '2026-12-10', 'Example Lamp Factory']);
  assert.deepEqual([r.alipay, r.credit_card, r.other_payment, r.shipping], ['yes', 'no', 'T/T', 'Shipping by sea to Toronto is USD 320.']);
  assert.deepEqual(r.problems, []);
  assert.ok(quoteAccepted(r));
});

test('REQ-1340: nothing is guessed: "$" names no currency, several prices are not one, a missing field stays empty', () => {
  const a = readQuote('Our best price is $2.10 per piece.', quoteCtx);
  assert.deepEqual([a.unit_price, a.currency, a.price_terms, a.moq, a.alipay], [2.1, null, null, null, null]);
  assert.match(a.problems.join(' '), /currency is not named.*does not say EXW/);
  assert.equal(quoteAccepted(a), false);
  const b = readQuote('EXW US$1.20/pc for 500 pcs\nEXW US$1.05/pc for 2000 pcs', quoteCtx);
  assert.equal(b.unit_price, null);
  assert.match(b.problems[0]!, /Several prices: 1\.2, 1\.05/);
  const c = readQuote('Hello, do you accept Alipay? We will quote tomorrow.', quoteCtx);
  assert.deepEqual([c.unit_price, c.alipay], [null, null]);
  assert.match(c.problems[0]!, /No unit price/);
});

test('REQ-1340: the vision answer is checked the same way, and OCR text goes through plain code', () => {
  const r = normalizeQuote({ supplier: 'Sample Co., Ltd', date: '2099-01-01', currency: '$', unit_prices: ['0.0450'], terms: 'EXW Shenzhen', moq: '5,000 pcs', credit_card: true }, quoteCtx);
  assert.deepEqual([r.unit_price, r.currency, r.price_terms, r.moq, r.quoted_on, r.credit_card, r.alipay], [0.045, null, 'exw', 5000, null, 'yes', null]);
  assert.equal(readAnswer({ ocr_text: 'EXW 3.50 USD each' }, quoteCtx).unit_price, 3.5);
  assert.equal(priceText({ unit_price: 0.045, currency: 'USD' }), 'USD 0.045');
});

test('REQ-1340: a read fills only what the person has not typed; an answered field is no longer marked as asked', () => {
  const c: FormCtx = { items: [], suppliers: [{ id: 's1', name: 'Example Lamp Factory', platform: 'alibaba', alipay: 'no_answer', credit_card: 'yes', other_payment: null }] };
  const v = fillRead({ ...startVals(null, 'i1'), unit_price: '9' }, readQuote('Example Lamp Factory\nEXW USD 1.10 per piece', quoteCtx), c, new Set(['unit_price']));
  assert.deepEqual([v.unit_price, v.currency, v.supplier_id, v.alipay, v.credit_card], ['9', 'USD', 's1', 'no_answer', 'yes']);
  assert.deepEqual(quotePayload({ item_id: 'i1', supplier_id: 'new', supplier: 'X', unit_price: 9 }, ['unit_price', 'moq'], v), { item_id: 'i1', supplier: 'X', unit_price: 9, asked: ['moq'] });
  // an unanswered product, supplier or platform shows "Choose", never the first one on the list
  const open = { ...startVals(null, null), supplier_id: 'new' };
  assert.deepEqual(quoteFields(open, c).filter((f) => f.options?.[0]?.[0] === '').map((f) => f.name), ['item_id', 'platform']);
});

test('REQ-1340: a decimal comma is a decimal; an amount that could be read two ways is left empty with a note', () => {
  const p = (line: string) => { const r = readQuote(line, quoteCtx); return [r.unit_price, r.moq]; };
  assert.deepEqual(p('EXW EUR 1,50/pc, MOQ 1.000 pcs'), [1.5, 1000]);
  assert.deepEqual(p('EXW price 1.234,50 EUR per set'), [1234.5, null]);
  assert.deepEqual(p('EXW USD 1,234.50 per set, MOQ: 5,000 pcs'), [1234.5, 5000]);
  assert.deepEqual(p('EXW USD 1,234 per set'), [1234, null]);
  assert.deepEqual(p('EXW EUR 0,125/pc'), [0.125, null]);
  // the freight shows that this supplier writes decimals with a comma: 1,255 is not certain
  const two = readQuote('EXW EUR 1,255 per piece\nShipping EUR 80,50', quoteCtx);
  assert.equal(two.unit_price, null);
  assert.match(two.problems[0]!, /read two ways/);
  assert.equal(quoteAccepted(two), false);
  assert.equal(normalizeQuote({ unit_prices: ['1,50'], currency: 'EUR', moq: '1.000 pcs' }, quoteCtx).unit_price, 1.5);
  assert.equal(normalizeQuote({ unit_prices: ['1.234,50 EUR'], moq: '1.000 pcs' }, quoteCtx).moq, 1000);
  assert.match(normalizeQuote({ unit_prices: ['12.34.5'] }, quoteCtx).problems[0]!, /read two ways/);
});

test('REQ-1340: the mark of the lowest quote says the MOQ when it could not be compared', () => {
  assert.equal(bestText({ moq: 500 }, 500), 'Lowest quote');
  assert.equal(bestText({ moq: 5000 }, null), 'Lowest quote, MOQ 5,000');
  assert.equal(bestText({ moq: null }, 500), 'Lowest quote, MOQ not known');
});
