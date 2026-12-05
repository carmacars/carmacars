import test from 'node:test';
import assert from 'node:assert/strict';
import { stampsOf } from './stamps.ts';

test('stamps: none, part way, a full card, and the next card starting', () => {
  assert.equal(stampsOf(0).onCard, 0);
  assert.match(stampsOf(0).line, /first stamp/);
  assert.deepEqual([stampsOf(2).onCard, stampsOf(2).row, stampsOf(2).line], [2, '●●○○○○○○', '2 of 8 stamps, 6 to go']);
  assert.deepEqual([stampsOf(8).onCard, stampsOf(8).line], [8, 'Card complete: 8 of 8']);
  assert.deepEqual([stampsOf(9).onCard, stampsOf(9).cards], [1, 1]);
  assert.equal(stampsOf(-3).trips, 0);
});
