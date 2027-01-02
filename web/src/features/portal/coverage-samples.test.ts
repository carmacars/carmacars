import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-712: the insurance upload step shows the two sample pictures (pink slip, OPCF 27 page) without a tap.
const section = readFileSync(new URL('./CoverageSection.tsx', import.meta.url), 'utf8');
const examples = readFileSync(new URL('./CoverageExamples.tsx', import.meta.url), 'utf8');

test('the upload step opens the examples by default', () => {
  assert.match(section, /<CoverageExamples open=\{needs\.length > 0 || missing\.length > 0 || p\?\.status === .rejected.\} refused=/); // while a proof is still to send
});
test('both sample pictures are drawn inline, so there is no file to fail to load', () => {
  assert.match(examples, /data-testid="example-pink-slip"/);
  assert.match(examples, /data-testid="example-endorsement"/);
  assert.doesNotMatch(examples, /<img\b/);
  assert.match(examples, /<CoverageExample kind="pink_slip" \/>\s*<CoverageExample kind="endorsement" \/>/);
});
