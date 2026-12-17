import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byteRange } from './byte-range.ts';

test('REQ-154: byte ranges for the lesson videos', () => {
  assert.deepEqual(byteRange('bytes=0-1', 100), [0, 1], 'Safari asks for the first two bytes first');
  assert.deepEqual(byteRange('bytes=10-', 100), [10, 99]);
  assert.deepEqual(byteRange('bytes=-20', 100), [80, 99]);
  assert.deepEqual(byteRange('bytes=90-500', 100), [90, 99]);
  assert.equal(byteRange(null, 100), null);
  assert.equal(byteRange('bytes=0-1,5-6', 100), null, 'several ranges: the whole file');
  assert.equal(byteRange('bytes=200-', 100), 'bad');
});
