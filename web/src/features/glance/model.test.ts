import test from 'node:test';
import assert from 'node:assert/strict';
import { glanceView, type GlanceInput } from './model.ts';

const base: GlanceInput = { now: '2026-12-18T15:00:00Z', roles: { admin: false, staff: false, owner: false, renter: false }, need: null, handovers: null, trip: null, earned: null };

// REQ-1191: a rental in progress keeps its return clock the whole rental; a pickup far away does not
test('trip activity: a return clock shows all rental, a distant pickup does not', () => {
  const r = { ...base, roles: { ...base.roles, renter: true } };
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-22T15:00:00Z' } }).trip?.number, 'CC-1');
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Pickup in', until: '2026-12-22T15:00:00Z' } }).trip, null);
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-18T14:00:00Z' } }).trip, null);
});

// REQ-1191: staff see their next check-in or check-out with its time; an owner sees the car that is out; nothing names a person
test('work activity: staff next job, owner car out', () => {
  const staff = glanceView({ ...base, roles: { ...base.roles, staff: true }, handovers: [{ booking_number: 'CC-9', kind: 'pickup', at: '2026-12-18T17:00:00Z', vehicle: 'Ram 1500', late: false }, { booking_number: 'CC-8', kind: 'return', at: '2026-12-19T17:00:00Z', vehicle: 'Civic', late: false }] });
  assert.deepEqual(staff.work, { kind: 'job', title: 'Check-in CC-9', detail: 'Ram 1500', until: '2026-12-18T17:00:00Z', path: '/staff/today' });
  assert.equal(glanceView({ ...base, roles: { ...base.roles, staff: true }, handovers: [{ booking_number: 'CC-8', kind: 'return', at: '2026-12-19T17:00:00Z', vehicle: 'Civic', late: false }] }).work, null);
  const owner = glanceView({ ...base, roles: { ...base.roles, owner: true }, carsOut: ['2022 Ram 1500'] });
  assert.equal(owner.work?.title, 'Your car is out');
  assert.equal(owner.work?.until, null);
  assert.equal(glanceView({ ...base, roles: { ...base.roles, owner: true }, carsOut: [] }).work, null);
});
