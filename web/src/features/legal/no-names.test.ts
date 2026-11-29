import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-181 (Nov 29): the owners' names never appear anywhere public. The legal pages are public, so their values never
// read a person's name from settings (privacy_officer_name and signing_officer_name stay in Admin and signed agreements).
test('the public legal values read no person name from settings', () => {
  const src = readFileSync(new URL('./render.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const k of ['privacy_officer_name', 'signing_officer_name', 'second_signing_officer_name']) assert.equal(src.includes(k), false, k);
});
