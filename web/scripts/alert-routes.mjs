// REQ-1088: the pages an alert may open (app.alert_routes): every page under web/src/app/admin and web/src/app/staff as a
// pattern. `node web/scripts/alert-routes.mjs` prints them. web/src/features/alerts/types.test.ts fails when a page is in no
// migration: add it to app.alert_routes in a new migration, as 7534 does.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function pageRoutes(appDir, portals = ['admin', 'staff']) {
  const out = new Set();
  const walk = (dir, segs) => {
    if (existsSync(join(dir, 'page.tsx'))) {
      out.add('^/' + segs.map((s) => (s.startsWith('[[...') || s.startsWith('[...') ? '.+' : s.startsWith('[') ? '[^/]+' : esc(s))).join('/') + '$');
    }
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('_') || e.name.startsWith('@')) continue;
      walk(join(dir, e.name), e.name.startsWith('(') && e.name.endsWith(')') ? segs : [...segs, e.name]);
    }
  };
  for (const p of portals) walk(join(appDir, p), [p]);
  return [...out].sort();
}

// REQ-1529: who may open each staff page, read from the page's own gate (vaPage, staffCtx or requireStaff). A page with no gate
// here is open to everyone on staff. `node web/scripts/alert-routes.mjs --staff` prints them for app.staff_page_fns.
const OFFICE = ['cs', 'fleet', 'finance', 'sales', 'growth'];
export function staffPageFns(appDir) {
  const access = readFileSync(join(appDir, '../server/portal-access.ts'), 'utf8');
  const shared = Object.fromEntries([...access.slice(access.indexOf('STAFF_ONLY = {')).matchAll(/^ {2}(\w+): (\[[^\]]*\])/gm)].map((m) => [m[1], m[2]]));
  const fns = (s) => [...s.matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const out = [];
  const moved = [];
  const walk = (dir, segs) => {
    const file = join(dir, 'page.tsx');
    if (existsSync(file)) {
      const src = readFileSync(file, 'utf8');
      const gate = /(?:vaPage|staffCtx)\((?:'[^']*'|`[^`]*`)(?:, *(\[[^\]]*\]|STAFF_ONLY\.\w+))?\)/.exec(src);
      const who = gate ? (!gate[1] ? OFFICE : fns(gate[1].startsWith('[') ? gate[1] : shared[gate[1].slice(11)]))
        : /requireStaff\('field'/.test(src) ? ['field'] : /requireStaff\('va'/.test(src) ? OFFICE : null;
      // a page that only sends its reader on is for whoever may open the page it names last
      const on = who || !/redirect\(/.test(src) || /requireStaff/.test(src) ? null : [...src.matchAll(/'(\/staff\/[\w/-]+)/g)].at(-1)?.[1];
      if (on) moved.push([segs, on]);
      if (who) out.push(['^/' + segs.map((s) => (s.startsWith('[') ? '[^/]+' : esc(s))).join('/') + '$', [...who].sort()]);
    }
    for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) walk(join(dir, e.name), e.name.startsWith('(') ? segs : [...segs, e.name]);
  };
  walk(join(appDir, 'staff'), ['staff']);
  for (const [segs, on] of moved) { const to = out.find(([r]) => new RegExp(r).test(on)); if (to) out.push(['^/' + segs.map((s) => (s.startsWith('[') ? '[^/]+' : esc(s))).join('/') + '$', to[1]]); }
  // a fixed address before one with an id in it: /staff/quotes/new before /staff/quotes/[^/]+
  return out.sort((a, b) => a[0].split('[^/]+').length - b[0].split('[^/]+').length || (a[0] < b[0] ? -1 : 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = join(dirname(fileURLToPath(import.meta.url)), '../src/app');
  if (process.argv.includes('--staff')) console.log(staffPageFns(app).map(([r, f]) => `('${r}', '{${f.join(',')}}')`).join(',\n'));
  else console.log(pageRoutes(app).map((r) => `'${r}'`).join(',\n'));
}
