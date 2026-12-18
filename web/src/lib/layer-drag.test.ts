// REQ-1178: a dragged layer stays on the screen. node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampOffset, readOff } from './layer-drag.ts';

const box = { left: 900, top: 400, width: 400, height: 300 }; // at its home place plus the offset below
test('a layer dragged off the right or bottom comes back to 8px from the edge', () => {
  const o = clampOffset({ x: 500, y: 500 }, { ...box, left: 900 + 500, top: 400 + 500 }, 1440, 900);
  assert.equal(900 + o.x + 400, 1440 - 8);
  assert.equal(400 + o.y + 300, 900 - 8);
});
test('a layer dragged off the left or top comes back to 8px from the edge', () => {
  const o = clampOffset({ x: -2000, y: -2000 }, { ...box, left: 900 - 2000, top: 400 - 2000 }, 1440, 900);
  assert.equal(900 + o.x, 8);
  assert.equal(400 + o.y, 8);
});
test('an unreadable saved place is home', () => {
  assert.deepEqual(readOff('nope'), { x: 0, y: 0 });
  assert.deepEqual(readOff('{"x":-30,"y":12}'), { x: -30, y: 12 });
});
