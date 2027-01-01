// Every page type of a build, read from its own code (src/app/**/page.tsx), so the report can say what was NOT opened, and the
// links that the test copy wrote into its emails, texts and alerts, so those are opened too.
import { execFileSync } from 'node:child_process'; import { readdirSync } from 'node:fs'; import { join } from 'node:path';
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? (/^(_|node_modules)/.test(f.name) ? [] : files(join(d, f.name))) : /^page\.(tsx|ts|jsx|js)$/.test(f.name) ? [d] : []));
const weight = (r) => r.split('/').slice(1).map((x) => (x.startsWith('[[') ? 0 : x.startsWith('[...') ? 1 : x.startsWith('[') ? 2 : 3)).join('');
/** The page types under one folder, the plainest first: /staff/orders before /staff/[id]. */
export const routes = (app) => [...new Set(files(app).map((d) => `/${d.slice(app.length).split('/').filter((x) => x && !/^(\(.*\)|@.*)$/.test(x)).join('/')}`))].sort((a, b) => weight(b).localeCompare(weight(a)) || a.localeCompare(b));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rx = new Map(); const regex = (r) => { if (!rx.has(r)) rx.set(r, new RegExp(`^${r.split('/').slice(1).filter(Boolean).map((x) => (x.startsWith('[[...') ? '(?:/.+)?' : x.startsWith('[...') ? '/.+' : x.startsWith('[') ? '/[^/]+' : `/${esc(x)}`)).join('') || '/'}/?$`)); return rx.get(r); };
/** The page type of an address, or '' when the build has none. */
export const typeOf = (path, list) => { let p = path.split(/[?#]/)[0]; try { p = decodeURIComponent(p); } catch { /* as it is */ } return list.find((r) => regex(r).test(p)) ?? ''; };

const ask = (url) => (q) => execFileSync('psql', ['-X', '-Atq', url, '-c', q], { encoding: 'utf8', maxBuffer: 1 << 27, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const q = (s) => s.split('.').map((x) => `"${x}"`).join('.');
/** Addresses worth opening beside the ones pages link to: [{ p, from }]. `pg` is a Postgres server (every database on it is read). */
export function addresses(pg, list, each = 3) {
  const out = new Map(); const per = new Map(); const put = (p, from) => { const t = typeOf(p, list); if (!t || /^\/(api|auth|_next|internal)\b/.test(p) || out.has(p)) return; const n = per.get(`${t}|${from}`) ?? 0; if (n >= each) return; per.set(`${t}|${from}`, n + 1); out.set(p, from); };
  for (const r of list) if (!r.includes('[')) put(r, 'its own address');
  let dbs = []; try { dbs = ask(`${pg}/postgres`)(`select datname from pg_database where not datistemplate`).split('\n').filter(Boolean); } catch { return [...out].map(([p, from]) => ({ p, from })); }
  for (const db of dbs) { const sql = ask(`${pg}/${db}`); let cols; try { cols = sql(`select c.table_schema || '.' || c.table_name || '|' || c.column_name || '|' || c.data_type from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where t.table_type = 'BASE TABLE' and c.table_schema not in ('pg_catalog','information_schema','auth','storage','cron','net','vault','extensions')`).split('\n').filter(Boolean).map((l) => l.split('|')); } catch { continue; }
    for (const [t, c, type] of cols) if (/outbox|notif|email|alert|todo|task|inbox|push|sms|text_|reminder|announce/.test(t) && /^(text|character varying|json|jsonb)$/.test(type)) {
      try { for (const h of sql(`select distinct m[1] from (select ${q(c)}::text v from ${q(t)} limit 3000) s, regexp_matches(v, '(?:https?://[^/"''\\s<>\\\\]+)?(/[A-Za-z][A-Za-z0-9_./~-]*(?:[?][A-Za-z0-9_=&%.;-]+)?)', 'g') m limit 5000`).split('\n')) if (h) put(h.replace(/&amp;/g, '&').replace(/[.]+$/, ''), `sent: ${t}`); } catch { /* a table that cannot be read says nothing */ }
    }
    // a page of one thing (/staff/quotes/[id]): the newest rows of the tables that carry its name
    for (const r of list) { const parts = r.split('/').slice(1); const at = parts.findIndex((x) => x.startsWith('[')); if (at < 1 || parts.filter((x) => x.startsWith('[')).length !== 1 || /\.\.\./.test(r)) continue; const key = parts[at].slice(1, -1).replace(/\W/g, ''); const word = parts[at - 1].replace(/ies$/, 'y').replace(/s$/, '').replace(/-/g, '_');
      const tabs = [...new Set(cols.filter(([t, c]) => t.split('.')[1].includes(word) && (c === key || (c === 'id' && !/token|slug|handle|code/.test(key)))).map(([t, c]) => `${t}|${c}`))].sort((a, b) => a.length - b.length).slice(0, 5);
      for (const x of tabs) { const [t, c] = x.split('|'); try { for (const v of sql(`select ${q(c)}::text from ${q(t)} where ${q(c)} is not null order by ctid desc limit 2`).split('\n')) if (v && v.length < 90) put(`/${parts.map((y, i) => (i === at ? encodeURIComponent(v) : y)).join('/')}`, `a row of ${t}`); } catch { /* not readable */ } } }
  }
  return [...out].map(([p, from]) => ({ p, from }));
}
