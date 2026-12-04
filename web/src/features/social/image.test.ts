import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_SIZES, bigEnough, coverCrop } from './image.ts';

test('social rethink (5630): the crop keeps the frame shape inside the photo', () => {
  for (const [w, h] of [[1800, 1200], [1200, 1800], [4000, 1000]] as const) {
    for (const f of ['feed', 'story'] as const) {
      const o = IMAGE_SIZES[f];
      const c = coverCrop(w, h, o.w, o.h);
      assert.ok(c.sx >= -1e-6 && c.sy >= -1e-6 && c.sx + c.sw <= w + 1e-6 && c.sy + c.sh <= h + 1e-6, `${w}x${h} ${f}`);
      assert.ok(Math.abs(c.sw / c.sh - o.w / o.h) < 1e-6);
    }
  }
});

test('social rethink (5630): sizes are the platforms\' own, and a thumbnail is refused', () => {
  assert.deepEqual(IMAGE_SIZES.feed, { w: 1080, h: 1350 });
  assert.deepEqual(IMAGE_SIZES.story, { w: 1080, h: 1920 });
  assert.equal(bigEnough(1600, 'feed'), true);
  assert.equal(bigEnough(400, 'feed'), false);
});
