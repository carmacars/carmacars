import { test } from 'node:test';
import assert from 'node:assert/strict';
import { licenceCleared, licenceInReview, needHref, needProgress, needWord, needsAction, orderNeeds, showNeeds, stillNeededOf, type NeedItem } from './still-needed.ts';

const item = (key: string, status: NeedItem['status'], path: string | null = 'verify'): NeedItem => ({ key, label: key, status, reason: status === 'rejected' ? 'Blurry' : null, action: path ? { label: 'Go', path } : null });

test('the list as the database sent it; none when empty or missing', () => {
  assert.equal(stillNeededOf(null), null);
  assert.equal(stillNeededOf({ still_needed: { items: [] } }), null);
  const s = stillNeededOf({ still_needed: { items: [item('dob', 'done', null), item('coverage', 'missing'), { key: 'x', label: 'x', status: 'odd' } as never] } })!;
  assert.deepEqual([s.total, s.done, s.complete], [2, 1, false]);
  // the reason never says the label again, and what is with us has no button
  const t = stillNeededOf({ still_needed: { items: [{ ...item('coverage', 'missing'), reason: 'We have your pink slip. Still needed: the endorsement page.' }, { ...item('x', 'missing'), reason: 'Still needed: a card.' }, item('coverage', 'review')] } })!;
  assert.deepEqual(t.items.map((i) => [i.reason, !!i.action]), [['We have your pink slip.', true], [null, true], [null, false]]);
});

test('rejected first, then needed, then under review, then done (stable within each)', () => {
  const o = orderNeeds([item('a', 'done'), item('b', 'review'), item('c', 'missing'), item('d', 'rejected'), item('e', 'missing')]);
  assert.deepEqual(o.map((i) => i.key), ['d', 'c', 'e', 'b', 'a']);
});

test('progress: done counts whole, under review half; what is left to do', () => {
  const s = stillNeededOf({ still_needed: { items: [item('a', 'done'), item('b', 'review'), item('c', 'missing'), item('d', 'rejected')] } })!;
  assert.equal(needProgress(s), 38);
  assert.equal(needsAction(s), 2);
  assert.equal(showNeeds(s), true);
  const all = stillNeededOf({ still_needed: { items: [item('a', 'done')] } })!;
  assert.equal(needProgress(all), 100);
  assert.equal(showNeeds(all), false);
});

test('REQ-1428: a licence or selfie the renter sent is done for them, and is not "approved" yet', () => {
  const s = stillNeededOf({ still_needed: { items: [item('licence:d', 'review'), item('selfie:d', 'review')] } })!;
  assert.deepEqual([s.done, s.total, s.complete, needsAction(s)], [2, 2, true, 0]);
  assert.deepEqual([needWord(s.items[0]!), !!s.items[0]!.action], ['Received', false]);
  assert.deepEqual([licenceInReview(s), licenceCleared(s)], [true, false]);
  assert.equal(licenceCleared(stillNeededOf({ still_needed: { items: [item('licence:d', 'done')] } })), true);
});

test('where an action goes', () => {
  assert.equal(needHref('CC-10003', 'verify'), '/account/bookings/CC-10003/verify');
  assert.equal(needHref('CC-10003', '#questions'), '/account/bookings/CC-10003#questions');
  assert.equal(needHref('CC-10003', '/account/profile'), '/account/profile');
});
