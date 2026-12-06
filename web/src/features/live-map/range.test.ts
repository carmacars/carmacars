import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRange } from './range.ts';

test('no header: the whole file', () => { assert.equal(parseRange(null, 100), null); });
test('a span, an open end and a tail', () => {
  assert.deepEqual(parseRange('bytes=0-16383', 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
});
test('a range that cannot be met', () => {
  for (const h of ['bytes=100-200', 'bytes=20-10', 'bytes=-', 'bytes=-0', 'bytes=a-b', 'items=0-1', 'bytes=0-1,5-6']) assert.equal(parseRange(h, 100), 'bad', h);
});
