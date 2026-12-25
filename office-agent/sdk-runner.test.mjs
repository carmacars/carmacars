import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger, ask, periodStart, torontoDay, DEFAULT_MODEL } from './sdk-runner.mjs';

const mk = (o) => new Ledger(join(mkdtempSync(join(tmpdir(), 'ledger-')), 'spend.json'), o);
const D = (s) => new Date(s + 'T10:00:00Z');

test('the agents pause at 90% of the credit and a run never passes the credit left', () => {
  const l = mk({ creditUsd: 200, pausePercent: 90 });
  assert.equal(l.status(D('2026-12-11')).paused, false);
  l.add(150, D('2026-12-11'));
  assert.equal(l.status(D('2026-12-11')).warn, true);
  assert.equal(l.status(D('2026-12-11')).paused, false);
  l.add(29.99, D('2026-12-11'));
  assert.equal(l.status(D('2026-12-11')).paused, false);
  l.add(0.01, D('2026-12-12'));
  const s = l.status(D('2026-12-12'));
  assert.equal(s.paused, true);
  assert.equal(s.left, 20);
  assert.equal(s.resumes.toISOString().slice(0, 10), '2027-01-01');
});
test('a new credit period starts at zero (no rollover)', () => {
  const l = mk({ resetDay: 15 });
  l.add(150, D('2026-12-20'));
  assert.equal(l.status(D('2027-01-10')).spent, 150);
  assert.equal(l.status(D('2027-01-15')).spent, 0);
  assert.equal(periodStart(D('2027-01-10'), 15).toISOString().slice(0, 10), '2026-12-15');
});
test('Haiku is the default and a missing API key fails before any call', async () => {
  assert.equal(DEFAULT_MODEL, 'claude-haiku-5-5');
  const r = await ask({ apiKey: '', prompt: 'x', timeoutMs: 1000 });
  assert.equal(r.code, -1);
  assert.match(r.err, /CARMA_ANTHROPIC_KEY/);
});
test('REQ-1276: the daily cap counts the Toronto day, near at 75%, and a run may not pass what is left today', () => {
  const l = mk({ creditUsd: 200, pausePercent: 95, dailyUsd: 6 });
  const t = new Date('2026-12-22T15:00:00Z');
  l.add(4, t, 'cs');
  let s = l.status(t);
  assert.equal(s.dayNear, false); assert.equal(s.left, 2);
  l.add(0.5, t, 'fleet');
  s = l.status(t);
  assert.equal(s.dayNear, true); assert.equal(s.dayOver, false);
  l.add(1.45, t, 'cs');
  assert.equal(l.status(t).dayOver, true, 'under $0.10 left today: no run starts');
  assert.equal(l.status(t).paused, false, 'the month is not paused by the day');
  l.dayUsd = { '2026-12-22': 6.5 };
  assert.deepEqual([l.status(t).dayOver, l.status(t).dailyCap, l.status(new Date('2026-12-23T06:00:00Z')).dailyCap], [false, 6.5, 6], 'one day may have its own cap, the next is back');
  l.dayUsd = {};
  // 11 pm Toronto on Dec 22 is still Dec 22; 1 am on Dec 23 Toronto starts again
  assert.equal(torontoDay(new Date('2026-12-23T04:00:00Z')), '2026-12-22');
  assert.equal(l.status(new Date('2026-12-23T06:00:00Z')).dayOver, false);
  assert.equal(l.load(t).days['2026-12-22'].roles.cs.runs, 2);
});
