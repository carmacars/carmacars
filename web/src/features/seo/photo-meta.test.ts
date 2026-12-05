import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoAlt, photoObjects } from './photo-meta.ts';

test('REQ-595: an alt text gets the place and the brand once, never twice, never when empty', () => {
  assert.equal(photoAlt('2015 Cadillac CTS Luxury, left side view', 'Toronto', 'CarmaCars'), '2015 Cadillac CTS Luxury, left side view, for rent in Toronto from CarmaCars');
  assert.equal(photoAlt('A white SUV in Toronto', 'Toronto', 'CarmaCars'), 'A white SUV in Toronto');
  assert.equal(photoAlt(photoAlt('x car', 'Toronto', 'CarmaCars'), 'Toronto', 'CarmaCars'), 'x car, for rent in Toronto from CarmaCars');
  assert.equal(photoAlt('', 'Toronto', 'CarmaCars'), '');
  assert.equal(photoAlt(null, 'Toronto', 'CarmaCars'), '');
});

test('REQ-595: the car page lists an ImageObject for each real photo only, the first as the page picture', () => {
  const o = { abs: (p: string) => `https://x.ca/${p}`, pageUrl: 'https://x.ca/cars/a', title: '2015 Cadillac CTS', city: 'Toronto', brand: 'CarmaCars', businessId: 'https://x.ca/#business', year: 2026 };
  const l = photoObjects([{ path: 's.svg', alt: 'sample', sample: true }, { path: 'a.jpg', alt: 'left view', real: true, width: 1800 }, { path: 'b.jpg', alt: 'rear view', real: true }, { path: 'c.jpg', alt: '', real: true }], o);
  assert.equal(l.length, 2);
  assert.equal(l[0]!.representativeOfPage, true);
  assert.equal(l[1]!.representativeOfPage, false);
  assert.equal(l[0]!.width, 1800);
  assert.match(String(l[0]!.caption), /for rent in Toronto from CarmaCars/);
  assert.ok(!/[–—]/.test(JSON.stringify(l)));
});
