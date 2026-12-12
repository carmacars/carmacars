import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNeedsLog } from './run-log.ts';

test('REQ-910: a clean partner site run is not an error; a run with failures or ambiguous cars is', () => {
  assert.equal(runNeedsLog({ added: 3, copied: 5, failed: 0, ambiguous: 0, done: true }), false);
  assert.equal(runNeedsLog({ added: 0, copied: 0, failed: 0, ambiguous: 0, done: true }), false);
  assert.equal(runNeedsLog({ added: 0, copied: 2, failed: 1, ambiguous: 0, done: false }), true);
  assert.equal(runNeedsLog({ added: 1, copied: 0, failed: 0, ambiguous: 2, done: true }), true);
});
