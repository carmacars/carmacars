// REQ-793: the partner bank form's checks.   node --test --experimental-strip-types src/features/referral/partner-bank.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPartnerBank, checkPartnerContact } from './partner-bank.ts';

test('a Canadian bank account: 3-digit institution, 5-digit transit, 7 to 21 digits', () => {
  assert.deepEqual(checkPartnerBank({ holder: 'Example Collision', institution_no: '004', transit_no: '12345', account_no: '1234 567-89' }), {});
  assert.deepEqual(Object.keys(checkPartnerBank({ holder: 'x', institution_no: '04', transit_no: '1234', account_no: '123456' })).sort(), ['account_no', 'holder', 'institution_no', 'transit_no']);
});

test('REQ-473: the contact form takes a name, any country\'s mobile and an email', () => {
  assert.deepEqual(checkPartnerContact({ contact_name: 'Sam Example', phone: '+63 917 123 4567', email: 'sam@example.test' }), { fe: {}, phone: '+639171234567' });
  assert.deepEqual(checkPartnerContact({ contact_name: 'Sam', phone: '', email: '' }), { fe: {}, phone: null });
  assert.deepEqual(Object.keys(checkPartnerContact({ contact_name: 'x', phone: '12', email: 'not-an-email' }).fe).sort(), ['contact_name', 'email', 'phone']);
});
