import test from 'node:test';
import assert from 'node:assert/strict';
import { isTestStaffEmail } from './test-accounts.ts';

test('REQ-567: verify and resend.dev accounts are test accounts', () => {
  assert.equal(isTestStaffEmail('verify-sales@carmacars.ca'), true);
  assert.equal(isTestStaffEmail(' Verify-Field@CarmaCars.ca '), true);
  assert.equal(isTestStaffEmail('x@resend.dev'), true);
  assert.equal(isTestStaffEmail('darren@carmacars.ca'), false);
  assert.equal(isTestStaffEmail('verify@carmacars.ca'), false);
  assert.equal(isTestStaffEmail(null), false);
});
