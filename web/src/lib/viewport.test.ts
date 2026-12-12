import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-441: a phone never lets the page be zoomed out (no wider-than-screen view); pinch-zoom in stays allowed.
test('REQ-441: the viewport has minimumScale 1 and does not block zoom in', () => {
  const s = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
  const line = s.split('\n').find((l) => l.startsWith('export const viewport')) ?? '';
  assert.match(line, /minimumScale: 1/);
  assert.doesNotMatch(line, /maximumScale|userScalable/);
});
