/* eslint-disable @typescript-eslint/no-explicit-any -- test reads a loose JSON object */
import test from 'node:test';
import assert from 'node:assert/strict';
import { b64url, googleClass, googleObject, googleObjectId, saveClaims } from './google.ts';
import { loyaltyPassJson, type LoyaltyFacts } from './pkpass.ts';

const f: LoyaltyFacts = { serial: 'loyalty-u1', name: 'CarmaCars', tier: 'Gold', stamps: 3, of: 8, row: '●●●○○○○○', points: 1240, referralUrl: 'https://carmacars.ca/r/ABC', site: 'https://carmacars.ca' };

test('google: the object carries the stamps, the points and the referral QR; ids are safe', () => {
  const o = googleObject('3388000000000', 'a b/c', f) as Record<string, any>;
  assert.equal(o.id, '3388000000000.a_b_c');
  assert.equal(o.classId, '3388000000000.carmacars_stamp_card');
  assert.equal(o.loyaltyPoints.balance.string, '3 of 8');
  assert.equal(o.secondaryLoyaltyPoints.balance.int, 1240);
  assert.equal(o.barcode.value, 'https://carmacars.ca/r/ABC');
  assert.equal(googleObjectId('1', 'x'), '1.x');
});

test('google: the save claims hold the class and the object, for this site only', () => {
  const c = saveClaims('sa@x.iam.gserviceaccount.com', 'https://carmacars.ca', googleClass('1', 'https://carmacars.ca'), googleObject('1', 'u', f), 1_700_000_000_000) as Record<string, any>;
  assert.deepEqual([c.aud, c.typ, c.iat, c.origins], ['google', 'savetowallet', 1_700_000_000, ['https://carmacars.ca']]);
  assert.equal(c.payload.loyaltyObjects.length, 1);
  assert.equal(c.payload.loyaltyClasses[0].programName, 'CarmaCars stamp card');
});

test('base64url has no padding or plus or slash', () => {
  assert.equal(b64url('??>>'), 'Pz8-Pg');
  assert.doesNotMatch(b64url(new Uint8Array([251, 255, 254])), /[+/=]/);
});

test('apple: the stamp pass names its web service and token only when given them', () => {
  const ids = { passTypeId: 'pass.test', teamId: 'T' };
  const a = loyaltyPassJson(f, ids, { url: 'https://carmacars.ca/api/wallet/apple', token: 'tok' });
  assert.equal(a.webServiceURL, 'https://carmacars.ca/api/wallet/apple');
  assert.equal(a.authenticationToken, 'tok');
  assert.equal('webServiceURL' in loyaltyPassJson(f, ids), false);
});
