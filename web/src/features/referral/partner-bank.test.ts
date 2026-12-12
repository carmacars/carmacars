// REQ-793: the partner bank form's checks.   node --test --experimental-strip-types src/features/referral/partner-bank.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPartnerBank } from './partner-bank.ts';

test('a Canadian bank account: 3-digit institution, 5-digit transit, 7 to 21 digits', () => {
  assert.deepEqual(checkPartnerBank({ holder: 'Example Collision', institution_no: '004', transit_no: '12345', account_no: '1234 567-89' }), {});
  assert.deepEqual(Object.keys(checkPartnerBank({ holder: 'x', institution_no: '04', transit_no: '1234', account_no: '123456' })).sort(), ['account_no', 'holder', 'institution_no', 'transit_no']);
});
