import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAR_OUTLINE_SVG, fallbackStep, imageBroken, PHOTO_SELECTOR } from './car-placeholder.ts';
import { tripPhoto } from '../features/portal/trip-photo.ts';

test('REQ-011: the outline is an svg that takes the text colour and is hidden from screen readers', () => {
  assert.ok(CAR_OUTLINE_SVG.startsWith('<svg '));
  assert.ok(CAR_OUTLINE_SVG.endsWith('</svg>'));
  assert.ok(CAR_OUTLINE_SVG.includes('currentColor'));
  assert.ok(CAR_OUTLINE_SVG.includes('aria-hidden="true"'));
});

test('REQ-011: an image that finished loading with no pixels is broken; one still loading or loaded is not', () => {
  assert.equal(imageBroken({ complete: true, naturalWidth: 0, currentSrc: 'https://x/y.jpg' }), true);
  assert.equal(imageBroken({ complete: false, naturalWidth: 0, currentSrc: 'https://x/y.jpg' }), false);
  assert.equal(imageBroken({ complete: true, naturalWidth: 1800, currentSrc: 'https://x/y.jpg' }), false);
  assert.equal(imageBroken({ complete: true, naturalWidth: 0, currentSrc: '' }), false);
});

test('REQ-011: the fallback covers the portal photo, the car card and the gallery', () => {
  for (const s of ['.pu-photo img', '.car-card img', '.gallery img']) assert.ok(PHOTO_SELECTOR.includes(s));
});

test('REQ-011: a booking whose car has no photo gets no photo (the page then shows the outline), never a made-up one', () => {
  const b = { vehicle_id: 'v1' };
  assert.equal(tripPhoto(null, b), null);
  assert.equal(tripPhoto({}, b), null);
  const p = { path: 'a.jpg' } as never;
  assert.equal(tripPhoto({ v1: p }, b), p);
  assert.equal(tripPhoto({}, b, p), p);
});

test('REQ-011: a photo that fails first falls back to the sample photo, then to the outline', () => {
  assert.equal(fallbackStep({ currentSrc: 'https://photos.x/car.jpg', dataset: {} }), 'sample');
  assert.equal(fallbackStep({ currentSrc: 'https://x/sample-photos/sedan.jpg', dataset: {} }), 'outline');
  assert.equal(fallbackStep({ currentSrc: 'https://photos.x/car.jpg', dataset: { fallback: 'sample' } }), 'outline');
});
