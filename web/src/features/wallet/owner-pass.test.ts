import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerPassJson } from './pkpass.ts';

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
