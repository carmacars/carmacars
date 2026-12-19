import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cmsSignedData, iconPng, issuerAndSerial, passJson, readTlv, signedAttrs, tlv } from './pkpass.ts';
import { adminPassJson, incidentPassJson, ownerPassJson, salesPassJson, tierColour, trackerPassJson } from './pkpass.ts';

const facts = { number: 'CC-10482', car: '2023 Mercedes-Benz C 300', pickup: '2026-11-05T15:00:00.000Z', ret: '2026-11-08T15:00:00.000Z', place: '100 Queen St W, Toronto', returnPlace: null, phone: '(647) 555-0100', site: 'https://carmacars.ca' };

test('the pass carries the booking number, car, times and address', () => {
  const p = passJson(facts, { passTypeId: 'pass.ca.carmacars.booking', teamId: 'ABCDE12345' }) as { serialNumber: string; barcodes: Array<{ message: string }>; eventTicket: Record<string, Array<{ value: string }>> };
  assert.equal(p.serialNumber, 'CC-10482');
  assert.equal(p.eventTicket.primaryFields![0]!.value, facts.car);
  assert.equal(p.eventTicket.secondaryFields![0]!.value, facts.pickup);
  assert.ok(p.eventTicket.backFields!.some((f) => f.value === facts.place));
  assert.equal(p.barcodes[0]!.message, 'CC-10482');
});
test('the icon is a PNG of the asked size', () => {
  const png = iconPng(29);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal((png[16]! << 24) | (png[17]! << 16) | (png[18]! << 8) | png[19]!, 29);
});
test('a certificate gives its issuer and serial; the CMS wraps signer, chain and signature', () => {
  // a fake certificate: SEQ { SEQ { [0] { INT 2 }, INT 0x2a, SEQ { NULL }, SEQ issuer } }
  const issuer = tlv(0x30, tlv(0x31, tlv(0x30, tlv(0x06, new Uint8Array([85, 4, 3])), tlv(0x0c, new TextEncoder().encode('WWDR')))));
  const cert = tlv(0x30, tlv(0x30, tlv(0xa0, tlv(0x02, new Uint8Array([2]))), tlv(0x02, new Uint8Array([42])), tlv(0x30, new Uint8Array([5, 0])), issuer));
  const ias = issuerAndSerial(cert);
  const inner = readTlv(ias, 0);
  assert.equal(ias[inner.content], 0x30);
  assert.ok(Buffer.from(ias).includes(Buffer.from([2, 1, 42])));
  const attrs = signedAttrs(new Uint8Array(32), new Date('2026-11-01T00:00:00Z'));
  assert.equal(attrs[0], 0x31);
  const cms = cmsSignedData({ signerCert: cert, chain: [cert], digest: new Uint8Array(32), at: new Date('2026-11-01T00:00:00Z'), signature: new Uint8Array(256) });
  assert.equal(cms[0], 0x30);
  assert.equal(readTlv(cms, 0).end, cms.length);
});

