import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, bars, change, topLocations } from './model.ts';

test('change against the earlier figure', () => {
  assert.equal(change(120, 100), '+20%');
  assert.equal(change(95, 100), '-5%');
  assert.equal(change(5, 0), null);
});
test('bars are scaled to the tallest day', () => {
  assert.deepEqual(bars([0, 50, 100]), [0, 50, 100]);
  assert.deepEqual(bars([0, 0]), [0, 0]);
  assert.equal(bars([1, 1000])[0], 4);
});
test('top locations add up a city and sort', () => {
  const p = [{ lat: 1, lng: 1, city: 'A', n: 2, live: 0 }, { lat: 2, lng: 2, city: 'B', n: 5, live: 1 }, { lat: 3, lng: 3, city: 'A', n: 4, live: 0 }, { lat: 4, lng: 4, city: null, n: 9, live: 0 }];
  assert.deepEqual(topLocations(p), [{ city: 'A', n: 6 }, { city: 'B', n: 5 }]);
});
test('ago words', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  assert.equal(ago('2026-12-04T11:59:40Z', now), 'just now');
  assert.equal(ago('2026-12-04T11:55:00Z', now), '5 min ago');
  assert.equal(ago('2026-12-04T09:00:00Z', now), '3 h ago');
});
