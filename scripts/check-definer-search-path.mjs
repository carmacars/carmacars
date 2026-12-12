#!/usr/bin/env node
// A security definer function ends its search_path with pg_temp (supabase/tests/99_r48sec_security.sql, Dec 12 train 4w).
// That test runs in the database suite, 20 to 40 minutes into a train run; this check finds the same mistake in seconds, in
// the migrations a branch or train adds, so it can never again be the red run (REQ-1075).
//
//   node scripts/check-definer-search-path.mjs [--base <ref>]   default base: the first line of .github/train-base, else origin/main
//   node scripts/check-definer-search-path.mjs --self-test
//
// Each function's LAST definition counts (a later `create or replace` or `alter function ... set search_path` fixes an older
// one). It fails when that last definition is in a file the base ref does not have and is a security definer without a
// search_path that ends with pg_temp.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'supabase/migrations');
const strip = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
const norm = (n) => n.replace(/"/g, '').replace(/^(public|app)\./i, '').toLowerCase();
const endsPgTemp = (clause) => /search_path\s*(=|to)\s*([^;]*?)\s*(\bas\b|\blanguage\b|\bsecurity\b|\bstable\b|\bvolatile\b|\bimmutable\b|\bset\b|\bcost\b|\bparallel\b|;|$)/i.exec(clause)?.[2]?.split(',').pop().trim().replace(/['"]/g, '').toLowerCase() === 'pg_temp';

/** [{ name, definer, ok }] in file order: every create function and every alter function ... set search_path in one SQL text. */
export function readFunctions(sql) {
  const text = strip(sql), out = [];
  for (const m of text.matchAll(/create\s+(?:or\s+replace\s+)?function\s+((?:"?\w+"?\.)?"?\w+"?)\s*\(([\s\S]*?)\)\s+returns[\s\S]*?\b(?:as\s+\$|as\s+')/gi)) {
    const header = m[0];
    out.push({ name: norm(m[1]), definer: /security\s+definer/i.test(header), ok: endsPgTemp(header) });
  }
  for (const m of text.matchAll(/alter\s+function\s+((?:"?\w+"?\.)?"?\w+"?)[^;]*?(set\s+search_path[^;]*);/gi)) out.push({ name: norm(m[1]), alter: true, ok: endsPgTemp(m[2]) });
  return out;
}

export function findBad(files) { // files: [{ name, sql, isNew }] sorted
  const last = new Map();
  for (const f of files) for (const fn of readFunctions(f.sql)) {
    const prev = last.get(fn.name);
    if (fn.alter) { if (prev) last.set(fn.name, { ...prev, ok: fn.ok }); continue; }
    last.set(fn.name, { file: f.name, isNew: f.isNew, definer: fn.definer, ok: fn.ok });
  }
  return [...last].filter(([, v]) => v.isNew && v.definer && !v.ok).map(([name, v]) => `${v.file}: ${name} is security definer without a search_path ending in pg_temp`);
}

function selfTest() {
  const sql = (h) => `create or replace function public.f_x(a int) returns int language sql security definer ${h} as $$ select 1 $$;`;
  const cases = [
    [sql(''), 1], [sql('set search_path = public'), 1], [sql('set search_path = public, pg_temp'), 0],
    [sql('set search_path to public, pg_temp'), 0], [sql('set search_path = pg_temp, public'), 1],
    [`create function f_y() returns int language sql set search_path = public as $$ select 1 $$;`, 0]
  ];
  let bad = 0;
  for (const [s, want] of cases) { const got = findBad([{ name: 't.sql', sql: s, isNew: true }]).length; if (got !== want) { console.error(`self-test: wanted ${want} finding(s), got ${got} for: ${s}`); bad++; } }
  const fixed = findBad([{ name: 'a.sql', sql: sql(''), isNew: true }, { name: 'b.sql', sql: 'alter function public.f_x(int) set search_path = public, pg_temp;', isNew: true }]);
  if (fixed.length) { console.error('self-test: a later alter function did not clear the finding'); bad++; }
  console.log(bad ? 'self-test FAILED' : 'self-test ok');
  return bad ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) process.exit(selfTest());
  const i = process.argv.indexOf('--base');
  let base = i > 0 ? process.argv[i + 1] : '';
  if (!base && existsSync(join(ROOT, '.github/train-base'))) base = readFileSync(join(ROOT, '.github/train-base'), 'utf8').split('\n')[0].trim();
  base ||= 'origin/main';
  let onBase;
  try { onBase = new Set(execFileSync('git', ['ls-tree', '--name-only', base, 'supabase/migrations/'], { cwd: ROOT, encoding: 'utf8' }).split('\n').map((p) => p.split('/').pop()).filter(Boolean)); }
  catch { console.log(`definer search_path: base ${base} not available here, check skipped`); process.exit(0); }
  const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(DIR, name), 'utf8'), isNew: !onBase.has(name) }));
  const bad = findBad(files);
  if (bad.length) { for (const b of bad) console.error(`::error title=definer search_path::${b}`); console.error('End a security definer function with: set search_path = public, pg_temp (supabase/tests/99_r48sec_security.sql)'); process.exit(1); }
  console.log(`definer search_path ok (${files.filter((f) => f.isNew).length} migrations new since ${base})`);
}
