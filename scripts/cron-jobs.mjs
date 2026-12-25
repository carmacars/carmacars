#!/usr/bin/env node
// REQ-1059 (Dec 12): every scheduled job runs once on the test database, and no format() string uses a specifier PostgreSQL
// does not have. 6674 wrote format('Not opened. %.0s%s', ...) into app.job_staff_alerts: PostgreSQL format() has no
// precision, so from the deploy on the job failed every minute and the owner got "Scheduled job failed". The tests only read
// the function's text; nothing ran the job.
//
//   node scripts/cron-jobs.mjs --check   the format() lint over supabase/migrations (CI fast checks)
//   node scripts/cron-jobs.mjs --sql     the SQL that runs every pg_cron job of the migrations once, each in its own
//                                        subtransaction, all rolled back at the end; a failed job prints CRON-JOB-FAILED
//                                        (scripts/test.sh reads it and records a failed assertion)
//   node scripts/cron-jobs.mjs --list    the jobs (name and command), as the migrations leave them
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'supabase/migrations');

// a SQL string literal at s[i]: '...' (with '' inside) or $tag$...$tag$
export function literal(s, i) {
  if (s[i] === "'") {
    let j = i + 1, v = '';
    for (;;) {
      const k = s.indexOf("'", j);
      if (k < 0) return null;
      v += s.slice(j, k);
      if (s[k + 1] === "'") { v += "'"; j = k + 2; } else return { v, end: k + 1 };
    }
  }
  const m = /^\$([A-Za-z_]\w*)?\$/.exec(s.slice(i, i + 64));
  if (!m) return null;
  const close = s.indexOf(m[0], i + m[0].length);
  return close < 0 ? null : { v: s.slice(i + m[0].length, close), end: close + m[0].length };
}

/** The pg_cron jobs the migrations leave, in order: a later schedule of a name replaces it, unschedule removes it. */
export function cronJobs(files) {
  const jobs = new Map();
  for (const [f, s] of files) {
    for (const m of s.matchAll(/cron\.(schedule|unschedule)\(\s*/g)) {
      let i = m.index + m[0].length;
      const args = [];
      for (let n = 0; n < 3; n++) {
        const l = literal(s, i);
        if (!l) break;
        args.push(l.v); i = l.end;
        const c = /^\s*,\s*/.exec(s.slice(i));
        if (!c) break;
        i += c[0].length;
      }
      if (m[1] === 'unschedule') { if (args[0]) jobs.delete(args[0]); } else if (args.length === 3) jobs.set(args[0], { command: args[2], file: f });
    }
  }
  return jobs;
}

// PostgreSQL format(): %[position$][flags][width]type, type s, I, L or %; flags only '-'; width digits, * or *n$
const SPEC = /%(?:%|(?:\d+\$)?-?(?:\d+|\*(?:\d+\$)?)?[sIL])/y;
/** Specifiers in a format string PostgreSQL rejects ("unrecognized format() type specifier"). */
export function badSpecifiers(fmt) {
  const bad = [];
  for (let i = fmt.indexOf('%'); i >= 0; i = fmt.indexOf('%', i)) {
    SPEC.lastIndex = i;
    const m = SPEC.exec(fmt);
    if (m) { i += m[0].length; continue; }
    bad.push(fmt.slice(i, i + 4));
    i += 1;
  }
  return bad;
}

/** The format strings of every format( ... ) call, also inside function bodies and patch fragments ($tag$...$tag$), that use
 * a specifier PostgreSQL rejects. A call whose quotes do not close inside its text (a fragment) is skipped. */
export function formatProblems(name, s, offset = 0, out = []) {
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '-' && s[i + 1] === '-') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; continue; }
    if (ch === '$' && /^\$([A-Za-z_]\w*)?\$/.test(s.slice(i, i + 64)) && !/\w/.test(s[i - 1] ?? '')) {
      const l = literal(s, i);
      if (!l) break;
      const tag = /^\$([A-Za-z_]\w*)?\$/.exec(s.slice(i, i + 64))[0];
      formatProblems(name, l.v, offset + i + tag.length, out);
      i = l.end; continue;
    }
    if (ch === "'") {
      const l = literal(s, i);
      if (!l) break;
      // a printf precision (%.0s, %5.2f) anywhere: PostgreSQL format() has none, and a fragment of a patch (6674) holds
      // its format string without the format( call around it
      const p = /%-?\d*\.\d+[sILdf]/.exec(l.v);
      if (p && !l.v.includes('\n')) out.push(`${name}: string '${l.v.slice(0, 80)}' has "${p[0]}": PostgreSQL format() has no precision (only %s, %I, %L, %%, with n$, - and a width)`);
      i = l.end; continue;
    }
    const m = /^format\(/i.exec(s.slice(i, i + 7));
    if (m && !/[\w.]/.test(s[i - 1] ?? '')) {
      let depth = 1, j = i + 7;
      const lits = [];
      while (j < s.length && depth > 0) {
        const c = s[j];
        if (c === "'") { const l = literal(s, j); if (!l) { depth = -1; break; } lits.push(l.v); j = l.end; continue; }
        if (c === '(') depth++; else if (c === ')') depth--;
        j++;
      }
      if (depth === 0) {
        for (const v of lits) {
          if (v.includes('\n') || !/%(?:\d+\$)?-?\d*[sIL]/.test(v)) continue; // not a format string (a LIKE pattern, a plain text)
          const bad = badSpecifiers(v);
          if (bad.length) out.push(`${name}: format string '${v.slice(0, 80)}' has ${bad.map((b) => `"${b}"`).join(', ')}, which PostgreSQL format() does not have (only %s, %I, %L, %%, with n$, - and a width)`);
        }
      }
      i += 7; continue;
    }
    i++;
  }
  return out;
}

