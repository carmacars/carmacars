import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-939: /list-your-car read the earnings calculator from the database on every render (first byte 1.2 s on mobile).
// It is the same for every visitor, so it is a shared read kept an hour (the page's own revalidate).
const src = readFileSync(new URL('./repo.ts', import.meta.url), 'utf8');
const set = src.slice(src.indexOf('const SHARED_READS'), src.indexOf(']);', src.indexOf('const SHARED_READS')));

test('REQ-939: the owner calculator is one shared read, kept an hour', () => {
  assert.match(set, /'owner_calc_data'/);
  assert.match(src, /owner_calc_data: 3600_000/);
});
