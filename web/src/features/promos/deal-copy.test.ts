import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealCopy, type Deal } from './deal-copy.ts';

// REQ-669 (5823): a deal page says the offer, the code and the end date plainly, and the member reward when there is one.
const live: Deal = { slug: 'holiday-sale', name: 'Holiday sale', kind: 'sale', offer: '15% off the rental charge', status: 'live', starts_on: '2026-11-27', until: '2026-12-01',
  email_on: '2026-11-27', ends_on: '2026-12-01', code: 'HOLIDAYSALE26', reward_cents: 2500, event: null };

test('a live deal gives the code and the last day', () => {
  const c = dealCopy(live, 'CarmaCars');
  assert.equal(c.h1, 'Holiday sale: 15% off the rental charge');
  assert.match(c.lead[0] ?? '', /Use code HOLIDAYSALE26 on the request form until Tue, Dec 1, 2026\./);
  assert.ok(c.faq.some((f) => f.answer.includes('$25 reward')));
  assert.ok(c.description.length <= 165);
  assert.ok(!/\u2014/.test(JSON.stringify(c)));
});

test('a scheduled deal says when the code opens and shows no code', () => {
  const c = dealCopy({ ...live, status: 'scheduled', code: null, reward_cents: null, email_on: '2026-12-15' }, 'CarmaCars');
  assert.match(c.lead[0] ?? '', /The code opens on Tue, Dec 15, 2026 and works until/);
  assert.ok(!c.faq.some((f) => f.question.includes('reward')));
});
