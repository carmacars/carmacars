import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK_GUARD_SCRIPT, RELOAD_KEY } from './chunk-guard.ts';
import { decide } from './new-version.ts';

// A fake window: the guard's listeners, a session store, fetch and reload counted.
function fakeWindow(stored: Record<string, string> = {}, keeps = true) {
  const on: Record<string, Array<(e: unknown) => void>> = {};
  const w = {
    location: { href: 'https://carmacars.ca/cars/x#dates', origin: 'https://carmacars.ca', reloads: 0, reload() { this.reloads++; } },
    sessionStorage: { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { if (!keeps) throw new Error('no storage'); stored[k] = v; } },
    fetches: [] as Array<[string, RequestInit]>,
    fetch(u: string, o: RequestInit) { this.fetches.push([u, o]); return Promise.resolve(); },
    setTimeout: () => 0,
    performance: { getEntriesByType: () => [] as unknown[] },
    addEventListener(t: string, f: (e: unknown) => void) { (on[t] ??= []).push(f); },
    fire(t: string, e: unknown) { for (const f of on[t] ?? []) f(e); }
  };
  new Function('window', CHUNK_GUARD_SCRIPT)(w);
  return { w, stored };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('a missing chunk of this site reloads the page once, fresh from the server', async () => {
  const { w, stored } = fakeWindow();
  w.fire('error', { target: { tagName: 'SCRIPT', src: 'https://carmacars.ca/_next/static/chunks/app/x-1a2b.js' } });
  await tick();
  assert.equal(w.fetches.length, 1);
  assert.equal(w.fetches[0]![1].cache, 'reload');
  assert.equal(w.location.reloads, 1);
  assert.ok(Number(stored[RELOAD_KEY]) > 0);
  w.fire('error', { target: { tagName: 'LINK', rel: 'stylesheet', href: '/_next/static/css/a.css' } });
  await tick();
  assert.equal(w.location.reloads, 1, 'never twice');
  const b = fakeWindow({}, false);
  b.w.fire('error', { target: { tagName: 'SCRIPT', src: 'https://carmacars.ca/_next/static/chunks/app/x-1a2b.js' } });
  await tick();
  assert.equal(b.w.location.reloads, 0, 'a browser that keeps no mark would reload for ever (REQ-1343)');
});

test('a chunk error on a client navigation reloads; other errors do not', async () => {
  const a = fakeWindow();
  a.w.fire('unhandledrejection', { reason: { name: 'Error', message: 'boom' } });
  a.w.fire('error', { target: a.w, message: 'TypeError: x is undefined' });
  a.w.fire('error', { target: { tagName: 'SCRIPT', src: 'https://js.stripe.com/v3/' } });
  a.w.fire('error', { target: { tagName: 'IMG', src: '/_next/static/media/x.png' } });
  await tick();
  assert.equal(a.w.location.reloads, 0);
  a.w.fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 123 failed.' } });
  await tick();
  assert.equal(a.w.location.reloads, 1);
});

test('a reload in the last 10 minutes: no second one (a real outage never loops)', async () => {
  const { w } = fakeWindow({ [RELOAD_KEY]: String(Date.now() - 9 * 60_000) });
  w.fire('error', { target: { tagName: 'SCRIPT', src: '/_next/static/chunks/main.js' } });
  await tick();
  assert.equal(w.location.reloads, 0);
});

test('at load, a /_next/static file answered 404 reloads', async () => {
  const { w } = fakeWindow();
  w.performance.getEntriesByType = () => [{ name: 'https://carmacars.ca/_next/static/chunks/old.js', responseStatus: 404 }];
  w.fire('load', {});
  await tick();
  assert.equal(w.location.reloads, 1);
});

test('r46: a server action of an older deploy (Next 16 words) reloads the page once', async () => {
  const a = fakeWindow();
  a.w.fire('unhandledrejection', { reason: { name: 'UnrecognizedActionError', message: 'Server Action "7f3a9c" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action' } });
  await tick();
  assert.equal(a.w.location.reloads, 1);
});

// Dec 12: a page of an older build after a deploy (new-version.ts, components/NewVersion)

const base = { mine: 'a1', live: 'a1', typing: false, dialog: false, hidden: false };
test('new version: the same build or an unknown live build does nothing', () => {
  assert.equal(decide(base), 'none');
  assert.equal(decide({ ...base, live: null }), 'none');
  assert.equal(decide({ ...base, mine: '' , live: 'b2' }), 'none');
});
test('new version: a new build reloads when nothing would be lost, else shows the notice', () => {
  assert.equal(decide({ ...base, live: 'b2' }), 'reload');
  assert.equal(decide({ ...base, live: 'b2', typing: true }), 'notice');
  assert.equal(decide({ ...base, live: 'b2', dialog: true }), 'notice');
  assert.equal(decide({ ...base, live: 'b2', hidden: true }), 'notice');
  // REQ-1343: a kept copy of the old build came back after the reload; it reloaded on every tap
  assert.equal(decide({ ...base, live: 'b2', tried: 'b2' }), 'notice');
  assert.equal(decide({ ...base, live: 'c3', tried: 'b2' }), 'reload', 'the next deploy may reload once again');
});

// REQ-422: on the company's server an earlier build's files stay beside the new build's for the window, then go
test('earlier builds\' static files are kept 8 days across deploys, then removed', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { keepAssets } = await import('./platform/kept-assets.ts');
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-'));
  const build = (name: string, file: string) => { const d = path.join(t, name, 'chunks'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, file), file); return path.join(t, name); };
  const kept = path.join(t, 'kept');
  const day = 86_400_000, t0 = Date.parse('2026-12-01T15:00:00Z');
  assert.deepEqual(keepAssets(build('a', 'old.js'), kept, 8, t0), { kept: 1, restored: 0, removed: 0 });
  const b = build('b', 'new.js');
  assert.deepEqual(keepAssets(b, kept, 8, t0 + 2 * day), { kept: 1, restored: 1, removed: 0 });
  assert.equal(fs.readFileSync(path.join(b, 'chunks', 'old.js'), 'utf8'), 'old.js');
  const c = build('c', 'newer.js');
  assert.deepEqual(keepAssets(c, kept, 8, t0 + 9 * day), { kept: 1, restored: 1, removed: 1 });
  assert.ok(!fs.existsSync(path.join(c, 'chunks', 'old.js')) && fs.existsSync(path.join(c, 'chunks', 'new.js')));
  assert.equal(keepAssets(c, undefined), null);
  fs.rmSync(t, { recursive: true, force: true });
});

test('REQ-1302: an answer that stopped before the page woke up reloads it once; after that the page handles it', async () => {
  const message = 'Minified React error #412; visit https://react.dev/errors/412';
  for (const [awake, reloads] of [[false, 1], [true, 0]] as const) for (const kind of ['error', 'unhandledrejection']) {
    const { w } = fakeWindow();
    if (awake) (w as { __ccKeep?: () => void }).__ccKeep = () => undefined;
    w.fire(kind, kind === 'error' ? { target: w, message: `Uncaught Error: ${message}` } : { reason: new Error(message) });
    await tick();
    assert.equal(w.location.reloads, reloads);
  }
});
