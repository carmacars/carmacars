// REQ-144 (owner Nov 28 22:15): every car at the sample car's size and place, facing its way. node --test (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carFit, FIT_MAX, SAMPLE_CAR } from './car-fit.ts';
import { SHAPES } from '../features/car/studio.ts';

// where a box lands after the fit (about the centre: x' = 0.5 + sx (x - 0.5) + tx)
const land = (b: { x: number; y: number; w: number; h: number }, mirror = false) => {
  const f = carFit(b, mirror)!;
  const sx = mirror ? -f.s : f.s;
  const X = (x: number) => 0.5 + sx * (x - 0.5) + f.tx;
  const a = X(b.x), z = X(b.x + b.w);
  return { left: Math.min(a, z), w: Math.abs(z - a), base: 0.5 + f.s * (b.y + b.h - 0.5) + f.ty };
};
const near = (a: number, b: number, m: string) => assert.ok(Math.abs(a - b) < 0.002, `${m}: ${a} vs ${b}`);

test('the sample box is the side drawing of features/car/studio.ts (large SUV, 0.8 of the frame, floor at 80%)', () => {
  const s = SHAPES.suvlg!;
  const w = (0.8 * 0.8 * (s.x1 - s.x0)) / 1000; // carSide's 0.8 real-car proportions, carShot's 0.8 side scale
  near(SAMPLE_CAR.w, w, 'width');
  near(SAMPLE_CAR.base, (0.8 * 1200 + 6 * (1800 * 0.8 / 1000)) / 1200, 'baseline');
});

test('a car larger, smaller or off centre lands on the sample box', () => {
  for (const b of [{ x: 0.1, y: 0.3, w: 0.8, h: 0.4 }, { x: 0.3, y: 0.55, w: 0.45, h: 0.2 }, { x: 0.05, y: 0.4, w: 0.6, h: 0.3 }]) {
    const l = land(b);
    near(l.w, SAMPLE_CAR.w, 'width'); near(l.left + l.w / 2, SAMPLE_CAR.cx, 'centre'); near(l.base, SAMPLE_CAR.base, 'baseline');
  }
});

test('mirrored: the same size and place, the scale negative on x', () => {
  const b = { x: 0.05, y: 0.4, w: 0.6, h: 0.3 };
  const l = land(b, true), f = carFit(b, true)!;
  near(l.w, SAMPLE_CAR.w, 'width'); near(l.left + l.w / 2, SAMPLE_CAR.cx, 'centre'); near(l.base, SAMPLE_CAR.base, 'baseline');
  assert.match(f.css, /scale\(-/);
});

test('the sample box itself is unchanged', () => {
  const f = carFit({ x: SAMPLE_CAR.cx - SAMPLE_CAR.w / 2, y: 0.5, w: SAMPLE_CAR.w, h: SAMPLE_CAR.base - 0.5 })!;
  assert.equal(f.s, 1); assert.equal(f.tx, 0); assert.equal(f.ty, 0);
});

test('no box: only the mirror, or nothing; a bad box is no box; the scale is held', () => {
  assert.equal(carFit(null), null);
  assert.equal(carFit(null, true)!.css, 'scaleX(-1)');
  assert.equal(carFit({ x: 0.5, y: 0.5, w: 0.9, h: 0.9 }), null, 'past the frame');
  assert.equal(carFit({ x: 0.45, y: 0.6, w: 0.11, h: 0.06 })!.s, FIT_MAX);
});
