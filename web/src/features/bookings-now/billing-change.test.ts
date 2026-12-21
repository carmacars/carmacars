import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingChanges } from './billing-change.ts';

const may = { plan: true, rolling: true, checkins: true, fixed: false };
const now = { plan: 'whole', rolling: false, checkins: false, fixed: null };

test('REQ-686: nothing picked, nothing to apply', () => assert.deepEqual(billingChanges(now, { ...now }, may), []));
test('REQ-686: one preview lists only the parts that change, in one go', () => {
  const c = billingChanges(now, { plan: 'weekly', rolling: true, checkins: true, fixed: null }, may);
  assert.deepEqual(c.map((x) => x.part), ['plan', 'rolling', 'checkins']);
  assert.match(c[0]!.text, /from the whole rental at once to every week/);
});
test('REQ-686: a part the viewer may not change is left out', () => {
  assert.deepEqual(billingChanges(now, { plan: 'weekly', rolling: true, checkins: true, fixed: null }, { ...may, plan: false, checkins: false }).map((x) => x.part), ['rolling']);
});
