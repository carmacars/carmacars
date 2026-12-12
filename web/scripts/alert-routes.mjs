// REQ-1085: the pages an alert may open (app.alert_routes): every page under web/src/app/admin and web/src/app/staff as a
// pattern. `node web/scripts/alert-routes.mjs` prints them for a migration that redefines app.alert_routes;
// web/src/features/alerts/types.test.ts fails when a page is missing from the newest definition.
import { readdirSync, existsSync } from 'node:fs';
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = join(dirname(fileURLToPath(import.meta.url)), '../src/app');
  console.log(pageRoutes(app).map((r) => `'${r}'`).join(',\n'));
}
