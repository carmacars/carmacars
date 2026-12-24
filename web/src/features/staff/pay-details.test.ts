// Pay details (release 33): the form's checks.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPayDetails, needsBankAccount, payeeState } from './pay-details.ts';

test('a bank account needs the bank and the number', () => {
  assert.deepEqual(Object.keys(checkPayDetails({ method: 'bank_transfer', account_holder: 'Ana Example' })).sort(), ['account_no', 'bank_name']);
  assert.deepEqual(checkPayDetails({ method: 'bank_transfer', account_holder: 'Ana Example', bank_name: 'BDO', account_no: '0012 3456 7890' }), {});
  assert.ok(checkPayDetails({ method: 'bank_transfer', account_holder: 'Ana Example', institution_no: '12', account_no: '1234567' }).institution_no);
});

test('GCash takes a mobile number; PayPal, Wise and e-Transfer an email; OnlineJobs nothing more', () => {
  assert.deepEqual(checkPayDetails({ method: 'gcash', account_holder: 'Ana Example', account_no: '0917 123 4567' }), {});
  assert.ok(checkPayDetails({ method: 'gcash', account_holder: 'Ana Example', account_no: '12345' }).account_no);
  assert.ok(checkPayDetails({ method: 'paypal', account_holder: 'Ana Example', email: 'nope' }).email);
  assert.deepEqual(checkPayDetails({ method: 'wise', account_holder: 'Ana Example', email: 'ana@example.test' }), {});
  assert.deepEqual(checkPayDetails({ method: 'onlinejobs', account_holder: 'Ana Example' }), {});
});

test('REQ-1080: staff in Canada without a bank account are asked for one, e-Transfer included', () => {
  const at = '2026-12-12T10:00:00-05:00';
  const with_ = (method: 'bank_transfer' | 'e_transfer') => ({ current: { id: 'x', method, shown: '1234', account_holder: 'Ana', verified: false, at }, methods: [] });
  assert.equal(needsBankAccount({ current: null, methods: [] }, true), true);
  assert.equal(needsBankAccount(with_('e_transfer'), true), true);
  assert.equal(needsBankAccount(with_('bank_transfer'), true), false);
  assert.equal(needsBankAccount({ current: null, methods: [] }, false), false);
  // REQ-1272 (7419): an account without its institution or transit number is asked for again, also with no home address on file
  assert.equal(needsBankAccount({ current: { ...with_('bank_transfer').current, incomplete: true }, methods: [], employee: true }, false), true);
  assert.equal(needsBankAccount({ ...with_('bank_transfer'), employee: true }, false), false);
  // REQ-1114: My pay says where each payment is
  assert.equal(payeeState({ state: 'waiting_bank', paid_on: null }), 'waiting for your bank account');
  assert.equal(payeeState({ state: 'paid', paid_on: '2026-12-10' }), 'paid 2026-12-10');
});
