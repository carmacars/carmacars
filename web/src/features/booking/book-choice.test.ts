import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instantWhyNot } from './book-choice-rules.ts';
import { upsell, upsellText } from './upsell.ts';

test('r50 (3900): Book instantly is open only to a renter who may book at once, for a car and dates that can be booked at once', () => {
  assert.equal(instantWhyNot({ canBookNow: true, carOk: true }), null);
  assert.match(instantWhyNot({ canBookNow: false, carOk: true }) ?? '', /Gold Rewards/);
  assert.match(instantWhyNot({ canBookNow: true, carOk: false }) ?? '', /send a request/);
  // not eligible wins: the renter is told what opens it
  assert.match(instantWhyNot({ canBookNow: false, carOk: false }) ?? '', /Gold Rewards/);
});

test('REQ-UPSELL/Book now: the Gold tier note says it comes from completing the profile', () => {
  assert.match(instantWhyNot({ canBookNow: false, carOk: true }) ?? '', /\(you get the Gold tier by completing your profile/);
});

const base = { weekly: 30000, monthly: 90000, maxDays: 30 };
test('REQ-UPSELL: 5 days at $50: add 2 days and the weekly rate applies, with the real extra cost', () => {
  const u = upsell({ days: 5, rentalCents: 25000, ...base });
  assert.deepEqual(u, { addDays: 2, toDays: 7, kind: 'week', extraCents: 5000, perDayNowCents: 5000, perDayThenCents: 4286 });
  assert.match(upsellText(u!).text, /Add 2 more days and the weekly rate applies, for \$50 more in total\. Each day costs \$42\.86 instead of \$50\./);
});
test('REQ-UPSELL: a capped 6 day stay: one more day costs nothing more', () => {
  const u = upsell({ days: 6, rentalCents: 30000, ...base });
  assert.equal(u?.extraCents, 0);
  assert.match(upsellText(u!).text, /no extra cost/);
  assert.equal(upsellText(u!).button, 'Add 1 day');
});
test('REQ-UPSELL: 25 days: the monthly rate is the next step', () => {
  const u = upsell({ days: 25, rentalCents: 85000, ...base });
  assert.equal(u?.kind, 'month');
  assert.equal(u?.addDays, 5);
  assert.equal(u?.extraCents, 5000);
});
test('REQ-UPSELL: no nudge when far from the rate, past the longest rental, without a rate, or when the day does not get cheaper', () => {
  assert.equal(upsell({ days: 2, rentalCents: 10000, ...base }), null);
  assert.equal(upsell({ days: 5, rentalCents: 25000, ...base, maxDays: 6 }), null);
  assert.equal(upsell({ days: 5, rentalCents: 25000, ...base, weekly: null }), null);
  assert.equal(upsell({ days: 5, rentalCents: 20000, ...base, weekly: 50000 }), null);
  assert.equal(upsell({ days: 30, rentalCents: 90000, ...base }), null);
  assert.equal(upsell({ days: 0, rentalCents: 0, ...base }), null);
});
