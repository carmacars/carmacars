// The suggested angles (0545): every key the picker tags maps to a report shot in the database's app.angle_shot.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANGLES, photoKey, reportPhotoKey } from './angles.ts';

test('the fifteen suggested angles, in the order the owner listed them', () => {
  assert.deepEqual(ANGLES.map(([k]) => k), ['front', 'front_left', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right', 'odometer', 'fuel', 'interior_front', 'interior_rear', 'trunk', 'wheels', 'damage']);
});

test('photo keys have the shapes the database accepts', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  assert.equal(photoKey('self-pickup', id, id, false), `bookings/${id}/self-pickup/${id}.jpg`);
  assert.equal(photoKey('owner-handoff', id, id, true), `vehicles/${id}/owner-handoff/${id}.png`);
});

test('REQ-1359: the same shot uploaded twice gets two files, so a kept photo is never replaced', () => {
  const key = (uuid: string) => reportPhotoKey('bookings/b1', 'return', 'front', 3, uuid, false);
  assert.equal(key('0a1b2c3d-0000-4000-8000-000000000000'), 'bookings/b1/return/3-front-0a1b2c3d.jpg');
  assert.notEqual(key('0a1b2c3d-0000-4000-8000-000000000000'), key('9f8e7d6c-0000-4000-8000-000000000000'));
  assert.equal(reportPhotoKey('vehicles/v1', 'other', 'signature', null, '0a1b2c3d-0000', true), 'vehicles/v1/other/signature-0a1b2c3d.png');
});
