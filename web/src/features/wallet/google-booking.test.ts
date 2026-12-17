import test from 'node:test';
import assert from 'node:assert/strict';
import { b64url, googleObject, googleObjectId, jwtSigningInput, saveClaims, tokenClaims } from './google-booking.ts';
import { applePassToken, parseWalletCall, sinceOf, tagOf } from './webservice.ts';
import { passJson } from './pkpass.ts';

const f = { number: 'CC-10042', car: '2022 Kia Forte', pickup: '2047-05-10T14:00:00Z', ret: '2047-05-12T14:00:00Z', place: 'Example Lot', returnPlace: 'Other Lot', phone: null, site: 'https://carmacars.ca/' };

test('REQ-351 Google: the save link carries one class and the booking object, for our site only', () => {
  const c = saveClaims(f, { issuerId: '3388000000000000000', serviceEmail: 'wallet@example.iam.gserviceaccount.com' }, 1000) as { aud: string; typ: string; origins: string[]; payload: { eventTicketObjects: Array<Record<string, unknown>> } };
  assert.equal(c.aud, 'google'); assert.equal(c.typ, 'savetowallet'); assert.deepEqual(c.origins, ['https://carmacars.ca']);
  const o = c.payload.eventTicketObjects[0]!;
  assert.equal(o.id, '3388000000000000000.booking_CC-10042');
  assert.deepEqual((o.barcode as { value: string }).value, 'CC-10042');
  assert.ok(JSON.stringify(o).includes('Other Lot'));
});

test('REQ-351 Google: a cancelled booking turns the pass inactive; the id is safe', () => {
  assert.equal(googleObject(f, 'I', 'INACTIVE').state, 'INACTIVE');
  assert.equal(googleObjectId('I', 'CC 1/2'), 'I.booking_CC_1_2');
  assert.equal(tokenClaims('a@b', 10).exp, 3610);
});

test('REQ-351 Google: base64url and the JWT signing input', () => {
  assert.equal(b64url(new Uint8Array([251, 255])), '-_8');
  const [h, p] = jwtSigningInput({ a: 1 }).split('.');
  assert.deepEqual(JSON.parse(atob(h!)), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(JSON.parse(atob(p!)), { a: 1 });
});

test('REQ-351 Apple: the pass names its web service only with its token', () => {
  const ids = { passTypeId: 'pass.ca.carmacars.booking', teamId: 'ABCDE12345' };
  assert.equal(passJson(f, ids).webServiceURL, undefined);
  const p = passJson(f, { ...ids, webServiceURL: 'https://carmacars.ca/api/wallet', authenticationToken: 'a'.repeat(64) });
  assert.equal(p.webServiceURL, 'https://carmacars.ca/api/wallet'); assert.equal(p.authenticationToken, 'a'.repeat(64));
});

test('REQ-351 Apple: the web service calls', () => {
  assert.deepEqual(parseWalletCall('POST', ['v1', 'devices', 'dev1', 'registrations', 'pass.x', 'CC-1']), { kind: 'register', device: 'dev1', passType: 'pass.x', serial: 'CC-1' });
  assert.deepEqual(parseWalletCall('DELETE', ['v1', 'devices', 'dev1', 'registrations', 'pass.x', 'CC-1'])?.kind, 'unregister');
  assert.deepEqual(parseWalletCall('GET', ['v1', 'devices', 'dev1', 'registrations', 'pass.x']), { kind: 'serials', device: 'dev1', passType: 'pass.x' });
  assert.deepEqual(parseWalletCall('GET', ['v1', 'passes', 'pass.x', 'CC-1']), { kind: 'pass', passType: 'pass.x', serial: 'CC-1' });
  assert.deepEqual(parseWalletCall('POST', ['v1', 'log']), { kind: 'log' });
  assert.equal(parseWalletCall('GET', ['v1', 'passes', 'pass.x', '../etc']), null);
  assert.equal(parseWalletCall('PUT', ['v1', 'log']), null);
  assert.equal(parseWalletCall('GET', ['v2', 'passes', 'pass.x', 'CC-1']), null);
});

test('REQ-351 Apple: the token header and the update tag', () => {
  assert.equal(applePassToken('ApplePass ' + 'b'.repeat(64)), 'b'.repeat(64));
  assert.equal(applePassToken('Bearer x'), null);
  assert.equal(applePassToken('ApplePass short'), null);
  assert.equal(sinceOf('1700000000'), '2023-11-14T22:13:20.000Z');
  assert.equal(sinceOf(null), null); assert.equal(sinceOf('x'), null);
  assert.equal(tagOf('2023-11-14T22:13:20.500Z'), '1700000000');
});
