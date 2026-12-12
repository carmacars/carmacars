import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// REQ-1075 (Dec 12): the Android release build ran out of memory in R8 ("Java heap space", 34 minutes in) on 15 apps-native runs
// from Dec 7 to 11. The prebuild plugin now sets the Gradle heap; this keeps it from being lowered or dropped unnoticed.
test('REQ-1075: the Android prebuild gives Gradle at least a 6 GB heap for R8', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../plugins/with-carmacars.js'), 'utf8');
  const m = /org\.gradle\.jvmargs[\s\S]*?-Xmx(\d+)([gm])/i.exec(src) ?? /-Xmx(\d+)([gm])[^\n]*\n[\s\S]*?org\.gradle\.jvmargs/i.exec(src);
  assert.ok(m, 'with-carmacars.js sets org.gradle.jvmargs with -Xmx');
  const mb = Number(m![1]) * ((m![2] ?? '').toLowerCase() === 'g' ? 1024 : 1);
  assert.ok(mb >= 6144, `the Gradle heap is ${mb} MB, R8 needs 6144`);
});
