import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyReason, familiesOf, FIXED, languagesFile, listedPlaceFile, pagePaths, SOFTWARE_PATH } from './sitemap-paths.ts';
import { TRACKER_PATHS } from '../trackers/pages.ts';

test('r50 hotfix 2: the tracker pages are in the pages file while the product is on, never twice across files', () => {
  const on = pagePaths({ trackers: true, careers: ['/careers'] });
  for (const p of ['/trackers', '/trackers/install', '/trackers/kill-switch-for-car', '/trackers/turo-host-gps-tracker', '/chauffeur', '/list-your-car', SOFTWARE_PATH]) assert.ok(on.includes(p), p);
  assert.equal(new Set(on).size, on.length, 'no address twice');
  const off = pagePaths({ trackers: false, careers: [] });
  assert.ok(!off.some((p) => p.startsWith('/trackers')), 'the product switched off: no tracker page listed');
  assert.ok(off.includes(SOFTWARE_PATH) && FIXED.every((p) => off.includes(p)));
  const fam = familiesOf([{ path: '/events', lastmod: null }, { path: '/trackers', lastmod: null }, { path: '/rent-vs-own', lastmod: null }], [{ slug: 'ajax' }]);
  assert.deepEqual(fam.map((r) => r.path), ['/events', '/rent-vs-own', '/trackers/install/ajax']);
  assert.ok(!fam.some((r) => TRACKER_PATHS.includes(r.path)));
});

test('REQ-148: a sitemap that cannot be made names why: timeout, database or error', () => {
  assert.equal(busyReason({ message: 'canceling statement due to statement timeout', code: '57014' }), 'timeout');
  assert.equal(busyReason({ message: 'Database call sitemap_all gave up: the database is busy', code: '57014' }), 'timeout');
  assert.equal(busyReason({ message: 'relation does not exist', code: '42P01' }), 'database');
  assert.equal(busyReason(new TypeError('x is undefined')), 'error');
  assert.equal(busyReason(null), 'error');
});

test('REQ-148: every sitemap route logs a failure under its own file name, never the bare /sitemap', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const app = new URL('../../app/', import.meta.url);
  const routes = readdirSync(app, { recursive: true }).map(String).filter((f) => f.startsWith('sitemap') && f.endsWith('route.ts'));
  assert.ok(routes.length >= 15, `found ${routes.length} sitemap routes`);
  for (const f of routes) {
    const src = readFileSync(new URL(f, app), 'utf8');
    for (const call of src.match(/guarded\([\s\S]*?\);/g) ?? []) assert.match(call, /,\s*[`'"]\/[^`'"]*[`'"]\)\s*;$/, `${f}: ${call}`);
  }
});

test('REQ-148: the sitemap rows come from the stored rows outside the local stack', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./sitemap.ts', import.meta.url), 'utf8');
  assert.match(src, /rpc\('sitemap_all_stored'/);
});

test('REQ-167: a place sitemap file the database no longer lists is not answered', () => {
  const files = [{ file: 'rental.car-rental.1' }, { file: 'detailing.car-detailing.2' }];
  assert.ok(listedPlaceFile(files, 'rental.car-rental.1.xml'));
  assert.ok(!listedPlaceFile(files, 'rental.car-rental.3.xml'), 'a range of places in regions that are off');
  assert.ok(!listedPlaceFile(files, 'rental.car-hire.1.xml'), 'a synonym term or a term switched off');
  assert.ok(!listedPlaceFile([], 'rental.car-rental.1.xml'));
});

test('REQ-167: the languages file: a failed read answers 503 (it throws to guarded), 404 only when no language is ready', async () => {
  const busy = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
  await assert.rejects(languagesFile(() => Promise.reject(busy), () => 1), (e) => busyReason(e) === 'timeout');
  assert.equal(await languagesFile(async () => ({ languages: [] }), (l) => l.languages.length), null);
  assert.deepEqual(await languagesFile(async () => ({ languages: ['fr'] }), (l) => l.languages.length), { languages: ['fr'] });
  const src = (await import('node:fs')).readFileSync(new URL('./sitemap.ts', import.meta.url), 'utf8');
  assert.match(src, /languagesFile\(\(\) => languagesRead\(\),/, 'the file reads without a catch that would turn an error into 404');
  // 5430: the stored list first; not stored, the live read, which throws on a failure (no catch)
  assert.match(src, /const languagesRead = \(index = false\) => storedOr<unknown>\('sitemap_languages', \(\) => memo\('sitemap_languages', \(\) => rpc\('sitemap_languages', \{\}, SR\)\), index \? async \(\) => NO_LANGS : undefined\)/);
});
