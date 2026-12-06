import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faxCover, FAX_SENDER, FREE_FAX_SITE } from './fax-helper.ts';

test('REQ-694: the hand-sent fax names Blind Spot and the invoice, never CarmaCars', () => {
  const c = faxCover({ kind: 'invoice', invoiceNumber: 'INS-5007', version: 2, claim: 'C-77' });
  assert.equal(c, 'Blind Spot Car Rental: invoice INS-5007, version 2, claim C-77. Please see the attached PDF.');
  assert.equal(faxCover({ kind: 'estimate', invoiceNumber: 'INS-1', version: 1, claim: null }), 'Blind Spot Car Rental: estimate INS-1, version 1. Please see the attached PDF.');
  assert.ok(!/carmacars/i.test(c + FAX_SENDER));
  assert.ok(FREE_FAX_SITE.url.startsWith('https://'));
});