// owner, sales, admin, incident and tracker passes
{
// REQ-780: the owner's earnings pass shows this month's earnings first and every car on the back.
test('owner pass: earnings are the primary field, every car is on the back', () => {
  const j = ownerPassJson({ serial: 'owner-1', name: 'CarmaCars', month: 'December 2026', earned: '$1,204', final: false, asOf: 'Dec 5, 9:00 a.m.',
    cars: [{ name: '2022 Ram 1500', net: '$900' }, { name: '2020 Civic', net: '$304' }], site: 'https://carmacars.ca/' }, { passTypeId: 'pass.x', teamId: 'T' }) as { generic: { primaryFields: Array<{ label: string; value: string }>; secondaryFields: unknown[]; backFields: Array<{ value: string }> } };
  assert.equal(j.generic.primaryFields[0]!.label, 'EARNED SO FAR');
  assert.equal(j.generic.primaryFields[0]!.value, '$1,204');
  assert.equal(j.generic.secondaryFields.length, 2);
  assert.ok(j.generic.backFields.some((b: { value: string }) => b.value === 'https://carmacars.ca/owner'));
  assert.equal(JSON.stringify(j).includes('webServiceURL'), false);
});

// REQ-780: with the web service the phone asks for the pass again after a statement change (7182)
test('owner pass: the web service and its token go in the pass when given', () => {
  const j = ownerPassJson({ serial: 'owner-1', name: 'CarmaCars', month: 'December 2026', earned: '$1,204', final: true, asOf: 'Dec 5, 9:00 a.m.', cars: [], site: 'https://carmacars.ca' },
    { passTypeId: 'pass.x', teamId: 'T', webServiceURL: 'https://carmacars.ca/api/wallet/apple', authenticationToken: 'tok' }) as { webServiceURL?: string; authenticationToken?: string; serialNumber: string };
  assert.equal(j.webServiceURL, 'https://carmacars.ca/api/wallet/apple');
  assert.equal(j.authenticationToken, 'tok');
  assert.equal(j.serialNumber, 'owner-1');
});

// REQ-1179: the booking pass takes its Rewards tier's colour and shows tier and points
test('booking pass: tier colour and points', () => {
  const f = { number: 'CC-1', car: '2022 Ram', pickup: '2026-12-20T15:00:00Z', ret: '2026-12-22T15:00:00Z', place: 'Toronto', returnPlace: null, phone: null, site: 'https://carmacars.ca' };
  const gold = passJson({ ...f, tier: 'Gold', points: 1200 }, { passTypeId: 'p', teamId: 'T' }) as { backgroundColor: string; eventTicket: { headerFields: Array<{ label: string; value: string }> } };
  assert.equal(gold.backgroundColor, tierColour('Gold'));
  assert.equal(gold.eventTicket.headerFields[0]!.label, 'GOLD');
  assert.match(gold.eventTicket.headerFields[0]!.value, /pts$/);
  const plain = passJson(f, { passTypeId: 'p', teamId: 'T' }) as { backgroundColor: string; eventTicket: { headerFields?: unknown } };
  assert.equal(plain.backgroundColor, tierColour(null));
  assert.equal(plain.eventTicket.headerFields, undefined);
});

// REQ-1179/1180: the other pass kinds. The incident card never holds a booking, name or price; Admin and tracker passes carry counts and names only.
test('sales, admin, incident and tracker passes', () => {
  const ids = { passTypeId: 'p', teamId: 'T', webServiceURL: 'https://carmacars.ca/api/wallet/apple', authenticationToken: 'tok' };
  const sales = salesPassJson({ serial: 'sales-1', month: 'December 2026', days: 12, targetDays: 40, tier: 'Sales tier', rate: '5%', earned: '$410', toGo: '3 more days for 6%', asOf: 'now', site: 'https://carmacars.ca' }, ids) as { serialNumber: string; webServiceURL: string; generic: { secondaryFields: Array<{ value: string }> } };
  assert.equal(sales.serialNumber, 'sales-1');
  assert.equal(sales.generic.secondaryFields[0]!.value, '12 of 40');
  const admin = adminPassJson({ serial: 'admin-1', visitors: 7, carsOut: 31, dueBack: 4, carsListed: 60, asOf: 'now', site: 'https://carmacars.ca' }, ids) as { generic: { primaryFields: Array<{ value: number }> } };
  assert.equal(admin.generic.primaryFields[0]!.value, 31);
  const inc = incidentPassJson({ serial: 'incident-1', steps: ['Stop safely.'], phone: '+1 416 555 0100', roadside: null, site: 'https://carmacars.ca' }, { passTypeId: 'p', teamId: 'T' });
  assert.equal(JSON.stringify(inc).includes('webServiceURL'), false);
  assert.equal(JSON.stringify(inc).includes('booking_number'), false);
  const trk = trackerPassJson({ serial: 'tracker-1', devices: [{ name: 'My Civic', status: 'Parked' }], points: null, asOf: 'now', site: 'https://carmacars.ca' }, ids) as { generic: { headerFields?: unknown; primaryFields: Array<{ value: number }> } };
  assert.equal(trk.generic.headerFields, undefined);
  assert.equal(trk.generic.primaryFields[0]!.value, 1);
});
}
