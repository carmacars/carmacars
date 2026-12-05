import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN_HUBS, ADMIN_SECTIONS, STAFF_HUBS, STAFF_SECTIONS, type HubTab } from '../admin/hubs.ts';
import { GROUPS } from '../admin/nav-groups.ts';
import { STAFF_GROUPS } from './nav.ts';

// REQ-442: every Admin tool has a decision for each staff role in docs/staff/admin-tool-matrix.md.
const ROLES = ['cs', 'fleet', 'finance', 'sales', 'field'] as const;
const path = (h: string) => h.split('?')[0]!;
const md = readFileSync(new URL('../../../../docs/staff/admin-tool-matrix.md', import.meta.url), 'utf8');
const rows = new Map<string, string[]>();
for (const line of md.split('\n')) {
  if (!line.startsWith('| ') || /^\|\s*(Admin tool|---)/.test(line)) continue;
  const cells = line.split('|').slice(1, -1).map((c) => c.trim());
  rows.set(cells[0]!, cells.slice(1));
}

// the Admin tools: each page group, and each page of the Admin menu that is in no group
const adminTools = (() => {
  const inHub = new Set(ADMIN_HUBS.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => path(t.href))));
  const singles = new Set<string>();
  const add = (h: string | undefined) => { if (h && h.startsWith('/admin') && !inHub.has(path(h))) singles.add(path(h)); };
  for (const g of GROUPS) for (const l of g.links) add(l.href);
  for (const s of ADMIN_SECTIONS) for (const i of s.items) add(typeof i === 'string' ? (i.startsWith('/') ? i : undefined) : (i as HubTab).href);
  return [...ADMIN_HUBS.map((h) => h.key), ...[...singles].sort()];
})();

// the staff pages each role can open (the staff hubs and sections by function, and the field menu)
function pagesOf(role: (typeof ROLES)[number]): Set<string> {
  const out = new Set<string>();
  const add = (t: HubTab) => { if (!t.fns || t.fns.split(' ').includes(role)) out.add(path(t.href)); };
  for (const h of STAFF_HUBS) for (const t of [...h.tabs, ...(h.actions ?? [])]) add(t);
  for (const s of STAFF_SECTIONS) for (const i of s.items) if (typeof i !== 'string') add(i);
  if (role === 'field') for (const g of STAFF_GROUPS.filter((x) => x.key === 'field')) for (const l of g.links) { out.add(path(l.href)); for (const a of l.also ?? []) out.add(path(a)); }
  return out;
}

test('admin tool matrix: every Admin tool has a row, and no row is for a tool that is gone', () => {
  assert.ok(adminTools.length >= 30, `found ${adminTools.length} Admin tools`);
  assert.deepEqual(adminTools.filter((t) => !rows.has(t)), [], 'Admin tools with no row in docs/staff/admin-tool-matrix.md');
  assert.deepEqual([...rows.keys()].filter((r) => !adminTools.includes(r)), [], 'rows for tools the Admin menu no longer has');
});
test('admin tool matrix: each row decides every role, a yes names a page the role has, a no gives its reason', () => {
  const pages = ROLES.map((r) => pagesOf(r));
  const problems: string[] = [];
  for (const [tool, cells] of rows) {
    if (cells.length !== ROLES.length) { problems.push(`${tool}: ${cells.length} decisions, needs ${ROLES.length}`); continue; }
    cells.forEach((c, i) => {
      const yes = /^yes (\/\S+)$/.exec(c);
      if (yes) { if (!pages[i]!.has(path(yes[1]!))) problems.push(`${tool} / ${ROLES[i]}: ${yes[1]} is not in that role's menu`); }
      else if (!/^no: \S.{6,}$/.test(c)) problems.push(`${tool} / ${ROLES[i]}: "${c}" is neither "yes /page" nor "no: reason"`);
    });
  }
  assert.deepEqual(problems, []);
});
test('admin tool matrix: Sales has the visitors, the marketplace tool and its marketing tab', () => {
  const sales = (t: string) => rows.get(t)![ROLES.indexOf('sales')];
  assert.equal(sales('/admin/visitors'), 'yes /staff/visitors');
  assert.equal(sales('/admin/marketing/marketplace'), 'yes /staff/marketing');
  assert.equal(sales('ads'), 'yes /staff/marketing');
});
