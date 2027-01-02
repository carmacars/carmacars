import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitScale, sourceKind, sourceProblem } from './formats.ts';
import { once, TURN_MS, inTurn } from './once.ts';
import { Outbox, Refused, type Entry, type Store } from './outbox-core.ts';

test('every common format is known by its type or its name', () => {
  assert.equal(sourceKind({ type: 'image/jpeg', name: 'a.jpg' }), 'jpeg');
  assert.equal(sourceKind({ type: 'image/png', name: 'a.png' }), 'png');
  assert.equal(sourceKind({ type: 'image/heic', name: 'IMG_0001.HEIC' }), 'heic');
  assert.equal(sourceKind({ type: '', name: 'IMG_0001.HEIC' }), 'heic');
  assert.equal(sourceKind({ type: 'image/heif', name: 'x' }), 'heic');
  assert.equal(sourceKind({ type: 'image/webp', name: 'x.webp' }), 'webp');
  assert.equal(sourceKind({ type: 'application/pdf', name: 'scan.pdf' }), 'pdf');
  assert.equal(sourceKind({ type: '', name: 'scan.PDF' }), 'pdf');
  assert.equal(sourceKind({ type: 'image/x-adobe-dng', name: 'x.dng' }), 'jpeg');
  assert.equal(sourceKind({ type: 'text/plain', name: 'a.txt' }), 'other');
});

test('clear refusals: empty, too large, not a photo', () => {
  assert.match(sourceProblem({ type: 'image/jpeg', name: 'a.jpg', size: 0 })!, /empty/);
  assert.match(sourceProblem({ type: 'image/jpeg', name: 'a.jpg', size: 50 * 1024 * 1024 })!, /40 MB/);
  assert.match(sourceProblem({ type: 'application/zip', name: 'a.zip', size: 10 })!, /JPG, PNG, HEIC, WEBP/);
  assert.equal(sourceProblem({ type: 'image/heic', name: 'a.heic', size: 3_000_000 }), null);
});

test('large photos are made smaller, small ones kept', () => {
  assert.equal(fitScale(4032, 3024), 2000 / 4032);
  assert.equal(fitScale(1200, 800), 1);
});

// The background upload queue: files go out on their own, a save waits for them and gets only what arrived.

const memory = (): Store & { map: Map<string, Entry> } => {
  const map = new Map<string, Entry>();
  return { map, all: async () => [...map.values()].map((e) => ({ ...e })), put: async (e) => { map.set(e.key, { ...e }); }, del: async (k) => { map.delete(k); } };
};
const tick = () => new Promise((r) => setTimeout(r, 5));
const file = () => ({ group: 'g', name: 'a.jpg', blob: new Blob(['x']), sender: 's', args: {} });

test('a save waits for every photo and gets the ones that arrived', async () => {
  const store = memory();
  const box = new Outbox(store);
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  const saved: unknown[] = [];
  box.sender('s', async (j) => { await gate; return { path: j.id }; });
  box.finisher('save', async (_args, results) => { saved.push(results.length); });
  await box.add(file()); await box.add(file());
  await box.finishWhenSent({ group: 'g', kind: 'save', args: {}, label: 'Check-in', href: '/x' });
  await tick();
  assert.deepEqual(saved, [], 'not saved while photos are still on their way');
  open(); await tick();
  assert.deepEqual(saved, [2]);
  assert.equal(store.map.size, 0, 'nothing is left on the device');
});

test('a lost connection is retried; a refusal holds the save until the file is removed', async () => {
  let now = 0;
  const box = new Outbox(memory(), () => now);
  let calls = 0;
  const saved: number[] = [];
  box.sender('s', async (j) => {
    if (j.name === 'bad.jpg') throw new Refused('That file is not a photo.');
    if (++calls === 1) throw new Error('offline');
    return { path: 'ok' };
  });
  box.finisher('save', async (_a, r) => { saved.push(r.length); });
  await box.add(file());
  const bad = await box.add({ ...file(), name: 'bad.jpg' });
  await box.finishWhenSent({ group: 'g', kind: 'save', args: {}, label: 'x', href: '/' });
  await tick();
  now = 10_000; box.run(); await tick();
  assert.equal(box.unsent('g'), 1);
  assert.deepEqual(saved, []);
  assert.equal(box.jobs.find((j) => j.id === bad)!.error, 'That file is not a photo.');
  await box.remove(bad); await tick();
  assert.deepEqual(saved, [1]);
});

