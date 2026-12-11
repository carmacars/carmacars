import test from 'node:test';
import assert from 'node:assert/strict';
import { ladderView, type Ladder } from './types.ts';

const tiers = [
  { code: 'gold', name: 'Gold', min_points: 1000, perks: [{ code: 'instant_book' as const, label: 'Instant Book', detail: null }] },
  { code: 'platinum', name: 'Platinum', min_points: 15000, perks: [] },
  { code: 'black', name: 'Black', min_points: 60000, perks: [] }
];
const base: Ladder = { points_12m: 0, tier_code: null, tiers, free_day: null, any_car_hours: 4 };

test('REQ-852: a renter held at Gold by a verified profile is Gold with no points', () => {
  const v = ladderView({ ...base, tier_code: 'gold', profile_tier: true });
  assert.equal(v.current?.code, 'gold');
  assert.equal(v.next?.code, 'platinum');
  assert.equal(v.need, 15000);
  assert.deepEqual(v.perks.map((k) => k.code), ['instant_book']);
  assert.equal(v.states[0]?.state, 'done');
});

test('a renter with no tier and no points has no current tier', () => {
  const v = ladderView(base);
  assert.equal(v.current, null);
  assert.equal(v.next?.code, 'gold');
});
