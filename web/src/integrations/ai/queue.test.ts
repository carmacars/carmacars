import test from 'node:test';
import assert from 'node:assert/strict';
import { createLane } from './queue.ts';

const down = (message: string) => ({ ok: false as const, reason: 'unavailable', message });
const timeout = async () => ({ ok: false as const, reason: 'timeout' });
const fine = async () => ({ ok: true } as { ok: boolean; reason?: string; message?: string });

test('background calls of one kind that keep timing out are skipped, then tried again after the wait', async () => {
  let t = 0; let calls = 0;
  const lane = createLane({ now: () => t, timeoutsAfter: 3, backoffMs: 1000, backoffMaxMs: 4000 });
  const slow = async () => { calls++; return timeout(); };
  for (let i = 0; i < 3; i++) await lane.run('background', slow, down, 'm|image');
  assert.equal(calls, 3);
  const skipped = await lane.run('background', slow, down, 'm|image');
  assert.equal(calls, 3, 'the fourth call is not made');
  assert.equal(skipped.reason, 'unavailable');
  t = 1001; await lane.run('background', slow, down, 'm|image');
  assert.equal(calls, 4, 'after the wait one call is tried');
  const again = await lane.run('background', slow, down, 'm|image');
  assert.equal(calls, 4, 'and the next wait is longer');
  assert.equal(again.reason, 'unavailable');
  t = 1001 + 1500; await lane.run('background', slow, down, 'm|image');
  assert.equal(calls, 4, 'the second wait is 2000 ms, not 1000');
});

test('a person is never skipped, another kind is not affected, a success clears the wait', async () => {
  let t = 0; let calls = 0;
  const lane = createLane({ now: () => t, timeoutsAfter: 2, backoffMs: 1000 });
  const slow = async () => { calls++; return timeout(); };
  for (let i = 0; i < 2; i++) await lane.run('background', slow, down, 'm|image');
  await lane.run('person', slow, down, 'm|image');
  assert.equal(calls, 3, 'a person is asked');
  const other = await lane.run('background', fine, down, 'm|text');
  assert.equal(other.ok, true);
  t = 1001; const ok = await lane.run('background', fine, down, 'm|image');
  assert.equal(ok.ok, true);
  const more = await lane.run('background', slow, down, 'm|image');
  assert.equal(more.reason, 'timeout', 'cleared by the success: asked again');
});

test('a person aborts the running background call, which starts again after the person', async () => {
  const lane = createLane();
  const order: string[] = [];
  let aborted = 0;
  const slowBg = (signal?: AbortSignal) => new Promise<{ ok: boolean; reason?: string }>((res) => {
    order.push('bg start');
    const t = setTimeout(() => { order.push('bg done'); res({ ok: true }); }, 60);
    signal?.addEventListener('abort', () => { aborted++; clearTimeout(t); res({ ok: false, reason: 'timeout' }); });
  });
  const bg = lane.run('background', slowBg, down, 'm|image');
  await new Promise((r) => setTimeout(r, 10));
  const person = lane.run('person', async (): Promise<{ ok: boolean; reason?: string }> => { order.push('person'); return { ok: true }; }, down);
  const [b, p] = await Promise.all([bg, person]);
  assert.equal(p.ok, true);
  assert.equal(b.ok, true, 'the background call finishes on its second start');
  assert.equal(aborted, 1);
  assert.deepEqual(order, ['bg start', 'person', 'bg start', 'bg done']);
});
