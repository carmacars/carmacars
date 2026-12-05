import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDetails, detailFields, detailPayload, knownFor, signBlockers, signBlockMessage, type RenterMissing } from './renter-details.ts';

const m = (field: string, key = `renter.${field}`): RenterMissing => ({ key, label: field, field });

test('the form asks exactly what is missing, once each, in order', () => {
  const f = detailFields([m('licence_expiry', 'drivers.d1.licence_expiry'), m('address'), m('card_last4', 'coverage.card_last4'), m('address')]);
  assert.deepEqual(f.map((x) => x.name), ['address', 'licence_expiry', 'card_last4']);
  assert.deepEqual(detailFields([]), []);
});

test('the checks before sending: required, a past date of birth, four digits, a full phone number', () => {
  const f = detailFields([m('date_of_birth'), m('address'), m('mobile'), m('card_last4', 'coverage.card_last4')]);
  const e = checkDetails(f, { date_of_birth: '2030-01-01', address_line1: '1 Queen St', city: '', province: 'ON', postal_code: 'M5H 2N2', mobile: '416555', card_last4: '12a4' }, '2026-10-30');
  assert.deepEqual(Object.keys(e).sort(), ['card_last4', 'city', 'date_of_birth', 'mobile']);
  assert.deepEqual(checkDetails(f, { date_of_birth: '1990-05-05', address_line1: '1 Queen St', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2', mobile: '416-555-0199', card_last4: '4242' }, '2026-10-30'), {});
});

test('only the asked fields are sent, trimmed; the licence number in capitals without spaces', () => {
  const f = detailFields([m('licence_number', 'drivers.d1.licence_number'), m('address')]);
  assert.deepEqual(detailPayload(f, { licence_number: ' a1234 12345 12345 ', address_line1: ' 1 Queen St ', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2', country: 'Canada', mobile: '416' }),
    { licence_number: 'A12341234512345', address_line1: '1 Queen St', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2', country: 'Canada' });
});

test('r48 prefill: only the asked fields, the address with its parts, never anything else', () => {
  const known = knownFor([m('address'), m('policy_number')], { address_line1: '48 Example Street', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2', policy_number: 'TEST-1', licence_number: 'X123', saved_signature: true, drivers_before: [{ full_name: 'Dee' }] });
  assert.deepEqual(known, { address_line1: '48 Example Street', city: 'Toronto', province: 'ON', postal_code: 'M5H 2N2', policy_number: 'TEST-1' });
  assert.deepEqual(knownFor([m('mobile')], null), {});
  assert.deepEqual(knownFor([m('mobile')], { mobile: '  ' }), {});
});

// REQ-360: a renter with a missing address, licence or insurance detail cannot sign until it is filled.
const req = (field: string, label: string, key = `renter.${field}`): RenterMissing => ({ key, label, field, required: true });
const EACH: Array<[string, RenterMissing]> = [
  ['home address', req('address', "Renter's home address (street, city, province, postal code)")],
  ['licence number', req('licence_number', 'Renter: licence number', 'drivers.d1.licence_number')],
  ['licence issuer', req('licence_issuer', 'Renter: licence province or country', 'drivers.d1.licence_issuer')],
  ['licence expiry', req('licence_expiry', 'Renter: licence expiry', 'drivers.d1.licence_expiry')],
  ['insurer', req('insurer_name', 'OPCF 27: the renter\'s insurer', 'coverage.insurer_name')],
  ['policy number', req('policy_number', 'OPCF 27: the policy number', 'coverage.policy_number')],
  ['policy expiry', req('policy_expiry', 'OPCF 27: the policy expiry', 'coverage.policy_expiry')],
  ['card issuer', req('card_issuer', 'Card coverage: the issuing bank', 'coverage.card_issuer')],
  ['card last four', req('card_last4', 'Card coverage: the last four digits', 'coverage.card_last4')],
  ['date of birth', req('date_of_birth', "Renter's date of birth")],
  ['mobile', req('mobile', "Renter's mobile number")]
];
for (const [name, item] of EACH) {
  test(`REQ-360: a missing ${name} stops the signature, and the form asks for it`, () => {
    assert.deepEqual(signBlockers([item]), [item]);
    assert.equal(detailFields([item]).length, 1);
    assert.match(signBlockMessage([item]), /^Add your details before you sign: /);
  });
}
test('REQ-360: nothing missing, or only an optional blank, stops nothing; the words list each detail once', () => {
  assert.deepEqual(signBlockers([]), []);
  assert.deepEqual(signBlockers(null), []);
  assert.deepEqual(signBlockers([{ ...req('mobile', "Renter's mobile number"), required: false }]), []);
  const msg = signBlockMessage([EACH[0]![1], EACH[0]![1], EACH[3]![1]]);
  assert.equal(msg.match(/home address/g)?.length, 1);
  assert.ok(msg.includes('licence expiry'));
});
