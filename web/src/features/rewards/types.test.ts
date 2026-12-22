import test from 'node:test';
import assert from 'node:assert/strict';
import { ladderView, type Ladder } from './types.ts';
import { practicePlay, type GameState } from './game-model.ts';
import { demoGameRead } from '../view-as/demo.ts';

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

test('REQ-1253: a preview plays a practice game: any game, a prize of the table, no points credited', () => {
  const s = { on: true, cap: 1, played_today: 1, left: 0, balance: 40, prizes: [{ key: 'p10', points: 10 }, { key: 'p25', points: 25 }] } as unknown as GameState;
  for (const r of [0, 0.5, 0.999, 1]) {
    const p = practicePlay(s, ['wheel', 'jar'], () => r);
    assert.ok(['wheel', 'jar'].includes(p.game) && s.prizes.includes(p.prize));
    assert.equal(p.credited, false); assert.equal(p.balance, 40);
  }
});
test('REQ-1253: a preview reads the game of a demo account only, and never plays it', () => {
  assert.equal(demoGameRead('verify-owner@carmacars.ca', 'server_rewards_game', { p_action: 'state' }), true);
  assert.equal(demoGameRead('verify-owner@carmacars.ca', 'server_rewards_game', { p_action: 'play' }), false);
  assert.equal(demoGameRead('a.renter@example.test', 'server_rewards_game', { p_action: 'state' }), false);
  assert.equal(demoGameRead('verify-owner@carmacars.ca', 'server_redeem_points', { p_action: 'state' }), false);
});
