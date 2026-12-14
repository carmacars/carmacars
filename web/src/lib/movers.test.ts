// REQ-1158: every side cutout is a pull-to-refresh mover (no cap of 24); front angles are not. node --test (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moversOf } from './movers.ts';
import type { SiteCutout } from './slot-cars.ts';

test('every side cutout becomes a mover, past 24, and a front cutout does not', () => {
  const side = Array.from({ length: 150 }, (_, i) => ({ vehicle_id: `v${i}`, path: `c/${i}.webp`, width: 1600, height: 700, facing: 'left', shot: 'left' }) as unknown as SiteCutout);
  const front = [{ vehicle_id: 'f', path: 'c/f.webp', width: 1600, height: 900, facing: 'left', shot: 'front_left' } as unknown as SiteCutout];
  const m = moversOf([...side, ...front], (p) => `/p/${p}`);
  assert.equal(m.length, 150);
  assert.equal(m[149]!.url, '/p/c/149.webp');
});