test('a reload keeps what was not sent, and the refused save is shown, not repeated', async () => {
  const store = memory();
  const offline = new Outbox(store, Date.now, () => false);
  await offline.add(file());
  await offline.finishWhenSent({ group: 'g', kind: 'save', args: { n: 1 }, label: 'x', href: '/' });
  const again = new Outbox(store);
  let tries = 0;
  again.sender('s', async () => ({ path: 'p' }));
  again.finisher('save', async () => { tries += 1; throw new Refused('The deposit is not taken.'); });
  await again.load(); await tick(); again.run(); await tick();
  assert.equal(tries, 1);
  assert.equal(again.finishes[0]!.error, 'The deposit is not taken.');
});

test('another sign-in gets none of it, and a save keeps what was added while it ran', async () => {
  const store = memory();
  const a = new Outbox(store, Date.now, () => false, async () => 'a');
  await a.add(file());
  const b = new Outbox(store, Date.now, () => true, async () => 'b');
  let sent = 0;
  b.sender('s', async () => { sent += 1; return { path: 'p' }; });
  await b.load(); b.run(); await tick();
  assert.equal(sent, 0);
  assert.equal(b.group('g').length, 0);

  const box = new Outbox(memory());
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  box.sender('s', async (j) => ({ path: j.id }));
  box.finisher('save', async () => { await gate; });
  await box.add(file());
  await box.finishWhenSent({ group: 'g', kind: 'save', args: {}, label: 'x', href: '/' });
  await tick();
  await box.add(file()); await tick();
  release(); await tick();
  assert.equal(box.group('g').length, 1, 'the later file stays');
});

test('REQ-1370: a listing\'s photos go one at a time (each is sorted by what is already there), other groups beside them', async () => {
  let now = 0; const going: string[] = []; const ends: Array<() => void> = [];
  const store: Store = { all: async () => [], put: async () => {}, del: async () => {} };
  const box = new Outbox(store, () => ++now);
  box.sender('s', (j) => { going.push(j.name); return new Promise((res) => ends.push(() => res({}))); });
  const blob = new Blob(['x']);
  for (const name of ['a', 'b']) await box.add({ group: 'listing:1', name, blob, sender: 's', args: { serial: '1' } });
  await box.add({ group: 'other', name: 'c', blob, sender: 's', args: {} });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(going, ['a', 'c']);
  ends[0]!(); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(going, ['a', 'c', 'b']);
});

test('REQ-1370: a file sent again after a lost answer is attached once; a refused one may be tried again', async () => {
  const kept = new Map<string, unknown>(); let attached = 0; let ok = false;
  const store = { seen: async (k: string) => (kept.has(k) ? { result: kept.get(k) } : null), record: async (k: string, r: unknown) => { if (!kept.has(k)) kept.set(k, r); } };
  const send = (key: string) => once(store, key, async () => (ok ? { ok, id: ++attached } : { ok, id: 0 }));
  await send('mfx1-abc123'); ok = true;
  assert.deepEqual([await send('mfx1-abc123'), await send('mfx1-abc123')], [{ ok: true, id: 1 }, { ok: true, id: 1 }]);
  await send('mfx1-other1'); await send('short'); await send('short');
  assert.equal(attached, 4);
});

test('REQ-1370: two tries of one key at the same moment attach once; one that failed or never ended frees the key', async () => {
  const kept = new Map<string, unknown>(); let attached = 0; let now = 0;
  const store = { seen: async (k: string) => (kept.has(k) ? { result: kept.get(k) } : null), record: async (k: string, r: unknown) => { if (!kept.has(k)) kept.set(k, r); } };
  const slow = async () => { await new Promise((r) => setTimeout(r, 5)); return { ok: true, id: ++attached }; };
  const both = await Promise.all([once(store, 'mfx1-abc123', slow), once(store, 'mfx1-abc123', slow)]);
  assert.equal(attached, 1);
  assert.deepEqual(both.map((r) => (r as { code?: string }).code ?? 'ok').sort(), ['busy', 'ok']);
  assert.deepEqual(await once(store, 'mfx1-abc123', slow), { ok: true, id: 1 });
  await assert.rejects(once(store, 'mfx1-failed', async () => { throw new Error('down'); }));
  assert.equal((await once(store, 'mfx1-failed', slow)).ok, true);
  void inTurn(store, 'mfx1-stopped', () => new Promise<{ ok: boolean }>(() => {}), () => now); await new Promise((r) => setTimeout(r, 5));
  assert.equal((await inTurn(store, 'mfx1-stopped', slow, () => now)).ok, false);
  now = TURN_MS + 1; assert.equal((await inTurn(store, 'mfx1-stopped', slow, () => now)).ok, true);
});
