import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instantWhyNot } from './book-choice-rules.ts';
import { retryOnce } from './retry.ts';
import { upsell, upsellText } from './upsell.ts';
import { missingAction, missingSummary, type ProfileMissing } from '../portal/profile-missing.ts';
import { bookNowWords, popupDue, type InstantPath } from './book-now.ts';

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

test('REQ-1106: the profile checklist counts what is done, says what an open request does, and gives one action per missing item', () => {
  const it = (key: string, done: boolean, state?: string) => ({ key, label: key, done, state });
  const m: ProfileMissing = { complete: false, requests: [{ booking_number: 'CC-1', instant: true }],
    items: [it('legal_name', true), it('address_line1', false), it('mobile', false), it('identity', false, 'unverified'), it('email', true)] };
  const s = missingSummary(m);
  assert.deepEqual([s.done, s.total, s.percent, s.left.length], [2, 5, 40, 3]);
  assert.match(s.line, /instant booking by itself/);
  // REQ-1513: a request for a car booked by request is not promised an instant booking
  assert.doesNotMatch(missingSummary({ ...m, requests: [{ booking_number: 'CC-1', instant: false }] }).line, /by itself/);
  assert.match(missingSummary({ ...m, requests: [] }).line, /marked for instant booking/);
  assert.equal(missingSummary({ ...m, complete: true }).line, 'Your profile is complete.');
  assert.equal(missingAction(m.items[1]!, m.requests).href, '#pt-contact');
  assert.equal(missingAction(m.items[3]!, m.requests).href, '/account/bookings/CC-1/verify');
  assert.equal(missingAction(it('identity', false, 'rejected'), m.requests).text, 'Send new photos');
  assert.equal(missingAction(it('identity', false, 'pending'), m.requests).href, null);
  assert.equal(missingAction(m.items[3]!, []).href, null);
  assert.equal(missingAction(m.items[0]!, m.requests).href, null);
});

// REQ-1420: Book right away is offered only where the database says it can happen, and its pop-up shows once a day
test('book right away: never promised to a request a person answers, and the pop-up comes at most once a day', () => {
  const p = (state: InstantPath['state']): InstantPath => ({ state, items: [] });
  assert.equal(bookNowWords(p('no')), null);
  assert.equal(bookNowWords(null), null);
  assert.equal(bookNowWords(p('checking'))?.cta, null);
  assert.ok(bookNowWords(p('todo'))?.cta && bookNowWords(p('ready'))?.cta);
  const now = 1_800_000_000_000;
  assert.deepEqual([popupDue(p('todo'), null, now), popupDue(p('todo'), String(now - 3600e3), now), popupDue(p('todo'), String(now - 25 * 3600e3), now)], [true, false, true]);
  assert.deepEqual([popupDue(p('no'), null, now), popupDue(p('checking'), null, now), popupDue(null, null, now)], [false, false, false]);
});

test('REQ-1405: one dropped price answer is asked again once, two are an error, and nothing is asked for a page that is gone', async () => {
  let n = 0;
  const ask = (fails: number) => () => (++n <= fails ? Promise.reject(new Error('Load failed')) : Promise.resolve('price'));
  assert.equal(await retryOnce(ask(1), () => true, 1), 'price');
  n = 0; await assert.rejects(retryOnce(ask(2), () => true, 1), /Load failed/); assert.equal(n, 2);
  n = 0; await assert.rejects(retryOnce(ask(1), () => false, 1), /Load failed/); assert.equal(n, 1);
});
