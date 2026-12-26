import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAdjust, platesInFrame, platesOnCar, recomposePlain, recomposeStudio, touchUpCar } from './recompose.ts';
import type { Rgba } from './subject-frame.ts';

// REQ-251 and REQ-445 (5811): the light touch-up on our server and staff's move of a studio car.
//   node --test --experimental-strip-types src/features/listing/recompose.test.ts   (npm run test:unit)

/** A dull grey "car" box on a clear background, the shape of a keyed studio car. */
function keyed(W = 600, H = 400, x0 = 0.15, x1 = 0.85, y0 = 0.35, y1 = 0.8): Rgba {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < W * x0 || x > W * x1 || y < H * y0 || y > H * y1) continue;
    const i = (y * W + x) * 4, v = 90 + ((x + y) % 40);
    d[i] = v; d[i + 1] = v - 10; d[i + 2] = v - 20; d[i + 3] = 255;
  }
  return { width: W, height: H, data: d };
}

test('cleanAdjust: inside half the frame and 0.5 to 1.5 times the size; no move is null; junk is the default', () => {
  assert.equal(cleanAdjust(null), null);
  assert.equal(cleanAdjust({ dx: 0, dy: 0, scale: 1 }), null);
  assert.deepEqual(cleanAdjust({ dx: 2, dy: -2, scale: 9 }), { dx: 0.5, dy: -0.5, scale: 1.5 });
  assert.deepEqual(cleanAdjust({ dx: 0.1, dy: Number.NaN, scale: 0.1 }), { dx: 0.1, dy: 0, scale: 0.5 });
});

test('plates follow the car: shares of the car box, placed again where the car stands', () => {
  const car = { x: 0.2, y: 0.4, w: 0.6, h: 0.4 }, plate = { x: 0.44, y: 0.7, w: 0.12, h: 0.04 };
  const rel = platesOnCar([plate], car);
  assert.deepEqual(platesInFrame(rel, car), [plate]);
  const moved = platesInFrame(rel, { x: 0.3, y: 0.3, w: 0.3, h: 0.2 });
  assert.deepEqual(moved, [{ x: 0.42, y: 0.45, w: 0.06, h: 0.02 }]);
});

test('the touch-up changes the car pixels a little and leaves the clear part clear', () => {
  const cut = keyed(), t = touchUpCar(cut);
  assert.ok(t.values, 'a dull car gets values');
  assert.equal(t.img.data[3], 0, 'the corner stays clear');
  const mid = ((cut.height * 0.6 | 0) * cut.width + cut.width / 2) * 4;
  assert.equal(t.img.data[mid + 3], 255);
  assert.notEqual(t.img.data[mid], cut.data[mid], 'the car is touched up');
  assert.ok(Math.abs(t.img.data[mid]! - cut.data[mid]!) < 60, 'a light touch, not a new colour');
});

test('recomposeStudio: the move puts the car somewhere else on the same room; enhance off keeps the car pixels', () => {
  const cut = keyed();
  const a = recomposeStudio(cut, 'front_left', { adjust: null, enhance: false })!;
  const b = recomposeStudio(cut, 'front_left', { adjust: { dx: 0.2, dy: 0, scale: 0.8 }, enhance: false })!;
  assert.equal(a.values, null);
  assert.ok(b.car.x > a.car.x, JSON.stringify([a.car, b.car]));
  assert.ok(b.car.w < a.car.w, 'smaller');
  assert.deepEqual(a.backdrop.data.slice(0, 400), b.backdrop.data.slice(0, 400), 'the same room');
  const on = recomposeStudio(cut, 'front_left', { adjust: null, enhance: true })!;
  assert.ok(on.values);
  assert.equal(recomposeStudio({ width: 10, height: 10, data: new Uint8ClampedArray(400) }, 'left', { adjust: null, enhance: true }), null);
});

test('recomposePlain: the switch off gives back the plain file unchanged', () => {
  const img = keyed();
  assert.equal(recomposePlain(img, { enhance: false }).img, img);
  assert.equal(recomposePlain(img, { enhance: false }).values, null);
});

// REQ-446 (and the owner, Dec 6): the first photo (the cover, the side view) carries the model's name behind the car; other views do not.
test('the cover studio view carries the model name in its room; a plain view and the cover shot order do not regress', async () => {
  const { COVER_SHOT } = await import('./r48.ts');
  assert.equal(COVER_SHOT, 'left', 'the first photo is the side view');
  const plain = recomposeStudio(keyed(), COVER_SHOT, { adjust: null, enhance: false })!;
  const named = recomposeStudio(keyed(), COVER_SHOT, { adjust: null, enhance: false, model: '2019 Mercedes-AMG GT C' })!;
  assert.notDeepEqual(Buffer.from(named.backdrop.data), Buffer.from(plain.backdrop.data), 'the room has the name drawn in');
  assert.notDeepEqual(Buffer.from(named.img.data), Buffer.from(plain.img.data));
  assert.deepEqual(named.car, plain.car, 'the name never moves the car');
});
