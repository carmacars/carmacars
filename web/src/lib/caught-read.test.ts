// REQ-542: a caught read failure is kept in the site's errors (BR-442 left no trace).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { caughtMessage, caughtWith } from './caught-read.ts';

test('a caught read is logged with the page, the read and the error, and the fallback is answered', async () => {
  const rows: Array<{ path: string; message: string }> = [];
  const caught = caughtWith(async (r) => { rows.push(r); });
  const v = await Promise.reject(new Error('canceling statement due to statement timeout')).catch(caught('/admin/visitors', 'live_visitors', null));
  assert.equal(v, null);
  assert.deepEqual(rows, [{ path: '/admin/visitors', message: 'GET read /admin/visitors: live_visitors: canceling statement due to statement timeout' }]);
});

test('a log that fails or throws never fails the page', async () => {
  const rejecting = caughtWith(async () => { throw new Error('db down'); });
  assert.deepEqual(await Promise.reject(new Error('x')).catch(rejecting('/p', 'r', [])), []);
  const throwing = caughtWith(() => { throw new Error('sync'); });
  assert.equal(await Promise.reject('plain').catch(throwing('/p', 'r', 0)), 0);
});

test('the line is one line and at most 500 characters', () => {
  const m = caughtMessage('/admin/visitors', 'live map pins layer', new Error(`a\n\nb ${'x'.repeat(900)}`));
  assert.ok(m.startsWith('GET read /admin/visitors: live map pins layer: a b x'));
  assert.equal(m.length, 500);
  // Dec 25: a connector link to a file that is not in storage is answered (404) before the storage link is asked for, never thrown
  const route = readFileSync(new URL('../app/api/connector/file/route.ts', import.meta.url), 'utf8');
  assert.ok(route.indexOf('s.exists(') > 0 && route.indexOf('s.exists(') < route.indexOf('s.signedDownloadUrl('));
});
