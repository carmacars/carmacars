// REQ-1378 ("figure out how to reduce all of the code bases by about 50%"): the app reads the website's plain rule files
// where they are (src/shared.ts, or an import of ../web/src). This test counts the lines of the app's .ts files that stand
// word for word in a website .ts file, in runs of 8 or more. The number may only go down: import the rule, do not copy it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const LEFT = 185, RUN = 8;
const APP = path.resolve(import.meta.dirname, '..'), WEB = path.resolve(APP, '../../../web/src');
const files = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts') && !/\.(test|gen|d)\.ts$|(^|\/)(generated|db)\//.test(f)).map((f) => path.join(dir, f));
const lines = (file: string) => readFileSync(file, 'utf8').split('\n').map((l) => l.replace(/\s+/g, '').replace('export', ''))
  .filter((l) => l.length > 3 && !/^(import|\/\/|\*|\/\*)/.test(l));

test('the app does not copy the website’s rules', () => {
  const site = new Set<string>();
  for (const f of files(WEB)) { const l = lines(f); for (let i = 0; i + RUN <= l.length; i++) site.add(l.slice(i, i + RUN).join('\n')); }
  const found: string[] = []; let total = 0;
  for (const f of files(APP)) {
    const l = lines(f); const copied = new Set<number>();
    for (let i = 0; i + RUN <= l.length; i++) if (site.has(l.slice(i, i + RUN).join('\n'))) for (let k = i; k < i + RUN; k++) copied.add(k);
    if (copied.size) { total += copied.size; found.push(`${path.relative(APP, f)}: ${copied.size}`); }
  }
  assert.ok(total <= LEFT, `${total} copied lines, at most ${LEFT}. Import them from web/src instead.\n${found.join('\n')}`);
});
