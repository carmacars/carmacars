import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { depositChip, newHoldCents, placedHold } from './deposit-words.ts';

// REQ-654: every booking says whether a deposit hold is taken, in one chip beside the status
test('REQ-654: held, not held, waived and failed each have their chip', () => {
  assert.equal(depositChip('confirmed', 50000, { status: 'held', method: 'card_hold', amount_cents: 50000 })?.text, 'Deposit held $500 on the card');
  assert.equal(depositChip('confirmed', 50000, null)?.text, 'No deposit hold yet');
  assert.equal(depositChip('confirmed', 50000, null, true)?.text, 'Deposit waived');
  assert.equal(depositChip('confirmed', 50000, { status: 'failed' })?.tone, 'failed');
  assert.equal(depositChip('cancelled', 50000, null), null);
});

test('REQ-654: the chip is in the booking page title for every role (no role test around it)', () => {
  const page = readFileSync(new URL('../booking-page/BookingPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /\{depChip && <> <Badge s=\{depChip\.tone\}><span data-testid="deposit-chip">/);
});

test('REQ-946: the new hold the person confirms: only a hold in place, and a debit card\'s own amount', () => {
  const m = { deposit: { method: 'card_hold', status: 'held', amount_cents: 50000 }, hold_card: { brand: 'visa', last4: '4242', debit: false }, debit_deposit: { cents: 100000, multiplier: 2, set_by_staff: false } };
  assert.equal(newHoldCents(70000, placedHold(m)!), 70000);
  assert.equal(newHoldCents(70000, placedHold({ ...m, hold_card: { ...m.hold_card, debit: true } })!), 140000);
  assert.equal(newHoldCents(70000, placedHold({ ...m, hold_card: { ...m.hold_card, debit: true }, debit_deposit: { ...m.debit_deposit, cents: 90000, set_by_staff: true } })!), 90000);
  assert.equal(placedHold({ ...m, hold_card: null })!.card, null, 'no saved card');
  for (const d of [{ method: 'offline', status: 'held' }, { method: 'charged', status: 'captured' }, { method: 'card_hold', status: 'captured' }]) assert.equal(placedHold({ ...m, deposit: { ...d, amount_cents: 50000 } }), null, 'a collected deposit is never replaced');
});
