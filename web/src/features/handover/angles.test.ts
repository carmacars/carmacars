// The suggested angles (0545): every key the picker tags maps to a report shot in the database's app.angle_shot.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANGLES, photoKey } from './angles.ts';
import { STANDARD_STEPS, newStepKey, stepsOf, stepsProblem } from './steps.ts';

test('the fifteen suggested angles, in the order the owner listed them', () => {
  assert.deepEqual(ANGLES.map(([k]) => k), ['front', 'front_left', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right', 'odometer', 'fuel', 'interior_front', 'interior_rear', 'trunk', 'wheels', 'damage']);
});

test('photo keys have the shapes the database accepts', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  assert.equal(photoKey('self-pickup', id, id, false), `bookings/${id}/self-pickup/${id}.jpg`);
  assert.equal(photoKey('owner-handoff', id, id, true), `vehicles/${id}/owner-handoff/${id}.png`);
  assert.equal(photoKey('field-tray', 'the-shot', id, false), `field-tray/${id}.jpg`);
});

test('REQ-955: the guided steps: every angle by default, the saved list when it can be shown', () => {
  assert.deepEqual(new Set(STANDARD_STEPS.map((x) => x.key)), new Set(ANGLES.map(([k]) => k)));
  assert.equal(stepsProblem(STANDARD_STEPS), null);
  assert.equal(stepsOf(null), STANDARD_STEPS);
  assert.equal(stepsOf([{ key: 'front', label: '' }]), STANDARD_STEPS);
  const mine = [...STANDARD_STEPS.slice(0, 1), { key: newStepKey(STANDARD_STEPS), label: 'Keys', how: '', outline: '' as const }];
  assert.deepEqual(stepsOf(mine), mine);
  assert.match(newStepKey(mine), /^[a-z_]{2,30}$/);
  assert.notEqual(newStepKey(mine), mine[1]!.key);
  assert.match(stepsProblem([mine[0]!, mine[0]!])!, /same/);
});
