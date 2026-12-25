import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetFor } from './links.ts';
import { permitMissing } from './owner-docs.ts';
import { witnessErrors } from '../../../../web/src/features/app-words/owner-docs.ts';

const V = '3f2c1a9e-77aa-4b0e-9c1d-000000000001';
test('owner documents: the signing pages open as native screens; the PDF routes stay files', () => {
  const screen = (href: string) => ({ kind: 'screen', href });
  for (const p of ['/owner/documents', `/owner/documents/form-c/${V}`, '/owner/documents/form-d', `/owner/documents/forms/${V}/official`, '/owner/documents/screen/a',
    '/owner/sign', `/owner/sign/forms/${V}`, `/owner/sign/schedule/${V}`, '/owner/partner-agreement', `/owner/referral-agreement/${V}`]) assert.deepEqual(targetFor(p), screen(p));
  assert.deepEqual(targetFor('/owner/documents?signed=c'), screen('/owner/documents'));
  assert.deepEqual(targetFor('/owner/documents#ow-forms'), screen('/owner/documents'));
  assert.equal(targetFor(`/owner/documents/${V}`)?.kind, 'web');
  assert.equal(targetFor(`/owner/documents/forms/${V}`)?.kind, 'web');
});
test('owner documents: the witnesses of Forms C and D are checked as on the site', () => {
  assert.deepEqual(witnessErrors('C', 'Rita Owner', ['Sam Witness'], [true]), {});
  assert.equal(witnessErrors('C', 'Rita Owner', ['rita  owner'], [true]).witness, 'The witness is another adult, not the owner.');
  assert.equal(witnessErrors('D', 'Rita Owner', ['Sam W', 'sam w'], [true, true]).w2, 'The two witnesses are two different people.');
  assert.equal(witnessErrors('D', 'Rita Owner', ['Sam W', 'Al B'], [true, false]).saw2, 'The second witness ticks the statement.');
});
test('REQ-1131: a car with a VIN or plate is not added without its ownership permit', () => {
  assert.ok(permitMissing('vin', false) && permitMissing('plate', false));
  assert.equal(permitMissing('vin', true), null);
  assert.equal(permitMissing('none', false), null);
});
