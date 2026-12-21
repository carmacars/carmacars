import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { depositChip } from './deposit-words.ts';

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
