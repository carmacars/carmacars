// REQ-1271: a price that changes after a first attempt gets a new payment key.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingIntentKey } from './intent-key.ts';

const f = { booking_id: 'b1', offer_approved_version: 2 };
test('the same amount keeps the same key (two presses, one payment)', () => {
  assert.equal(bookingIntentKey(f, 128480), bookingIntentKey({ ...f }, 128480));
});
test('a changed amount (promo code, staff edit) is a new key', () => {
  assert.notEqual(bookingIntentKey(f, 128480), bookingIntentKey(f, 118480));
});
test('a debit fee and a gift card stay in the key', () => {
  assert.notEqual(bookingIntentKey(f, 1000), bookingIntentKey({ ...f, pay_choice: 'debit', card_fee_cents: 600 }, 1000));
  assert.notEqual(bookingIntentKey(f, 1000), bookingIntentKey({ ...f, gift_applied_cents: 500 }, 1000));
});
