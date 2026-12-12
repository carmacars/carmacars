import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-1014 / REQ-1075: after a restart or a deploy the server did not yet know which regions are on, treated every place outside
// Ontario as off and answered 410 for pages the sitemap lists; the deploy's live check failed twice on Dec 11 and 12 (train 4s).
// A removal by region is allowed only once the market has been read.
test('REQ-1014: vps-server answers 410 for an off region only after the market is read', () => {
  const src = readFileSync(new URL('../../scripts/vps-server.mjs', import.meta.url), 'utf8');
  const uses = src.split('\n').filter((l) => l.includes('offMarketPlace(') && !/function offMarketPlace|const offMarketPlace/.test(l));
  assert.ok(uses.length >= 1, 'the server decides removal by region');
  for (const l of uses) assert.match(l, /flags\.marketKnown\s*&&/, `offMarketPlace is used without marketKnown: ${l.trim()}`);
  assert.match(src, /marketKnown\s*=\s*true/, 'the first read of the market sets marketKnown');
});
