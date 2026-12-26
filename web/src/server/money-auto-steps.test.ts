// REQ-1446: what Airwallex is sent for a checklist e-Transfer: the exact amount, once per request id, never a guessed address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { interacBeneficiary, interacTransfer, outcomeOfTransfer, type AutoClaim } from './money-auto-steps.ts';

const c: AutoClaim = { ok: true, send_id: 's', kind: 'deposit', rail: 'interac', booking_id: 'b', booking_number: 'CC-1', amount_cents: 30576, request_id: 'cc_mauto_x', destination: 'a@b.ca', name: 'Pat Doe Smith', answer: 'CC11234', address: {}, server_actions: [] };

test('REQ-1446: the transfer is the exact amount under the claim\'s own request id', () => {
  const t = interacTransfer(c, 'ben');
  assert.equal(t.transfer_amount, '305.76');
  assert.equal(t.request_id, 'cc_mauto_x');
  assert.throws(() => interacTransfer({ ...c, amount_cents: 0 }, 'ben'));
});

test('REQ-1446: no e-Transfer without an email and a security answer', () => {
  assert.ok(interacBeneficiary(c));
  assert.throws(() => interacBeneficiary({ ...c, destination: 'none' }));
  assert.throws(() => interacBeneficiary({ ...c, answer: 'a b' }));
});

test('REQ-1446: only PAID counts as arrived', () => {
  assert.equal(outcomeOfTransfer('PAID'), 'done');
  assert.equal(outcomeOfTransfer('SENT'), 'sent');
  assert.equal(outcomeOfTransfer('FAILED'), 'failed');
});
