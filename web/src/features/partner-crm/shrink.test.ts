import test from 'node:test';
import assert from 'node:assert/strict';
import { shrinkPartnerPhoto, SHRINK_ABOVE_BYTES, type SharpLike } from './shrink.ts';

const big = { bytes: new Uint8Array(SHRINK_ABOVE_BYTES + 1), type: 'image/jpeg' };
const fake = (outBytes: number, seen: string[] = []): SharpLike => {
  const chain: ReturnType<SharpLike> = {
    rotate: () => { seen.push('rotate'); return chain; },
    resize: (o) => { seen.push(`resize ${o.width} inside`); return chain; },
    webp: () => { seen.push('webp'); return chain; },
    toBuffer: async () => new Uint8Array(outBytes)
  };
  return () => chain;
};

test('REQ-1076: a big partner photo is stored upright, at most 1600 px, as WebP', async () => {
  const seen: string[] = [];
  const r = await shrinkPartnerPhoto(fake(120_000, seen), big);
  assert.equal(r.type, 'image/webp');
  assert.equal(r.bytes.byteLength, 120_000);
  assert.deepEqual(seen, ['rotate', 'resize 1600 inside', 'webp']);
});
test('REQ-1076: a small photo, no sharp, a failed shrink or a bigger result keeps the original', async () => {
  const small = { bytes: new Uint8Array(1000), type: 'image/png' };
  assert.equal(await shrinkPartnerPhoto(fake(10), small), small);
  assert.equal(await shrinkPartnerPhoto(null, big), big);
  assert.equal(await shrinkPartnerPhoto(fake(big.bytes.byteLength + 5), big), big);
  const broken: SharpLike = () => { throw new Error('bad image'); };
  assert.equal(await shrinkPartnerPhoto(broken, big), big);
});

import { shrinkStoredPhoto, type SharpStored } from './shrink.ts';
const stored = (outBytes: number, seen: string[]): SharpStored => {
  const chain: ReturnType<SharpStored> = {
    rotate: () => chain, resize: () => chain,
    jpeg: () => { seen.push('jpeg'); return chain; }, webp: () => { seen.push('webp'); return chain; }, png: () => { seen.push('png'); return chain; },
    metadata: async () => ({ width: 4000, height: 3000 }),
    toBuffer: async () => ({ data: new Uint8Array(outBytes), info: { width: 1600, height: 1200 } })
  };
  return () => chain;
};
test('REQ-1076: a stored photo keeps its format, its address and gets its new size', async () => {
  const seen: string[] = [];
  const src = new Uint8Array(900_000);
  const r = await shrinkStoredPhoto(stored(200_000, seen), src, 'image/webp');
  assert.deepEqual([r.changed, r.bytes.byteLength, r.width, r.height], [true, 200_000, 1600, 1200]);
  await shrinkStoredPhoto(stored(200_000, seen), src, 'image/png');
  await shrinkStoredPhoto(stored(200_000, seen), src, 'image/jpeg');
  assert.deepEqual(seen, ['webp', 'png', 'jpeg']);
});
test('REQ-1076: when shrinking does not help, the original stays and its size is still recorded', async () => {
  const src = new Uint8Array(900_000);
  const r = await shrinkStoredPhoto(stored(950_000, []), src, 'image/jpeg');
  assert.deepEqual([r.changed, r.bytes === src, r.width, r.height], [false, true, 4000, 3000]);
});
