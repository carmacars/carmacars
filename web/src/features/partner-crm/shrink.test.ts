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
