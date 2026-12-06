import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobKindWords, nextMonday, pickable, publishWords, skippedPeople, weekWords, type PlanSlot } from './model.ts';

test('the week in words, from its Monday', () => {
  assert.equal(weekWords('2026-12-07'), 'December 7 to December 13');
  assert.equal(weekWords('2026-12-28'), 'December 28 to January 3');
});

test('next Monday: the Sunday call plans the week after it', () => {
  assert.equal(nextMonday('2026-12-06'), '2026-12-07'); // a Sunday
  assert.equal(nextMonday('2026-12-07'), '2026-12-14'); // a Monday
  assert.equal(nextMonday('2026-12-09'), '2026-12-14');
  assert.equal(nextMonday('2026-12-31'), '2027-01-04');
});

test('jobs: pickups and returns by name', () => {
  assert.equal(jobKindWords('handover'), 'Pickup');
  assert.equal(jobKindWords('return_check_in'), 'Return');
  assert.equal(jobKindWords('other'), 'other');
});

test('what waits for Publish', () => {
  assert.equal(publishWords({ slots: 0, drafts: 0, staged: 0, published: false }), 'Nothing planned for this week.');
  assert.equal(publishWords({ slots: 3, drafts: 0, staged: 0, published: true }), 'Published: staff can see this week.');
  assert.equal(publishWords({ slots: 3, drafts: 1, staged: 2, published: false }), 'Not published: 1 shift not published, 2 people not published yet. Staff see nothing until you publish.');
});

test('the people to pick from leave out those already on the shift', () => {
  const slot: PlanSlot = { id: 's', starts_at: '', ends_at: '', capacity: 2, note: null, published: false, jobs: 0, people: [{ staff_id: 'a', name: 'Ana', draft: true }] };
  assert.deepEqual(pickable([{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bo' }], slot), [{ id: 'b', name: 'Bo' }]);
});

test('the people Publish could not book, with their reason', () => {
  const slot: PlanSlot = { id: 's', starts_at: '', ends_at: '', capacity: 3, note: null, published: true, jobs: 0, people: [
    { staff_id: 'a', name: 'Ana', draft: false }, { staff_id: 'b', name: 'Bo', draft: true, skipped_why: 'That overlaps another shift' }, { staff_id: 'c', name: 'Cy', draft: true, skipped_why: null }] };
  assert.deepEqual(skippedPeople({ slots: [slot] }).map((x) => `${x.person.name}: ${x.why}`), ['Bo: That overlaps another shift']);
});
