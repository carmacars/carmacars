#!/usr/bin/env node
// Migrations are history: once a migration is on main it has been (or will be) applied to the live database, and editing it
// changes nothing there while making a fresh database differ from the live one. A fix is a new migration. (r35 engineering
// rules, docs/engineering-rules.md.)
//
//   node scripts/check-migrations.mjs              names, unique numbers, and no migration on main changed or removed
//   MIGRATIONS_BASE=<ref> node scripts/check-migrations.mjs   compare with another ref (default origin/main)
//
// Checks: every file is NNNN_lower_snake.sql; no two share a number; every migration that exists on the base ref exists here
// with the same content. A branch that is behind main (main has newer migrations it has not merged) passes: only files
// present on both sides are compared. Without the base ref (no network, a shallow clone) the history check is skipped
// with a notice, never failed.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'supabase/migrations';
const BASE = process.env.MIGRATIONS_BASE || 'origin/main';
// REQ-1382: files whose wording changed once, each pinned to its exact new content
const WORDING = JSON.parse(readFileSync(join(ROOT, 'scripts/migrations-wording.json'), 'utf8')).files;
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const problems = [];
const files = readdirSync(join(ROOT, DIR)).filter((f) => f.endsWith('.sql')).sort();
const seen = new Map();
for (const f of files) {
  if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(f)) problems.push(`${f}: name must be NNNN_lower_snake.sql`);
  const n = f.slice(0, 4);
  if (seen.has(n)) problems.push(`${f}: number ${n} is also used by ${seen.get(n)}`);
  else seen.set(n, f);
}

// The migrations folded into the baseline (REQ-1378): their numbers stay used, and only they may be gone from the base ref.
// The live database ran each of them; it never runs the baseline (migrate() in scripts/deploy/supabase.sh).
const folded = new Set(readFileSync(join(ROOT, 'supabase/migrations-folded.txt'), 'utf8').split('\n').filter(Boolean));
const foldedNumbers = new Set([...folded].map((f) => f.slice(0, 4)));
const BASELINE = /^000[123]_baseline_(schema|data|rules)\.sql$/;
for (const f of files) if (foldedNumbers.has(f.slice(0, 4)) && !BASELINE.test(f)) problems.push(`${f}: number ${f.slice(0, 4)} belongs to a folded migration (supabase/migrations-folded.txt); take a new one`);

let base = null;
try { git('rev-parse', '--verify', '--quiet', `${BASE}^{commit}`); base = BASE; } catch {
  try { git('fetch', '--quiet', '--depth=1', 'origin', 'main'); git('rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}'); base = 'FETCH_HEAD'; } catch { base = null; }
}
let compared = 0;
if (base) {
  const blobs = (ref) => new Map(git('ls-tree', '-r', ref, '--', `${DIR}/`).split('\n').filter(Boolean).map((l) => {
    const [meta, path] = l.split('\t'); return [path, meta.split(' ')[2]];
  }));
  const before = blobs(base);
  const now = new Map(files.map((f) => [`${DIR}/${f}`, git('hash-object', `${DIR}/${f}`)]));
  let was = ''; try { was = git('show', `${base}:supabase/migrations-folded.txt`); } catch { /* before the first fold */ }
  const refolded = folded.size > was.split('\n').filter((f) => folded.has(f)).length;
  for (const [path, blob] of before) {
    if (!now.has(path) && folded.has(path.slice(DIR.length + 1))) continue;
    if (!now.has(path)) { problems.push(`${path}: on ${BASE} but removed or renamed here (an applied migration stays)`); continue; }
    // the next fold writes the baseline again: only together with more folded files
    if (refolded && BASELINE.test(path.slice(DIR.length + 1))) continue;
    compared++;
    if (now.get(path) !== blob && now.get(path) !== WORDING[path.slice(DIR.length + 1)]) problems.push(`${path}: changed since ${BASE}; write a new migration instead of editing an applied one`);
  }
} else {
  console.log(`notice: ${BASE} is not available here, so the history check was skipped`);
}

