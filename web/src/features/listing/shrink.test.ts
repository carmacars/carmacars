import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shrunkKey } from './shrink.ts';

// REQ-367 (5813): a shrunk original never overwrites the file it was made from.
//   node --test --experimental-strip-types src/features/listing/shrink.test.ts   (npm run test:unit)
test('shrunkKey: first shrink is .webp, the 90 day shrink is -s2.webp, from either name', () => {
  assert.equal(shrunkKey('vehicles/a/original/x.jpg', 1), 'vehicles/a/original/x.webp');
  assert.equal(shrunkKey('vehicles/a/original/x.HEIC', 1), 'vehicles/a/original/x.webp');
  assert.equal(shrunkKey('vehicles/a/original/x.webp', 2), 'vehicles/a/original/x-s2.webp');
  assert.equal(shrunkKey('vehicles/a/original/x-s2.webp', 2), 'vehicles/a/original/x-s2.webp');
  assert.notEqual(shrunkKey('vehicles/a/original/x.webp', 1), 'vehicles/a/original/x.webp'.replace('.webp', '-s2.webp'));
});
