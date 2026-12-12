#!/usr/bin/env node
// REQ-1075: the reverse-order pass of the database release tests (ci.yml db-order) finds a 99_ file that needs, or is broken by,
// another 99_ file. supabase/tests/order-leaks.txt lists the files known to do that today (one name a line, "#" comments). This
// check fails when a file NOT on the list fails in reverse order (a new leak), and says when a listed file now passes (remove it).
//
// A file not on the list is a WARNING until ORDER_LEAKS_STRICT=1 (set it in ci.yml db-order once the list is fixed and empty).
//   node scripts/check-order-leaks.mjs <log of scripts/test.sh with CARMACARS_TEST_ORDER=reverse> [more logs]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const known = new Set(readFileSync(join(ROOT, 'supabase/tests/order-leaks.txt'), 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean));
const ran = new Set(), failed = new Map();
for (const log of process.argv.slice(2)) {
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    const r = /^   (99_[\w.-]+\.sql)$/.exec(line); if (r) ran.add(r[1]);
    const f = /supabase\/tests\/(99_[\w.-]+\.sql):\d+: (?:WARNING:  FAIL|ERROR:)/.exec(line); if (f) failed.set(f[1], line.slice(0, 220));
    const e = /^ORDER-FILE-ERROR (99_[\w.-]+\.sql)$/.exec(line); if (e && !failed.has(e[1])) failed.set(e[1], 'the file stopped on an error');
  }
}
if (!ran.size) { console.log('::error title=order leak::no release file ran in the log: the reverse pass itself failed'); process.exit(1); }
// a file that says "-- slice-with: <file>" in its header declares the other file it needs; scripts/test-slices.mjs keeps the two in
// one slice and in order, so reverse order cannot judge it
const declared = (f) => { const p = join(ROOT, 'supabase/tests', f); return existsSync(p) && /^-- slice-with:/m.test(readFileSync(p, 'utf8').slice(0, 2000)); };
for (const f of [...failed.keys()]) if (declared(f)) failed.delete(f);
const fresh = [...failed.keys()].filter((f) => !known.has(f));
const healed = [...known].filter((f) => ran.has(f) && !failed.has(f));
console.log(`reverse order: ${ran.size} release files ran, ${failed.size} failed (${known.size} known)`);
for (const f of healed) console.log(`::notice title=order leak fixed::${f} now passes in reverse order: remove it from supabase/tests/order-leaks.txt`);
const strict = process.env.ORDER_LEAKS_STRICT === '1';
for (const f of fresh) console.log(`::${strict ? 'error' : 'warning'} title=order leak::${f} fails when the release tests run in reverse order: it needs, or is broken by, another 99_ file (${failed.get(f)})`);
if (fresh.length && strict) { console.log('A 99_ file must pass whatever ran before it (scripts/test.sh). Make its fixtures its own.'); process.exit(1); }
