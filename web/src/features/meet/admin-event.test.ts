import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventBody, eventId, firstRequest, updateRequest, type AdminCalEvent } from './admin-event.ts';

const ev: AdminCalEvent = { uid: 'townhall@carmacars.ca', kind: 'townhall', summary: 'Town hall', description: 'Weekly call', location: 'https://carmacars.ca/staff/townhall',
  starts_at: '2026-12-10T15:00:00.000Z', ends_at: '2026-12-10T16:00:00.000Z', rrule: 'FREQ=WEEKLY;BYDAY=TH', exdates: ['2026-12-24T15:00:00.000Z'], cancelled: false };

test('REQ-564: an event id is Google-safe', () => {
  const id = eventId('0123456789ABCDEF0123456789abcdef');
  assert.match(id, /^cc[0-9a-f]{32}$/);
});

test('REQ-564: a weekly series carries its rule and skipped weeks, and invites nobody', () => {
  const b = eventBody(ev) as { recurrence: string[]; start: { timeZone: string }; status: string };
  assert.deepEqual(b.recurrence, ['RRULE:FREQ=WEEKLY;BYDAY=TH', 'EXDATE:20261224T150000Z']);
  assert.equal(b.start.timeZone, 'America/Toronto');
  assert.equal(b.status, 'confirmed');
  assert.equal('attendees' in b, false);
  const r = firstRequest(ev, 'ccabc', 'cal@group.calendar.google.com');
  assert.equal(r.method, 'POST');
  assert.match(r.url, /sendUpdates=none$/);
  assert.match(r.url, /calendars\/cal%40group\.calendar\.google\.com\/events\?/);
});

test('REQ-564: a cancel patches the event, a 409 writes it again with PUT', () => {
  const c = firstRequest({ ...ev, cancelled: true }, 'ccabc', 'primary');
  assert.equal(c.method, 'PATCH');
  assert.deepEqual(c.body, { status: 'cancelled' });
  const u = updateRequest(ev, 'ccabc', 'primary');
  assert.equal(u.method, 'PUT');
  assert.match(u.url, /events\/ccabc\?/);
  assert.equal((u.body as { status: string }).status, 'confirmed');
});

test('REQ-564: a one-off event has no recurrence', () => {
  assert.equal('recurrence' in eventBody({ ...ev, rrule: null, exdates: [] }), false);
});
