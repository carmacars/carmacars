import { test } from 'node:test';
import assert from 'node:assert/strict';
import { biggestDrops, share, totalOf, type FunnelWeek } from './funnel.ts';

const wk = (o: Partial<FunnelWeek>): FunnelWeek => ({ week_of: '2026-11-16', in_progress: false, visits: 1000, pages2: 400, car: 200, quote: 120, started: 40, sent: 30,
  made_booking: 10, requests: 50, offered: 40, approved: 30, booked: 25, lost: 10, open: 5, ...o });

test('a step is a share of the step before, null when it cannot be said', () => {
  assert.equal(share(200, 50), 25);
  assert.equal(share(0, 5), null);
  assert.equal(share(null, 5), null);
  assert.equal(share(10, null), null);
});

test('the total leaves out the week still running and keeps null when a step is unknown', () => {
  const t = totalOf([wk({ in_progress: true, visits: 999999 }), wk({ visits: 100 }), wk({ visits: 200, quote: null })], 4)!;
  assert.equal(t.visits, 300);
  assert.equal(t.quote, null);
  assert.equal(totalOf([wk({ in_progress: true })]), null);
});

test('the biggest drop is found in each chain, and a tiny base cannot win', () => {
  const d = biggestDrops(wk({}));
  const v = d.find((x) => x.chain === 'visit')!;
  assert.equal(v.from, 'Visits');
  assert.equal(v.to, 'Looked at a car');
  const r = d.find((x) => x.chain === 'request')!;
  assert.equal(r.from, 'Offer sent');
  const tiny = biggestDrops(wk({ requests: 10, offered: 1, approved: 0, booked: 0 }));
  assert.equal(tiny.find((x) => x.chain === 'request'), undefined);
  assert.deepEqual(biggestDrops(null), []);
});
