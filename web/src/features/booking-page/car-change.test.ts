import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carChangePayload, carLabel, previewLine, typedRental } from './car-change.ts';

const P = { old_total_cents: 50000, total_cents: 42000, difference_cents: -8000, refund_cents: 8000, open_cents: 0 };

test('REQ-293: keep the same price sends price keep and no rental charge', () => {
  assert.deepEqual(carChangePayload({ booking: 'b1', vehicle: 'v2', price: 'keep', rental: '123', reason: ' Engine light ' }),
    { booking: 'b1', vehicle: 'v2', price: 'keep', reason: 'Engine light' });
});

test('REQ-293: adjust sends the typed rental charge in cents, or nothing for the rate sheet', () => {
  assert.equal(carChangePayload({ booking: 'b1', vehicle: 'v2', price: 'adjust', rental: '$1,234.50', reason: 'x' }).rental_charge_cents, 123450);
  assert.equal('rental_charge_cents' in carChangePayload({ booking: 'b1', vehicle: 'v2', price: 'adjust', rental: '', reason: 'x' }), false);
  assert.ok(Number.isNaN(typedRental('abc')));
});

test('REQ-293: the preview says the total, and that a refund only goes to To do', () => {
  assert.equal(previewLine(P, 'keep'), 'Same price: the total stays $500.00.');
  assert.match(previewLine(P, 'adjust'), /^New total \$420\.00 \(-\$80\.00, was \$500\.00\)\. \$80\.00 back to the renter goes to To do for approval; nothing is refunded by itself\.$/);
  assert.match(previewLine({ ...P, total_cents: 55000, difference_cents: 5000, refund_cents: 0 }, 'adjust'), /\$50\.00 more is left open/);
});

test('a car in the list shows its rate sheet total and the difference', () => {
  assert.equal(carLabel({ vehicle_id: 'v', name: '2022 Kia Forte', plate: 'ABCD 123', total_cents: 42000, difference_cents: -8000 }),
    '2022 Kia Forte, ABCD 123: its rate sheet $420.00 (-$80.00)');
});
