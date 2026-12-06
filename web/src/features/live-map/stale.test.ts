import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleKeeper, STALE_MS } from './stale.ts';

test('REQ-719: a failed read keeps the last good map for five minutes, never past a refusal', () => {
  let t = 1_000_000;
  const k = staleKeeper<string>(() => t);
  assert.equal(k.fallback('va:1', new Error('The map could not be read')), null);
  k.remember('va:1', 'map');
  assert.equal(k.fallback('va:1', new Error('The map could not be read')), 'map');
  assert.equal(k.fallback('va:2', new Error('busy')), null);
  assert.equal(k.fallback('va:1', new Error('Admins, customer service and Sales only')), null);
  t += STALE_MS + 1;
  assert.equal(k.fallback('va:1', new Error('busy')), null);
});
