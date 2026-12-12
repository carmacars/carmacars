import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// REQ-453: no page has a "More filters" panel (the owner: reduce the filters instead).
function walk(d: string, out: string[] = []): string[] {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(f)) out.push(p);
  }
  return out;
}
test('REQ-453: no screen text says "More filters"', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const bad = walk(root).filter((p) => /(>|'|`|=")More filters/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(bad, []);
});