// REQ-1378 (Dec 25): the deploy publishes the guides from docs/guides/content (web/scripts/seed-guides.mjs). Each chapter in a
// migration was three copies of its text, 107,000 lines in a day. From 7800 on none carries one. And the live database's API
// refuses a file over about 3 MB ("Request body is too large"; the baseline is never sent to it).
for (const f of files) {
  if (BASELINE.test(f)) continue;
  const sql = readFileSync(join(ROOT, DIR, f), 'utf8');
  if (f.slice(0, 4) >= '7800' && /^select app\.guide_release_section\(/m.test(sql)) problems.push(`${f}: publishes guide chapters; delete that part, the deploy publishes what changed in docs/guides/content`);
  if (Buffer.byteLength(sql) > 2_600_000) problems.push(`${f}: over 2.6 MB, too big to send to the live database in one piece; split it`);
}

// The door (app.door) is 359 functions deep: every migration that renamed it and wrapped it added a level, and a confirmed
// assistant card passes it twice. One more level passed the server's 2 MB stack limit (Dec 24, 60_usage_guard_assistant.sql:
// "stack depth limit exceeded"). A new call is a branch at the start of the live door (pg_temp.door_add, 7377 and 7542).
for (const f of files) {
  if (f.slice(0, 4) >= '7446' && /alter function app\.door\s*\([^)]*\)\s*rename/i.test(readFileSync(join(ROOT, DIR, f), 'utf8')))
    problems.push(`${f}: renames and wraps app.door; add a branch at its start instead (door_add in 7542)`);
}

// A migration that adds a column to program_settings clears the transaction's cached settings row (0827) after the change:
// a later app.settings() in the same file would read the old row and fail with "malformed record literal" (deploy
// 46122920273, 5170). The fresh test database does not show it; the live data does. Checked from 5170 on.
for (const f of files) {
  if (f.slice(0, 4) < '5170') continue;
  const sql = readFileSync(join(ROOT, DIR, f), 'utf8');
  const re = /alter table (?:public\.)?program_settings\b[^;]*\badd column[^;]*;/gi;
  let m, last = -1;
  while ((m = re.exec(sql))) last = m.index + m[0].length;
  if (last >= 0 && !sql.slice(last).includes("set_config('app.settings_gen'"))
    problems.push(`${f}: adds a column to program_settings; after it add select set_config('app.settings_gen', gen_random_uuid()::text, true);`);
}

// REQ-795 (Dec 23): a section added to an academy path takes the portal from staff who had finished, unless they are
// grandfathered. 7393 forgot it, and a handover could not be given to its driver. From 7393 on, each section a migration adds
// to a path has app.academy_grandfather('<slug>') in that file or a later one. From 7447 the insert itself does it (REQ-1303).
const later = files.filter((f) => f.slice(0, 4) >= '7393' && f.slice(0, 4) < '7447').map((f) => [f, readFileSync(join(ROOT, DIR, f), 'utf8').replace(/^\s*--.*$/gm, '')]);
for (const [f, sql] of later) {
  const slugs = new Set([...sql.matchAll(/insert into academy_path_sections[^;]*?slug = '([a-z0-9-]+)'/g)].map((m) => m[1]));
  for (const slug of slugs)
    if (!later.some(([g, t]) => g >= f && t.includes(`app.academy_grandfather('${slug}')`)))
      problems.push(`${f}: adds the academy section ${slug} to a path; after its questions add select app.academy_grandfather('${slug}'); (REQ-795)`);
}

