import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bars, change } from './model.ts';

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
