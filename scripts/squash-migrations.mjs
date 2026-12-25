#!/usr/bin/env node
// Folds the applied migration history into one baseline (REQ-790). A fresh database (tests, CI, local) starts from the
// baseline, then runs the migrations after it. The live database never runs the baseline: versions 0001 to 0003 are in its
// history, and scripts/deploy/supabase.sh stops when a folded version is not.
//
//   node scripts/squash-migrations.mjs <database url> <last version folded in> [--apply]
//
// The database holds exactly the migrations up to that version, on the shim (supabase/tests/shim). Without --apply the
// three files go to ./baseline-out; with --apply they replace the folded files in supabase/migrations and the folded names
// go to supabase/migrations-folded.txt.
//   0001_baseline_schema.sql  roles, types, tables, functions
//   0002_baseline_data.sql    the rows the migrations wrote
//   0003_baseline_rules.sql   keys, indexes, triggers, policies, access rights, scheduled jobs
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { literal } from './cron-jobs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'supabase', 'migrations');
const FOLDED = join(ROOT, 'supabase', 'migrations-folded.txt');
const [url, last] = process.argv.slice(2);
if (!url || !/^\d{4}$/.test(last ?? '')) { console.error('usage: node scripts/squash-migrations.mjs <database url> <NNNN> [--apply]'); process.exit(2); }
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql') && f.slice(0, 4) <= last).sort();
const read = (f) => readFileSync(join(DIR, f), 'utf8');

/** pg_dump of one section as its statements, without its comment headers and session settings. */
function dump(section, ...more) {
  const text = run('pg_dump', ['-d', url, '--no-owner', `--section=${section}`, '--exclude-schema=auth', '--exclude-schema=test', '--inserts', '--rows-per-insert=500', ...more]);
  return text.split(/^--\n-- (?:Data for )?Name: /m).slice(1).map((b) => {
    const head = b.slice(0, b.indexOf('\n'));
    let body = b.slice(b.indexOf('\n--\n') + 4).trim();
    if (/Type: ACL/.test(head)) body = body.replace(/^SET SESSION AUTHORIZATION.*\n?/gm, '');
    return { head, body: body.replace(/\n*(?:--\n-- PostgreSQL database dump complete\n--[\s\S]*|\\(?:un)?restrict .*)$/g, '').trim() };
  }).filter((b) => b.body);
}

const SETTINGS = "set statement_timeout = 0;\nset check_function_bodies = false;\nset client_min_messages = warning;\nselect pg_catalog.set_config('search_path', '', false);\n";
const NOTE = `-- The baseline of migrations up to ${last} (REQ-790), written by scripts/squash-migrations.mjs. Do not edit: a change is a new migration.\n-- The live database ran the original files and never runs this one. Their text is in the git history (supabase/migrations-folded.txt).\n`;

// roles and their settings live outside the database, so pg_dump leaves them out
const roles = [];
for (const f of files) for (const m of read(f).matchAll(/^do (\$\w*\$)[\s\S]*?^end\s*\1;|^(?:create|alter) role [^;]*;|^grant \w+ to \w+;/gim)) {
  if (/\b(create|alter) role\b/i.test(m[0]) || /^grant/i.test(m[0])) roles.push(`-- from ${f}\n${m[0]}`);
}

const pre = dump('pre-data'), data = dump('data', '--exclude-table-data=public.audit_log'), post = dump('post-data');
const isAcl = (b) => /; Type: (DEFAULT )?ACL;/.test(b.head);

// nearly every function has the same rights (nobody but service_role): said once, the others one by one
const FN = /^FUNCTION /;
const usual = (b) => /^REVOKE ALL ON FUNCTION (.+) FROM PUBLIC;\nGRANT ALL ON FUNCTION (.+) TO service_role;$/.exec(b.body);
const acl = pre.filter((b) => isAcl(b) && /Type: ACL/.test(b.head));
const special = acl.filter((b) => !(FN.test(b.head) && usual(b)));
const sigs = run('psql', ['-XAt', '-d', url, '-c', "select set_config('search_path', '', false)", '-c', `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prokind = 'f'
   and coalesce(p.proacl::text, '') <> '{postgres=X/postgres,service_role=X/postgres}'
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`]).trim().split('\n').filter(Boolean);
const q = (v) => `'${v.replace(/'/g, "''")}'`;
const rights = `do $rights$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'public') and p.prokind = 'f'
      and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and n.nspname || '.' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')' <> all (array[
${sigs.map((s) => '        ' + q(s)).join(',\n')}
      ]::text[])
  loop
    execute format('revoke all on function %s from public', f.sig);
    execute format('grant all on function %s to service_role', f.sig);
  end loop;
end $rights$;`;

// the jobs, as the folded files leave them (a database without pg_cron skips them)
const jobs = new Map();
for (const f of files) {
  const s = read(f);
  for (const m of s.matchAll(/cron\.(schedule|unschedule)\(\s*/g)) {
    let i = m.index + m[0].length; const args = [];
    for (let n = 0; n < 3; n++) {
      const l = literal(s, i); if (!l) break;
      args.push(l.v); i = l.end;
      const c = /^\s*,\s*/.exec(s.slice(i)); if (!c) break;
      i += c[0].length;
    }
    if (m[1] === 'unschedule') { if (args[0]) jobs.delete(args[0]); } else if (args.length === 3) jobs.set(args[0], args);
  }
}
const cron = `do $cron$\nbegin\n  if to_regclass('cron.job') is null then return; end if;\n${[...jobs.values()].map((a) => `  perform cron.schedule(${a.map(q).join(', ')});`).join('\n')}\nend $cron$;`;

const join2 = (list) => list.map((b) => b.body).join('\n');
const out = {
  '0001_baseline_schema.sql': [roles.join('\n'), join2(pre.filter((b) => !isAcl(b)))],
  '0002_baseline_data.sql': [join2(data)],
  '0003_baseline_rules.sql': [join2(post), join2(pre.filter((b) => /DEFAULT ACL/.test(b.head))), join2(special), rights, cron]
};
const target = process.argv.includes('--apply') ? DIR : 'baseline-out';
if (target === DIR) {
  if (existsSync(FOLDED)) for (const f of ['0001_baseline_schema.sql', '0002_baseline_data.sql', '0003_baseline_rules.sql']) files.splice(files.indexOf(f), 1);
  appendFileSync(FOLDED, files.join('\n') + '\n');
  for (const f of files) rmSync(join(DIR, f));
} else mkdirSync(target, { recursive: true });
for (const [f, parts] of Object.entries(out)) {
  const text = `${NOTE}${SETTINGS}${parts.filter(Boolean).join('\n')}\n`;
  writeFileSync(join(target, f), text);
  console.log(`${f}: ${text.split('\n').length - 1} lines, ${(text.length / 1e6).toFixed(1)} MB`);
}
