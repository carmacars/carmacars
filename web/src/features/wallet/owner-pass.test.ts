import test from 'node:test';
import assert from 'node:assert/strict';
import { adminPassJson, incidentPassJson, ownerPassJson, passJson, salesPassJson, tierColour, trackerPassJson } from './pkpass.ts';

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
