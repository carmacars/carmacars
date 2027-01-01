// REQ-1530: the daily second reader of the agents' messages
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReviews, review } from './review.mjs';

const cases = [{ key: 'r:1@2027-01-01', talk: [] }, { key: 'r:2@2027-01-01', talk: [] }];
const line = (x) => `I read both.\nREVIEWS ${JSON.stringify(x)}`;
const ok = { paused: false, dayOver: false, dayNear: false, left: 3 };

test('only known conversations and whole lines are kept', () => {
  assert.deepEqual(parseReviews(line([{ key: 'r:1@2027-01-01', ok: true }, { key: 'r:9', ok: false, why: 'x' }, { key: 'r:2@2027-01-01', ok: false }]), cases).map((r) => r.key), ['r:1@2027-01-01']);
  assert.deepEqual(parseReviews('REVIEWS [{broken', cases), []);
});

test('once a day for a role, after 6 am Toronto, and not when the money is nearly used', async () => {
  const calls = [];
  const call = async (role, op, args) => { calls.push([role, op, args?.reviews?.length ?? 0]); return op === 'review_cases' ? { cases } : { saved: 1 }; };
  const run = async () => ({ code: 0, out: line([{ key: 'r:1@2027-01-01', ok: true }, { key: 'r:2@2027-01-01', ok: false, said: 'a', why: 'b' }]) });
  assert.equal(await review('cs', ok, { call, run, now: new Date('2027-01-02T10:00:00Z') }), null);
  assert.equal(await review('cs', { ...ok, dayNear: true }, { call, run, now: new Date('2027-01-02T12:00:00Z') }), null);
  assert.deepEqual(await review('cs', ok, { call, run, now: new Date('2027-01-02T12:00:00Z') }), { read: 2, found: 1 });
  assert.equal(await review('cs', ok, { call, run, now: new Date('2027-01-02T15:00:00Z') }), null);
  assert.deepEqual(calls, [['cs', 'review_cases', 0], ['cs', 'review_save', 2]]);
});
