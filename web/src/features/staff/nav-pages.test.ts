import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { ADMIN_HUBS, STAFF_HUBS, ADMIN_SECTIONS, STAFF_SECTIONS, STAFF_ACTIONS, type HubTab } from '../admin/hubs.ts';
import { staffNav } from './nav.ts';

// REQ-897 ("buttons under the menu don't work"): every address a menu, tab row, section row or page button points to must be a page
// that exists. A dynamic segment ([id]) matches any value. Pure file check, no server.
const APP = new URL('../../app/', import.meta.url).pathname;
function resolves(path: string): boolean {
  let dir = APP.replace(/\/$/, '');
  for (const seg of path.split('/').filter(Boolean)) {
    const direct = `${dir}/${seg}`;
    if (existsSync(direct)) { dir = direct; continue; }
    const dyn = readdirSync(dir).filter((d) => /^\[[a-z]+\]$/i.test(d)).map((d) => `${dir}/${d}`)[0];
    if (dyn) { dir = dyn; continue; }
    return false;
  }
  return ['page.tsx', 'page.ts', 'route.ts'].some((f) => existsSync(`${dir}/${f}`));
}
const tabs = (t: HubTab[] | undefined) => (t ?? []).map((x) => x.href.split('?')[0]!);

test('every hub tab, section page and action of Admin and staff opens a page', () => {
  const all = [
    ...[...ADMIN_HUBS, ...STAFF_HUBS].flatMap((h) => [...tabs(h.tabs), ...tabs(h.actions)]),
    ...[...ADMIN_SECTIONS, ...STAFF_SECTIONS].flatMap((s) => s.items.filter((i): i is HubTab => typeof i !== 'string').map((i) => i.href.split('?')[0]!)),
    ...tabs(STAFF_ACTIONS),
    ...['cs', 'fleet', 'finance', 'sales', 'growth', 'field'].flatMap((f) => staffNav([f], { manager: true }).flatMap((g) => g.links.map((l) => l.href.split('?')[0]!)))
  ].filter(Boolean);
  const dead = [...new Set(all)].filter((h) => !resolves(h));
  assert.deepEqual(dead, [], `menu addresses with no page: ${dead.join(', ')}`);
});
