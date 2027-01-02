import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, callNumber, clock, filterOf, HALF_HOURS } from './types.ts';

// The staff Alerts feed and settings (migration 0466): the small helpers the list and the settings use.
test('a filter from the address, all when unknown', () => {
  assert.equal(filterOf('unread'), 'unread');
  assert.equal(filterOf('urgent'), 'urgent');
  assert.equal(filterOf('all'), 'all');
  assert.equal(filterOf('everything'), 'unread');
  assert.equal(filterOf(undefined), 'unread');
});

test('minutes of the day as a clock, and the half hours of the pickers', () => {
  assert.equal(clock(1260), '9:00 p.m.');
  assert.equal(clock(480), '8:00 a.m.');
  assert.equal(clock(0), '12:00 a.m.');
  assert.equal(clock(1439), '11:59 p.m.');
  assert.equal(HALF_HOURS.length, 48);
  assert.equal(HALF_HOURS[47], 1410);
});

test('how long ago, then the date in Toronto', () => {
  const now = Date.parse('2026-11-07T15:00:00Z');
  assert.equal(ago('2026-11-07T14:59:40Z', now), 'just now');
  assert.equal(ago('2026-11-07T14:55:00Z', now), '5 min ago');
  assert.equal(ago('2026-11-07T12:00:00Z', now), '3 h ago');
  assert.equal(ago('2026-11-02T15:00:00Z', now), 'Nov 2');
});

test('the Call button takes a phone number only', () => {
  assert.equal(callNumber('+16475550199'), '+16475550199');
  assert.equal(callNumber('4165550177'), '4165550177');
  assert.equal(callNumber('javascript:alert(1)'), null);
  assert.equal(callNumber('123'), null);
  assert.equal(callNumber(undefined), null);
});

// REQ-1088 (7534): an alert to a page missing from app.alert_routes falls back to the home page (Dec 12: the November money
// sync alert went nowhere because /admin/finance was added after the list was written). Every Admin and staff page is in it.
test('every Admin and staff page is a page an alert may open (app.alert_routes)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  // @ts-expect-error a plain .mjs script
  const { pageRoutes, staffPageFns } = await import('../../../scripts/alert-routes.mjs');
  const root = join(process.cwd(), process.cwd().endsWith('web') ? '..' : '.');
  const dir = join(root, 'supabase/migrations');
  const all = readdirSync(dir).filter((f: string) => f.endsWith('.sql')).sort().map((f: string) => readFileSync(join(dir, f), 'utf8'));
  const sql = all.filter((s: string) => s.includes('app.alert_routes()'));
  const listed = new Set(sql.flatMap((s: string) => [...s.matchAll(/'(\^\/[^']*)'/g)].map((m) => m[1])));
  const missing = (pageRoutes(join(root, 'web/src/app')) as string[]).filter((r) => !listed.has(r));
  assert.deepEqual(missing, [], 'add these pages to app.alert_routes in a new migration (see 7534)');
  // REQ-1529 (7950): who may open each staff page, so an alert never opens one its reader is refused ("This page has moved")
  // the newest full list, and what later migrations patched into it
  const fns = all.slice(Math.max(0, all.findLastIndex((s: string) => s.includes('function app.staff_page_fns(')))).filter((s: string) => s.includes('app.staff_page_fns(')).join('');
  const gates = (staffPageFns(join(root, 'web/src/app')) as Array<[string, string[]]>).map(([r, f]) => `('${r}', '{${f.join(',')}}')`);
  assert.deepEqual(gates.filter((g) => !fns.includes(g)), [], 'these staff pages changed who may open them: redefine app.staff_page_fns in a new migration (node web/scripts/alert-routes.mjs --staff)');
});
