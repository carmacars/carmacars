import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gscReason } from './actions-model.ts';

// REQ-1229: a page that still gets clicks but whose content is old is queued as "stale" and says so in words.
test('a stale page is explained as old content that still gets clicks', () => {
  const text = gscReason({ reason: 'stale', impressions: 100, ctr: 0.05, position: 4 });
  assert.match(text, /not changed for 180 days/);
});
