import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recoveryFor } from './recover.ts';

const now = 1_800_000_000_000;
test('a page of an older deploy or a failed server render reloads once in 10 minutes at most (REQ-1343)', () => {
  for (const message of ['Failed to load chunk /_next/static/chunks/0abc.js from module 369363', 'Failed to find Server Action "7f3a". This request might be from an older or newer deployment.', 'ChunkLoadError: Loading chunk 812 failed.',
    'Minified React error #441; visit https://react.dev/errors/441 for the full message', 'An unexpected response was received from the server.', 'Failed to fetch']) {
    assert.equal(recoveryFor({ message }, 0, now), 'reload', message);
    assert.equal(recoveryFor({ message }, now - 9 * 60_000, now), 'none', `${message}: not twice`);
    assert.equal(recoveryFor({ message }, now - 601_000, now), 'reload');
  }
});
test('a bug in the page is shown, not reloaded', () => {
  assert.equal(recoveryFor({ message: "Cannot read properties of undefined (reading 'map')" }, 0, now), 'none');
  assert.equal(recoveryFor(null, 0, now), 'none');
});

import { causeOf, dialable, readContact, rememberContact, reloadIfStale, retryDelayS, STALE_BUILD } from './recover.ts';
test('r27b: the page says whose problem it is, retries with backoff and shows the contact', () => {
  assert.equal(causeOf({ message: 'Minified React error #441; visit https://react.dev/errors/441' }), 'server');
  assert.equal(causeOf({ message: 'Minified React error #412; visit https://react.dev/errors/412' }), 'server', 'the answer was cut off (REQ-1302)');
  assert.equal(causeOf({ message: 'error code: 504' }), 'server');
  assert.equal(causeOf({ message: 'Failed to fetch' }), 'server');
  assert.equal(causeOf({ message: 'Failed to find Server Action "x". This request might be from an older or newer deployment.' }), 'stale');
  assert.equal(causeOf({ message: "Cannot read properties of undefined (reading 'map')" }), 'device');
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(retryDelayS), [5, 10, 20, 40, 60, 60]);
  assert.deepEqual(readContact(null), { phone: '', email: 'contact@carmacars.ca' });
  // REQ-104: the number comes from Site settings; a page without the tag shows what this browser saw last
  const g = globalThis as unknown as Record<string, unknown>; const kept = new Map<string, string>(); const had = g.localStorage;
  Object.defineProperty(g, 'localStorage', { configurable: true, writable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } });
  rememberContact({ querySelector: () => ({ getAttribute: () => JSON.stringify({ phone: '416-555-0100', email: 'hello@example.test' }) }) });
  assert.deepEqual(readContact(null), { phone: '416-555-0100', email: 'hello@example.test' });
  Object.defineProperty(g, 'localStorage', { configurable: true, writable: true, value: had });
  const doc = { querySelector: () => ({ getAttribute: () => JSON.stringify({ phone: '416-555-0100', email: 'hello@example.test' }) }) };
  assert.deepEqual(readContact(doc), { phone: '416-555-0100', email: 'hello@example.test' });
  assert.equal(dialable('289-312-5991'), '+12893125991');
});

test('r46: Next 16\'s missing server action after a deploy is a stale page (reloads once, not a crash)', () => {
  const m = 'Server Action "7f3a9c" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action';
  assert.equal(causeOf({ message: m }), 'stale');
  assert.equal(recoveryFor({ message: m }, 0, now), 'reload');
  assert.equal(recoveryFor({ message: m }, now - 10_000, now), 'none');
  assert.ok(STALE_BUILD.test('UnrecognizedActionError x'));
  assert.equal(reloadIfStale(new Error(m)), false, 'outside a browser it never reloads');
});

// REQ-248: a forced error on a public page and on each portal shows the same panel: whose fault, retry, phone and email.
const src = (p: string) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('REQ-248: every page and portal error boundary draws the ErrorPanel', () => {
  for (const f of ['app/error.tsx', 'app/global-error.tsx']) assert.match(src(f), /<ErrorPanel /, f);
  for (const d of ['account', 'admin', 'investor', 'owner', 'staff']) assert.match(src(`app/${d}/error.tsx`), /PortalError|ErrorPanel/, d);
  assert.match(src('components/ui/PortalError.tsx'), /<ErrorPanel /);
});

test('REQ-248: the panel names whose fault it is, retries, and shows the phone and email', () => {
  const p = src('lib/client-error/ErrorPanel.tsx');
  assert.match(p, /This is on our side, not your device/);
  assert.match(p, /This page hit an error on your device/);
  assert.match(p, /What you typed is kept/);
  assert.match(p, /window\.location\.reload\(\)/);
  // REQ-1343: the automatic reload is guarded (once a path in 10 minutes, never without storage); all others are the person's tap
  assert.match(p, /catch \{ return; \}\n {2}window\.location\.reload\(\)/);
  assert.match(p, /if \(cameBack\(window\.location\.pathname\)\)/);
  assert.match(p, /href=\{`tel:\$\{tel\}`\}/);
  assert.match(p, /href=\{`mailto:\$\{contact\.email\}`\}/);
});

test('REQ-248: the cause, the retry wait and the contact come out right', () => {
  assert.equal(causeOf({ message: 'Timed out acquiring connection from connection pool' }), 'server');
  assert.equal(causeOf({ message: 'x is not a function' }), 'device');
  assert.ok(retryDelayS(3) > retryDelayS(0));
  assert.equal(dialable('(289) 312-5991'), '+12893125991');
  const meta = { querySelector: () => ({ getAttribute: (n: string) => (n === 'content' ? JSON.stringify({ phone: '289-312-5991', email: 'info@example.test' }) : null) }) };
  assert.equal(readContact(meta).phone, '289-312-5991');
});

test('REQ-1313: a dropped network is an answer with a sentence; any other error still goes to the error screen', async () => {
  const { isNetworkError, LOST_CONNECTION, orLost } = await import('./network.ts');
  for (const m of ['Load failed', 'Failed to fetch', 'The network connection was lost.']) assert.ok(isNetworkError(new TypeError(m)), m);
  assert.deepEqual(await orLost(Promise.reject(new TypeError('Load failed'))), { ok: false, code: 'network', message: LOST_CONNECTION });
  await assert.rejects(orLost(Promise.reject(new Error('Minified React error #418'))));
  // Approve on a dropped connection keeps the page: a refresh while offline replaced it with the browser's own error page
  assert.match(src('features/portal/OfferActions.tsx'), /r\.code !== 'network'\) router\.refresh/);
});
