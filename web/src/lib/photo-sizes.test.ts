import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoSrcSetWith } from './photo-sizes.ts';
const photoSrcSet = (p: Parameters<typeof photoSrcSetWith>[0]) => photoSrcSetWith(p, (x) => `/${x}`);

// REQ-588: a thumbnail or card only ever shows sizes of its own photo.
const P = 'vehicles/v1/front-r48abc123.jpg';
test('own sizes join the original, smallest first', () => {
  const s = photoSrcSet({ path: P, width: 1800, variants: [{ width: 800, path: 'vehicles/v1/front-r48abc123-800.jpg' }, { width: 400, path: 'vehicles/v1/front-r48abc123-400.jpg' }] })!;
  assert.match(s, /-400\.jpg [^,]*400w, .*-800\.jpg [^,]*800w, .*r48abc123\.jpg [^,]*1800w$/);
});
test('a size left from another image is dropped', () => {
  assert.equal(photoSrcSet({ path: P, width: 1800, variants: [{ width: 400, path: 'vehicles/v1/rear_right-400.jpg' }] }), undefined);
  const s = photoSrcSet({ path: P, width: 1800, variants: [{ width: 400, path: 'vehicles/v1/rear_right-400.jpg' }, { width: 800, path: 'vehicles/v1/front-r48abc123-800.jpg' }] })!;
  assert.ok(!s.includes('rear_right'));
});
test('no sizes, no srcset', () => { assert.equal(photoSrcSet({ path: P, variants: null }), undefined); });
