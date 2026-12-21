import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-094: the public site shows car codes, never the fleet size.
test('the about page does not print how many cars are listed', () => {
  const src = readFileSync(new URL('../../app/about/page.tsx', import.meta.url), 'utf8');
  assert.ok(!/Cars listed/.test(src));
  assert.ok(!/\{f\.fleet\.realCars\}/.test(src));
  assert.ok(!/\{c\.count\}/.test(src));
});
