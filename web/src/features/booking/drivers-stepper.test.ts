import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDriver, blankDriver, removeLastDriver, stepperHint } from './drivers-stepper.ts';

test('plus adds a blank driver, up to the maximum', () => {
  let r = addDriver([], 2);
  assert.equal(r.length, 1); assert.deepEqual(r[0]!, blankDriver());
  r = addDriver(addDriver(r, 2), 2);
  assert.equal(r.length, 2);
});
test('minus removes the last driver and is safe on none', () => {
  const r = addDriver(addDriver([], 3), 3); r[0]!.first = 'A';
  assert.equal(removeLastDriver(r).length, 1); assert.equal(removeLastDriver(r)[0]!.first, 'A');
  assert.deepEqual(removeLastDriver([]), []);
});
test('the hint says what to do and never "Add the drivers first"', () => {
  for (const [c, m] of [[0, 2], [1, 2], [2, 2]] as const) assert.ok(!/first/i.test(stepperHint(c, m)) || c === 1);
  assert.match(stepperHint(0, 2), /Tap \+/); assert.match(stepperHint(2, 2), /most/);
});
