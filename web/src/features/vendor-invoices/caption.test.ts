import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionAmounts, readAmounts } from './caption.ts';
import { botReply } from './reply.ts';

test('REQ-1018: a caption gives the total and the HST, never a plate or a year', () => {
  assert.deepEqual(captionAmounts('214.50 hst 24.68 DJXR901 brakes 2021 Tucson'), { amount_cents: 18982, hst_cents: 2468 });
  assert.deepEqual(captionAmounts('$1,234.00 tires'), { amount_cents: 123400, hst_cents: 0 });
  assert.deepEqual(captionAmounts('DJXR901 brakes 2021'), { amount_cents: null, hst_cents: 0 });
});
test('REQ-1018: the invoice text gives the TOTAL line, not the subtotal', () => {
  assert.deepEqual(readAmounts('Brake pads 150.00\nSUBTOTAL 150.00\nHST 13% 19.50\nTOTAL 169.50'), { amount_cents: 15000, hst_cents: 1950 });
  assert.deepEqual(readAmounts('no amounts here'), { amount_cents: null, hst_cents: 0 });
});
test('REQ-1018: the bot tells staff the owner charge is a draft and never names a sent invoice', () => {
  const base = { vehicle_name: '2021 Hyundai Tucson', plate: 'DJXR901', amount_cents: 18982, hst_cents: 2468, note: null, candidates: [] };
  assert.equal(botReply({ ...base, status: 'filed', charge_owner: true, charge_cents: 21829, charge_hst_cents: 2838, markup_bps: 1500, owner_invoice_number: 'INV-1200' }),
    'Filed: $214.50 on the 2021 Hyundai Tucson (DJXR901). Owner charge $218.29 + HST $28.38 (15% markup) on draft INV-1200. Nothing was sent to the owner.');
  assert.match(botReply({ ...base, status: 'review', amount_cents: null, charge_owner: false, charge_cents: null, charge_hst_cents: null, markup_bps: null, owner_invoice_number: null }), /^Saved for review/);
});
