import { test } from 'node:test';
import assert from 'node:assert/strict';
import { springEasing, pillMs, pauseTimer } from './pill.ts';

test('the spring easing is a CSS linear() list that starts at 0 and settles at 1', () => {
  const s = springEasing();
  assert.match(s, /^linear\(0, /);
  assert.match(s, /, 1\)$/);
  assert.equal(s, springEasing(), 'the same string every time');
  const n = s.slice(7, -1).split(', ').map(Number);
  assert.ok(n.some((v) => v > 1), 'it overshoots, like a spring');
});

test('visible time: errors and actions stay longer, loading stays until closed, ms wins', () => {
  assert.equal(pillMs({ tone: 'ok' }), 4200);
  assert.equal(pillMs({ tone: 'error' }), 6000);
  assert.equal(pillMs({ tone: 'ok', action: { label: 'Undo', run() {} } }), 8000);
  assert.equal(pillMs({ tone: 'loading' }), 0);
  assert.equal(pillMs({ tone: 'loading', ms: 1000 }), 1000);
});

test('the timer fires once, keeps its time on pause and does not run at 0', async () => {
  let fired = 0;
  const t = pauseTimer(60, () => { fired++; });
  t.start(); await new Promise((r) => setTimeout(r, 25)); t.pause();
  const left = t.left(); assert.ok(left < 60 && left > 0);
  await new Promise((r) => setTimeout(r, 80)); assert.equal(fired, 0, 'paused');
  t.resume(); await new Promise((r) => setTimeout(r, 100)); assert.equal(fired, 1);
  const z = pauseTimer(0, () => { fired++; }); z.start(); await new Promise((r) => setTimeout(r, 30)); assert.equal(fired, 1);
});
