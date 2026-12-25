import test from 'node:test';
import assert from 'node:assert/strict';
import { groupFanout } from './group.ts';
import { groupPerson, hotTone, lineText, reasonsOf, scoreOf, urgentIds } from './person.ts';
import { adminHref, staffHref, visitorHref } from '../live-map/model.ts';
import type { AlertItem } from './types.ts';

// REQ-865 (owner Dec 11): a notice to many people is one entry named by its group, with the names behind a tap
const itemF = (id: string, who: string, at: string, what = 'Your November statement: $600.00'): AlertItem =>
  ({ id, code: 'staff_alert_digest', tier: 'digest', title: `Sent to ${who}: ${what}`, body: null, url: '/x', created_at: at, read_at: null, snoozed_until: null, group: 'Owners' });

test('copies of one notice become one entry named by the group', () => {
  const r = groupFanout([itemF('a', 'Olivia', '2026-12-11T15:00:00Z'), itemF('b', 'Fiona', '2026-12-11T15:01:00Z'), itemF('c', 'Omar', '2026-12-11T15:02:00Z')]);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.title, 'Sent to All owners: Your November statement: $600.00');
  assert.deepEqual(r[0]!.names, ['Olivia', 'Fiona', 'Omar']);
  assert.deepEqual(r[0]!.ids, ['a', 'b', 'c']);
});
test('one person keeps the name, and a different notice stays separate', () => {
  const r = groupFanout([itemF('a', 'Olivia', '2026-12-11T15:00:00Z'), itemF('b', 'Fiona', '2026-12-11T15:01:00Z', 'Payout sent: $5.00')]);
  assert.equal(r.length, 2);
  assert.equal(r[0]!.title, 'Sent to Olivia: Your November statement: $600.00');
});


// REQ-1247 (five messages from one person are one card) and REQ-1248 (a hot visitor shows score, colour band and reasons)
const itemP = (id: string, at: string, over: Partial<AlertItem> = {}): AlertItem =>
  ({ id, code: 'staff_chat_message', tier: 'normal', title: `Message ${id}`, body: `text ${id}`, url: '/staff/visitors?view=chat', created_at: at, read_at: null, snoozed_until: null, group: 'Chat',
     entity: 'chat', entity_id: 'c1', ...over });

test('five back to back alerts of one person are one card with five lines, oldest first', () => {
  const xs = ['5', '4', '3', '2', '1'].map((n, i) => itemP(n, `2026-12-21T15:0${4 - i}:00Z`));
  const r = groupPerson(xs);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.lines!.length, 5);
  assert.deepEqual(r[0]!.lines!.map((l) => l.id), ['1', '2', '3', '4', '5']);
  assert.equal(r[0]!.title, 'Message 5');
  assert.deepEqual(r[0]!.ids, ['5', '4', '3', '2', '1']);
});
test('another person, a long gap and an alert with no entity stay separate; one unread line makes the card unread', () => {
  const r = groupPerson([
    itemP('a', '2026-12-21T16:00:00Z', { read_at: '2026-12-21T16:01:00Z' }), itemP('b', '2026-12-21T15:55:00Z'),
    itemP('c', '2026-12-21T15:50:00Z', { entity_id: 'c2' }), itemP('d', '2026-12-21T14:00:00Z'), itemP('e', '2026-12-21T13:59:00Z', { entity: null, entity_id: null })
  ]);
  assert.equal(r.length, 4);
  assert.equal(r[0]!.lines!.length, 2);
  assert.equal(r[0]!.read_at, null);
  assert.equal(r[1]!.lines!.length, 1);
});
test('REQ-1247 a visit, a chat and a lead that share a mark are one person, whatever their order', () => {
  const r = groupPerson([
    itemP('lead', '2026-12-21T15:09:00Z', { code: 'staff_lead_new', entity: 'lead', entity_id: 'l1', who: ['email'] }), itemP('other', '2026-12-21T15:08:00Z', { entity_id: 'c9', who: ['someone'] }),
    itemP('hot', '2026-12-21T15:07:00Z', { code: 'staff_hot_visitor', entity: 'visitor', entity_id: 'v1', who: ['browser'], data: { score: 91 } }),
    itemP('chat', '2026-12-21T15:01:00Z', { who: ['browser', 'email'] })
  ]);
  assert.deepEqual(r.map((x) => x.lines!.map((l) => l.id)), [['chat', 'hot', 'lead'], ['other']]);
  assert.equal(r[0]!.data!.score, 91);
  assert.ok(r.every((x) => !('who' in x)), 'the marks stay on the server');
  // an urgent alert under a newer message keeps its own words, and Snooze holds it back
  const late = groupPerson([itemP('msg', '2026-12-21T15:09:00Z'), itemP('late', '2026-12-21T15:01:00Z', { code: 'staff_not_back', tier: 'urgent', title: 'Not back' })])[0]!;
  assert.deepEqual(urgentIds(late), ['late']);
  assert.deepEqual(late.lines!.map(lineText), ['Not back: text late', 'text msg']);
});
test('the colour band of a score', () => {
  assert.equal(hotTone(95), 'blazing');
  assert.equal(hotTone(80), 'blazing');
  assert.equal(hotTone(79), 'hot');
  assert.equal(hotTone(60), 'hot');
  assert.equal(hotTone(45), 'warm');
  assert.equal(hotTone(10), 'cold');
  assert.equal(hotTone(70, 75, 40), 'warm');
});
test('score and reasons come from the stored data, or from the words of an older alert', () => {
  const stored = { code: 'staff_hot_visitor', body: 'x', data: { score: 82, reasons: [{ label: 'Pickup tomorrow', weight: 25 }] } };
  assert.equal(scoreOf(stored), 82);
  assert.deepEqual(reasonsOf(stored), [{ label: 'Pickup tomorrow', weight: 25 }]);
  const old = { code: 'staff_hot_visitor', body: 'Pickup tomorrow; Tapped to call (Toronto)', data: null };
  assert.equal(scoreOf(old), null);
  assert.deepEqual(reasonsOf(old).map((r) => r.label), ['Pickup tomorrow', 'Tapped to call']);
  assert.equal(scoreOf({ code: 'staff_hot_visitor', body: 'Score 74: Pickup tomorrow (Toronto)', data: null }), 74);
  assert.deepEqual(reasonsOf({ code: 'staff_chat_message', body: 'a; b', data: null }), []);
});

// REQ-1246: the map card's Open in Visitors button names the visit, in Admin and in the staff portal
test('Open in Visitors opens the visit in both portals', () => {
  const pin = { booking_number: null, renter_id: null, session_id: 'abc-123', name: null, type: 'session' as const };
  assert.deepEqual(adminHref(pin), { href: '/admin/visitors?id=abc-123', label: 'Open in Visitors' });
  assert.deepEqual(staffHref(pin), { href: '/staff/visitors?id=abc-123', label: 'Open in Visitors' });
  assert.equal(visitorHref('admin', null), '/admin/visitors');
  assert.equal(staffHref({ ...pin, session_id: null }), null);
});
