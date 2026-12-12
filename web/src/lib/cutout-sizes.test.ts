import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutoutSizes, cutoutSrcSet, isCutoutKey, isCutoutWidth } from './cutout-sizes.ts';

const id = '0a436b1e-06b8-4598-9f47-98e944bd46ee';
const url = (p: string) => `https://api.example/${p}`;

test('REQ-939: only a cutout key of the public bucket is served', () => {
  assert.equal(isCutoutKey(`site/cutouts/${id}/left-cut-c0d66c.png`), true);
  assert.equal(isCutoutKey(`site/cutouts/${id}/left-1a2b3c4d5e6f.webp`), true);
  assert.equal(isCutoutKey(`site/cutouts/${id}/left-1a2b3c4d5e6f.matte.png`), true);
  assert.equal(isCutoutKey(`vehicles/${id}/left.jpg`), false);
  assert.equal(isCutoutKey(`site/cutouts/../agreements/x-abcdef.png`), false);
  assert.equal(isCutoutKey(`site/cutouts/room-r48.jpg`), false);
  assert.equal(isCutoutWidth(480), true);
  assert.equal(isCutoutWidth(4000), false);
});

test('REQ-939: a phone gets a small WebP, the full file stays the largest choice', () => {
  assert.equal(cutoutSrcSet({ path: `site/cutouts/${id}/left-cut-c0d66c.png`, width: 1600 }, url),
    `/cutout/480/site/cutouts/${id}/left-cut-c0d66c.png 480w, /cutout/960/site/cutouts/${id}/left-cut-c0d66c.png 960w, https://api.example/site/cutouts/${id}/left-cut-c0d66c.png 1600w`);
  assert.equal(cutoutSrcSet({ path: `site/cutouts/${id}/left-cut-c0d66c.png`, width: 400 }, url), undefined);
  assert.equal(cutoutSrcSet({ path: '/sample-photos/suv.jpg', width: 1600 }, url), undefined);
});

test('REQ-939: the car is drawn at its box share of the section', () => {
  assert.equal(cutoutSizes('100vw', 40, 60), '60vw');
  assert.equal(cutoutSizes('(min-width: 48rem) 50vw, 100vw', 40, 60), '(min-width: 48rem) 20vw, 60vw');
});
