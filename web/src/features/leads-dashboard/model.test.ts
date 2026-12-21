import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketLabel, listDays, rangeOf, share } from './model.ts';

// REQ-1249: today, 7, 30, 90 days and all time. The database falls back to 30 for anything else, so does the page.
test('the range comes from the query string, and anything else is 30 days', () => {
  for (const r of ['today', '7', '30', '90', 'all']) assert.equal(rangeOf(r), r);
  for (const r of [undefined, '', '365', 'week', '7; drop table']) assert.equal(rangeOf(r), '30');
});
test('the claim list follows the range', () => {
  assert.deepEqual(['today', '7', '30', '90', 'all'].map((r) => listDays(rangeOf(r))), [1, 7, 30, 90, 730]);
});
test('bucket labels: the hour, the day, the month', () => {
  assert.equal(bucketLabel('2026-12-03T00:00', 'hour'), '12 am');
  assert.equal(bucketLabel('2026-12-03T14:00', 'hour'), '2 pm');
  assert.equal(bucketLabel('2026-12-03T12:00', 'hour'), '12 pm');
  assert.equal(bucketLabel('2026-12-03T00:00', 'day'), 'Dec 3');
  assert.equal(bucketLabel('2026-02-01T00:00', 'month'), 'Feb 2026');
});
test('a share is a whole percent, and a dash when there is nothing to divide by', () => {
  assert.equal(share(1, 3), '33%');
  assert.equal(share(0, 0), '-');
});