// REQ-1059 (Dec 23): the live program_settings keeps no column defaults (scripts/deploy/settings-defaults.sql), so a migration
// that reads one back works on the test database and fails on the live one. The two below ran before that.
for (const f of files) {
  if (/^(5630|7410)_/.test(f)) continue;
  const sql = readFileSync(join(ROOT, DIR, f), 'utf8').replace(/--[^\n]*/g, '');
  if (/pg_attrdef|column_default/i.test(sql) && /program_settings/i.test(sql))
    problems.push(`${f}: reads a column default of program_settings, which the live database does not have; write the value out, or read it from the settings row`);
  if (f.slice(0, 4) > '7400' && /insert\s+into\s+(?:public\.)?program_settings\s*\(/i.test(sql))
    problems.push(`${f}: inserts a settings row by a few columns, which the live database refuses (no defaults there); copy the current row, as app.admin_save does`);
}

// REQ-1059 (Dec 24): a migration is one transaction, so a table it alters stays locked until the file ends, and every page that
// reads it waits (7414 altered program_settings first and then updated guides and cars: 6 s, one page timed out). From 7440 on,
// what locks a table that exists already comes last; slow work goes before it, or in the next file when it needs the change.
const NAME = String.raw`(?:public\.|app\.)?"?(\w+)"?`;
const LOCKS = new RegExp(String.raw`^(?:alter table (?:if exists )?(?:only )?|truncate (?:table )?|(?:drop trigger|(?:create|alter|drop) policy) (?:if exists )?(?:"[^"]+"|\w+) on )${NAME}`, 'i');
const SLOW = /^(?:with\b[\s\S]*\b)?(?:update|delete from)\b|^insert into\b[\s\S]*\bfrom\b|^select app\.guide_release_section\b|^do\b[\s\S]*\b(?:update \w+(?: \w+)? set|delete from|insert into)\b/i;
/** The file's statements, without comments; a quoted or dollar-quoted text never splits one. */
export function statements(sql) {
  const out = []; let cur = '';
  for (const [t] of sql.matchAll(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|(\$\w*\$)[\s\S]*?\1|;|[^;'$/-]+|[\s\S]/g)) {
    if (t === ';') { out.push(cur); cur = ''; } else if (!/^(--|\/\*)/.test(t)) cur += t;
  }
  return [...out, cur].map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
}
/** The first slow statement that runs while a table locked before it stays locked, or null. */
export function slowUnderLock(sql) {
  const made = new Set(); let lock = null;
  for (const st of statements(sql)) {
    const c = new RegExp(`^create (?:unlogged )?table (?:if not exists )?${NAME}`, 'i').exec(st);
    if (c) { made.add(c[1].toLowerCase()); continue; }
    const l = LOCKS.exec(st);
    if (l && !made.has(l[1].toLowerCase())) lock ??= l[1];
    else if (lock && SLOW.test(st)) return { table: lock, statement: st.slice(0, 70) };
  }
  return null;
}
for (const f of files) {
  if (f.slice(0, 4) < (process.env.MIGRATIONS_LOCK_FROM || '7440')) continue;
  const bad = slowUnderLock(readFileSync(join(ROOT, DIR, f), 'utf8'));
  if (bad) problems.push(`${f}: locks ${bad.table} and then runs "${bad.statement}": pages that read ${bad.table} wait until the file ends. Put what locks a table last, or the slow part in the next file`);
}
// the check itself: the case that failed live, the right order, a table made in the file, and a lock word inside a function
for (const [sql, want] of [
  ["alter table program_settings add column a int; update vehicles set b = 1;", 'program_settings'],
  ["update vehicles set b = 1; alter table program_settings add column a int; select set_config('x', 'y', true);", null],
  ["create table t (a int); alter table t enable row level security; insert into t select 1 from vehicles;", null],
  ["drop trigger x on emails; create function f() returns void language sql as $f$ update a set b = 1; $f$;", null],
  ["drop trigger x on emails; -- why\nselect app.guide_release_section('a;b');", 'emails'],
]) if ((slowUnderLock(sql)?.table ?? null) !== want) problems.push(`check-migrations: the lock check read "${sql.slice(0, 50)}" wrong`);

if (problems.length) {
  console.log(problems.join('\n'));
  console.log(`MIGRATIONS CHECK FAILED: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`migrations ok: ${files.length} files, ${compared} compared with ${base ?? 'nothing'}`);
