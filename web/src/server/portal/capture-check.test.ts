// r47: a capture clash is re-checked before a capture_failed To do.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountRefusal, IDEMPOTENCY_CLASH, recheckCapture, recheckDelays } from './capture-check.ts';
import { bookingIntentKey, payRefusal } from './intent-key.ts';

const CLASH = 'There is currently another in-progress request using this Idempotent Key (that probably means you submitted twice, and the other request is still going through): capture:pi_x.';
const noSleep = async () => undefined;

test('the clash is known; a refusal is not', () => {
  assert.ok(IDEMPOTENCY_CLASH.test(CLASH));
  assert.ok(!IDEMPOTENCY_CLASH.test('Your card was declined.'));
  assert.equal(recheckDelays(CLASH).length, 4);
  assert.deepEqual(recheckDelays('Your card was declined.'), [0, 700, 1500]);
});
test('a clash whose other request captured: no failure', async () => {
  const seq = ['requires_capture', 'requires_capture', 'succeeded'];
  let n = 0;
  assert.equal(await recheckCapture(CLASH, async () => ({ status: seq[n++] ?? 'succeeded' }), noSleep), 'captured');
  assert.equal(n, 3);
});
test('a refusal, a cancelled intent, or still not captured after the waits: a failure', async () => {
  assert.equal(await recheckCapture('Your card was declined.', async () => ({ status: 'requires_capture' }), noSleep), 'failed');
  assert.equal(await recheckCapture(CLASH, async () => ({ status: 'canceled' }), noSleep), 'failed');
  assert.equal(await recheckCapture(CLASH, async () => ({ status: 'requires_capture' }), noSleep), 'failed');
  assert.equal(await recheckCapture(CLASH, async () => { throw new Error('network'); }, noSleep), 'failed');
  let reads = 0;
  assert.equal(await recheckCapture('timeout', async () => { reads++; throw new Error('network'); }, noSleep), 'failed');
  assert.equal(reads, 7, 'Stripe unreachable: the three quick reads, then four more with longer waits, before a failure');
});
test('REQ-651: the capture call errors but Stripe shows the payment taken: captured, never failed', async () => {
  assert.equal(await recheckCapture('Request timed out', async () => ({ status: 'succeeded' }), noSleep), 'captured');
  const seq: Array<() => Promise<{ status: string }>> = [async () => { throw new Error('network'); }, async () => { throw new Error('network'); }, async () => ({ status: 'succeeded' })];
  let n = 0;
  assert.equal(await recheckCapture('Request timed out', () => seq[n++]!(), noSleep), 'captured');
  assert.equal(n, 3);
  const states = ['processing', 'processing', 'succeeded'];
  let k = 0;
  assert.equal(await recheckCapture('Request timed out', async () => ({ status: states[k++] ?? 'succeeded' }), noSleep), 'captured', 'still processing after a timeout: read again');
});

test('REQ-651: a read that fails once is read again: the capture error with a succeeded intent stays paid', async () => {
  let n = 0;
  assert.equal(await recheckCapture('boom', async () => { n += 1; if (n === 1) throw new Error('network'); return { status: 'succeeded' }; }, noSleep), 'captured');
  assert.equal(n, 2);
});

// REQ-1271: a price that changes after a first attempt gets a new payment key.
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

test('REQ-1271: a payment that cannot start is logged with the processor\'s own reason, long numbers masked', () => {
  const e = Object.assign(new Error('The request_id 1234567890 was used'), { status: 400, code: 'duplicate_request' });
  assert.equal(payRefusal(e), 'pay refused: 400 duplicate_request: The request_id *** was used');
});

test('REQ-1475: a confirmed booking is never told the amount changed; a revised price is a changed offer', () => {
  const at = (status: string, cents: number, version = 2, due = 50_000) => amountRefusal({ status, current_offer_version: 2 }, { cents, version }, due);
  assert.equal(at('pending_payment', 40_000), 'amount_mismatch');
  assert.equal(at('pending_payment', 50_000), null);
  // a $100 gift card, used by the confirmation: the card amount reads $500 again
  assert.equal(at('confirmed', 40_000), null);
  // staff revised the price while the card form was open: never "someone else confirmed this car"
  assert.equal(at('offered', 40_000, 1), 'offer_changed');
  assert.equal(at('offered', 50_000, 1), 'offer_changed');
  assert.equal(at('cancelled', 50_000), null);
});
