import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clock, groupSlots, hoursRows } from './model.ts';

// Meetings (REQ-787): the free times by Toronto day, the clock wording, the weekly hours rows.
test('groups free times by their Toronto day, in order', () => {
  // 2026-12-08 is a Tuesday; 03:00Z on the 9th is still the 8th in Toronto (UTC-5)
  const g = groupSlots(['2026-12-09T03:00:00.000Z', '2026-12-08T15:00:00.000Z', '2026-12-09T15:00:00.000Z']);
  assert.deepEqual(g.map((x) => x.key), ['2026-12-08', '2026-12-09']);
  assert.deepEqual(g[0]!.times.map((t) => t.label), ['10:00 am', '10:00 pm']);
  assert.match(g[0]!.label, /December 8/);
});
test('skips what is not a time', () => {
  assert.deepEqual(groupSlots(['nope']), []);
});
test('writes times without periods', () => {
  assert.equal(clock('2026-12-08T19:30:00.000Z'), '2:30 pm');
});
test('shows one row a day, with the saved block or the usual hours', () => {
  const r = hoursRows([{ weekday: 2, from: '10:00', to: '12:00' }]);
  assert.equal(r.length, 7);
  assert.deepEqual(r[1], { weekday: 2, on: true, from: '10:00', to: '12:00' });
  assert.deepEqual(r[0], { weekday: 1, on: false, from: '09:00', to: '17:00' });
});