// applied migrations are never edited: one whose bad string a later migration replaced is named here with that migration
const REPLACED = { '6674_req1087_text_leads_once_one_alert.sql': '6700 (the Sales thread hotfix of Dec 12)' , '6700_req1087_fix_not_opened_format.sql': 'it quotes the bad string it replaces' };

const sqlLit = (v) => `'${v.replace(/'/g, "''")}'`;
/** One rolled back transaction that runs each job in its own subtransaction and prints the ones that fail. */
export function runSql(jobs) {
  const rows = [...jobs].map(([name, j]) => `(${sqlLit(name)}, ${sqlLit(j.command)})`).join(',\n  ');
  return `-- generated by scripts/cron-jobs.mjs --sql
begin;
-- the whole run: carmacars-notify-events works off every event the base tests left (about 350, 85 s locally, over
-- 120 s on a CI runner: train 4z5 timed out here with no job at fault), so the limit is for a hung job, not a slow one
set local statement_timeout = '600s';
do $cron$
declare r record; n int := 0; bad int := 0; t0 timestamptz;
begin
  for r in select * from (values
  ${rows}
  ) j(name, command) loop
    begin
      t0 := clock_timestamp();
      execute r.command;
      n := n + 1;
      if clock_timestamp() - t0 > interval '20 seconds' then
        raise notice 'CRON-JOB-SLOW % took % s', r.name, round(extract(epoch from clock_timestamp() - t0)::numeric, 1);
      end if;
    exception when others then
      -- a job that needs what a test database does not have (pg_net, http) is not a defect of the job
      if sqlstate in ('3F000', '42883') and r.command ~ '\\m(net|http)\\.' then continue; end if;
      bad := bad + 1;
      raise warning 'CRON-JOB-FAILED % | % | %', r.name, sqlstate, replace(sqlerrm, E'\\n', ' ');
    end;
  end loop;
  raise notice 'CRON-JOBS-RAN % of %, % failed', n, n + bad, bad;
end $cron$;
rollback;
`;
}

function migrations() {
  return readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, readFileSync(path.join(DIR, f), 'utf8')]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] ?? '--check';
  const files = migrations();
  if (mode === '--sql') process.stdout.write(runSql(cronJobs(files)));
  else if (mode === '--self-test') {
    const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`self-test: ${what}: got ${JSON.stringify(a)}`); process.exit(1); } };
    eq(badSpecifiers('Not opened. %.0s%s'), ['%.0s'], '6674 precision');
    eq(badSpecifiers('%s %I %L %% %1$s %-10s %*s %3$-5I'), [], 'valid specifiers');
    eq(formatProblems('x', "select format('%s and %d', a, b)").length, 1, 'a bad type in a format call');
    eq(formatProblems('x', "$o$case when b like '%Sent to All %' then 'Not opened. %.0s%s' else 'x' end$o$").length, 1, 'a fragment');
    eq(formatProblems('x', "select format('%s', a) where b like '%sales%'").length, 0, 'a LIKE pattern');
    eq([...cronJobs([['1.sql', "select cron.schedule('a', '* * * * *', 'select app.job_a()'); select cron.schedule('b', '* * * * *', $$select 1$$);"],
      ['2.sql', "select cron.unschedule('b'); select cron.schedule('a', '*/5 * * * *', 'select app.job_a2()');"]])].map(([k, v]) => [k, v.command]),
      [['a', 'select app.job_a2()']], 'schedule, replace, unschedule');
    console.log('cron-jobs self-test passed');
  } else if (mode === '--list') for (const [k, v] of cronJobs(files)) console.log(`${k}\t${v.command.replace(/\s+/g, ' ')}`);
  else {
    const problems = files.filter(([f]) => !REPLACED[f]).flatMap(([f, s]) => formatProblems(f, s));
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
    console.log(`cron-jobs: ${cronJobs(files).size} scheduled jobs, every format() string valid`);
  }
}
