// REQ-743: the Gemini studio gives the Gemini app what makeR48 gave the API: the same images in the same order, the same words.
//   node --test --experimental-strip-types src/features/gemini-studio/studio.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byCar, isSourcePath, marketingItem, studioItem, type StudioItemRow } from './studio.ts';
import { OUTFITS, studioMovePrompt } from '../listing/marketing-studio.ts';
import { r48Prompt } from '../listing/r48.ts';

const CAR = { year: 2022, make: 'Mercedes-Benz', model: 'CLA 250', trim: '4MATIC', colour: 'Polar White' };
const row = (over: Partial<StudioItemRow> = {}): StudioItemRow => ({ photo_id: 'p1', vehicle_id: 'v1', shot: 'left', car_rank: 1, car: CAR, slug: 'cla', why: null, reasons: null,
  input: { car: CAR, refs: [{ bucket: 'vehicle-originals', path: 'vehicles/v1/original/fl.jpg', from: 'listing' }, { bucket: 'condition-photos', path: 'reports/r1/rear.jpg', from: 'handover' }],
    guide: 'site/r48/guides/sedan-side.jpg', stock: 'seo-photos/mercedes-benz/cla/2020-2024-1280.webp', plate_end: 'yes' }, ...over });

test('the side profile: the car\'s photos, then the guide, then the stock photo, numbered as the words number them', () => {
  const it = studioItem(row());
  assert.deepEqual(it.sources.map((s) => s.label), ['Image 1: car photo', 'Image 2: check-in photo', 'Image 3: composition guide', 'Image 4: stock photo of the model']);
  assert.equal(it.prompt, r48Prompt({ car: CAR, shot: 'left', refs: 2, guide: true, stock: true, feedback: [], stockOnly: false, plateEnd: 'yes', key: 'green' }));
  assert.match(it.prompt, /Images 1 to 2 are real photos of THIS car/);
  assert.match(it.prompt, /nose MUST point to the LEFT/);
  assert.equal(it.label, 'Side profile');
});

test('a three-quarter gets no guide (REQ-144); an inside view no stock photo; a car with no photo leads with the stock photo', () => {
  assert.ok(!studioItem(row({ shot: 'front_left' })).sources.some((s) => s.label.includes('guide')));
  assert.ok(!studioItem(row({ shot: 'dashboard' })).sources.some((s) => s.label.includes('stock')));
  const only = studioItem(row({ input: { car: CAR, refs: [], guide: 'site/r48/guides/sedan-side.jpg', stock: 'seo-photos/x.webp' } }));
  assert.deepEqual(only.sources.map((s) => s.label), ['Image 1: stock photo of the model', 'Image 2: composition guide']);
});

test('a green car is cut from magenta; a refused paste is told to the next try', () => {
  assert.match(studioItem(row({ car: { ...CAR, colour: 'Lime Green' }, input: { car: { ...CAR, colour: 'Lime Green' }, refs: [] } })).prompt, /magenta/i);
  const r = studioItem(row({ why: 'the studio gate refused it', reasons: ['looks_cgi'] }));
  assert.match(r.prompt, /AN EARLIER TRY WAS REFUSED because it looked like a render/);
  assert.equal(r.refused, 'the studio gate refused it');
});

test('only the photo buckets and plain paths are ever read', () => {
  assert.equal(isSourcePath('vehicle-originals', 'vehicles/v1/original/fl.jpg'), true);
  assert.equal(isSourcePath('identity', 'licences/a.jpg'), false);
  assert.equal(isSourcePath('vehicle-originals', '../identity/a.jpg'), false);
  assert.equal(isSourcePath('vehicle-public', '/etc/passwd'), false);
  const bad = studioItem(row({ input: { car: CAR, refs: [{ bucket: 'identity', path: 'licences/a.jpg' }] } }));
  assert.ok(!bad.sources.some((s) => s.path.startsWith('licences')));
});

test('grouped by car in the listed order', () => {
  const g = byCar([studioItem(row()), studioItem(row({ shot: 'front_left' })), studioItem(row({ vehicle_id: 'v2', photo_id: 'p3' }))]);
  assert.deepEqual(g.map((c) => [c.vehicleId, c.items.map((i) => i.shot).join(',')]), [['v1', 'left,front_left'], ['v2', 'left']]);
});

test('REQ-743 (5741): a Marketplace copy gives the website view as Image 1, the scene\'s place as Image 2, and the same words the API was sent', () => {
  const row = { id: 'c1', vehicle_id: 'v1', scene: 'highway', lifestyle: 'beside', note: null, car: { make: 'Honda', model: 'Civic', colour: 'grey' }, slug: 'civic',
    input: { label: 'Highway', place: 'the paved shoulder of an open highway', reference: 'site/scenes/highway.jpg',
      studio: { path: 'vehicles/v1/civic-r48.jpg', shot: 'front_left', cover: false, model: 'Civic', plate: null, same: false, pose: 'beside', outfit: OUTFITS[0] } } };
  const it = marketingItem(row)!;
  assert.deepEqual(it.sources.map((s) => [s.bucket, s.path]), [['vehicle-public', 'vehicles/v1/civic-r48.jpg'], ['vehicle-originals', 'site/scenes/highway.jpg']]);
  assert.equal(it.prompt, studioMovePrompt({ place: 'the paved shoulder of an open highway', label: 'Highway', plate: false, reference: true, cover: false,
    scene: { code: 'highway', label: 'Highway', place: 'the paved shoulder of an open highway' }, name: null, pose: 'beside', outfit: OUTFITS[0] }));
  assert.match(it.prompt, /fully dressed/);
  // the scene's empty place wins over the reference; a bad path is never offered
  const plate = marketingItem({ ...row, input: { ...row.input, studio: { ...row.input.studio, plate: 'site/plates/highway-front.jpg' } } })!;
  assert.equal(plate.sources[1]!.label, 'Image 2: the empty place');
  assert.equal(marketingItem({ ...row, input: { ...row.input, studio: { ...row.input.studio, path: '../x' } } }), null);
});
