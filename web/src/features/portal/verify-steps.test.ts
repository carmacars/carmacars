import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptMissing, licencesToConfirm, sentSteps, verifySteps } from './verify-steps.ts';

const one = [{ role: 'renter' }];
const two = [{ role: 'renter' }, { role: 'additional' }];
const line = (s: ReturnType<typeof verifySteps>, k: string) => s.find((x) => x.key === k);

test('REQ-469: one driver only: no additional-driver step', () => {
  assert.equal(line(verifySteps([], one), 'additional_driver_acceptance'), undefined);
  assert.equal(line(verifySteps(['additional_driver_acceptance'], one), 'additional_driver_acceptance'), undefined);
});
test('REQ-469: with an additional driver the step shows, to do then done', () => {
  assert.deepEqual(line(verifySteps(['additional_driver_acceptance'], two), 'additional_driver_acceptance'), { key: 'additional_driver_acceptance', done: false, text: 'Each additional driver accepts the agreement' });
  assert.equal(line(verifySteps([], two), 'additional_driver_acceptance')?.done, true);
});
test('REQ-469, REQ-1288: the licence step reads reviewed and approved once approved, and asks for photos before', () => {
  // REQ-1288: with the three photos sent, an unread expiry date never stops the acceptance
  assert.deepEqual(acceptMissing(['licence expiry date']), []);
  assert.deepEqual(acceptMissing(['selfie with the licence', 'licence expiry date']), ['selfie with the licence']);
  assert.deepEqual(acceptMissing(['a licence valid after the return date']), ['a licence valid after the return date']);
  assert.equal(line(verifySteps([], one), 'identity')?.text, 'Driver\'s licence reviewed and approved');
  assert.equal(line(verifySteps(['identity'], one), 'identity')?.text, 'Licence photos and selfie for every driver');
  assert.equal(line(verifySteps([], one), 'coverage')?.text, 'Proof of coverage reviewed and approved');
});
test('REQ-469: the Ontario main-driver step shows only while it is missing; the agreement is not a step here', () => {
  assert.equal(line(verifySteps([], one), 'primary_driver_ontario_licence'), undefined);
  assert.equal(line(verifySteps(['primary_driver_ontario_licence'], one), 'primary_driver_ontario_licence')?.done, false);
  assert.equal(line(verifySteps([], one), 'agreement'), undefined);
  // the team's final check is never done while another step is open
  assert.deepEqual([line(verifySteps(['deposit'], one), 'calendar_switch')?.done, line(verifySteps([], one), 'calendar_switch')?.done], [false, true]);
});

test('REQ-1430: photos sent are being checked, and only details the reader read are confirmed', () => {
  const up = ['licence_front', 'licence_back', 'selfie'].map((kind) => ({ kind, driver_id: 'd1', status: 'uploaded' }));
  const sent = { driver_id: 'd1', licence_number: 'A1', licence_expiry: '2030-01-01', ask: null };
  assert.deepEqual(sentSteps(up, [sent], { option: 1, needs: [] }), ['identity', 'coverage']);
  assert.deepEqual(sentSteps([...up, { kind: 'selfie', driver_id: 'd1', status: 'rejected' }], [sent], { option: 1, needs: ['x'] }), []);
  for (const gap of [{ ask: 'A clearer photo of the front' }, { licence_number: null }, { licence_expiry: null }]) assert.deepEqual(sentSteps(up, [{ ...sent, ...gap }], null), []);
  const d = { driver_id: 'd1', read: true, confirmed_at: null, licence_number: 'A1', licence_expiry: null };
  assert.equal(licencesToConfirm([d], null).length, 1);
  assert.equal(licencesToConfirm([d], 'd1').length, 0);
  assert.equal(licencesToConfirm([{ ...d, licence_number: null }], null).length, 0);
});
