import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { glanceView, type GlanceInput } from './model.ts';
import { livePush, livePushStart } from './live-push.ts';
import type { GlanceView } from './model.ts';
import { extractSpoken, maskNumbers } from '../dictation/extract.ts';

const base: GlanceInput = { now: '2026-12-18T15:00:00Z', roles: { admin: false, staff: false, owner: false, renter: false }, need: null, handovers: null, trip: null, earned: null };

// REQ-1191: a rental in progress keeps its return clock the whole rental; a pickup far away does not
test('trip activity: a return clock shows all rental, a distant pickup does not', () => {
  const r = { ...base, roles: { ...base.roles, renter: true } };
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-22T15:00:00Z' } }).trip?.number, 'CC-1');
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Pickup in', until: '2026-12-22T15:00:00Z' } }).trip, null);
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-18T14:00:00Z' } }).trip, null);
});

// REQ-1191: staff see their next check-in or check-out with its time; an owner sees the car that is out; nothing names a person
test('work activity: staff next job, owner car out', () => {
  const staff = glanceView({ ...base, roles: { ...base.roles, staff: true }, handovers: [{ booking_number: 'CC-9', kind: 'pickup', at: '2026-12-18T17:00:00Z', vehicle: 'Ram 1500', late: false }, { booking_number: 'CC-8', kind: 'return', at: '2026-12-19T17:00:00Z', vehicle: 'Civic', late: false }] });
  assert.deepEqual(staff.work, { kind: 'job', title: 'Check-in CC-9', detail: 'Ram 1500', until: '2026-12-18T17:00:00Z', path: '/staff/today' });
  assert.equal(glanceView({ ...base, roles: { ...base.roles, staff: true }, handovers: [{ booking_number: 'CC-8', kind: 'return', at: '2026-12-19T17:00:00Z', vehicle: 'Civic', late: false }] }).work, null);
  const owner = glanceView({ ...base, roles: { ...base.roles, owner: true }, carsOut: ['2022 Ram 1500'] });
  assert.equal(owner.work?.title, 'Your car is out');
  assert.equal(owner.work?.until, null);
  assert.equal(glanceView({ ...base, roles: { ...base.roles, owner: true }, carsOut: [] }).work, null);
});

// REQ-1368: the Admin widget's "On rent" is the count of bookings (app.rented_now); without it there is no tile, never a wrong 0
test('admin widget: On rent is the bookings on rent now', () => {
  const dash = { requests: [], late: [], cash: { in_cents: 0 }, fleet: { by_status: { on_rent: 13 } } };
  const onRent = (d: GlanceInput['dash']) => glanceView({ ...base, roles: { ...base.roles, admin: true }, need: 0, dash: d }).board?.stats.find((s) => s.label === 'On rent')?.value;
  const counted = { ...dash, rented: { on_rent: 16, not_recorded: 4 } };
  assert.equal(onRent(counted), '16');
  assert.equal(onRent(dash), undefined);
});

// REQ-1191: roadside help: a renter's open accident or breakdown shows its report clock; overdue shows no clock; nothing names a person or a place
test('roadside help activity: the report clock, then overdue, only for a renter', () => {
  const r = { ...base, roles: { ...base.roles, renter: true } };
  const w = glanceView({ ...r, incident: { number: 'IN-1007', kind: 'breakdown', due_at: '2026-12-19T15:00:00Z' } }).work;
  assert.deepEqual(w, { kind: 'help', title: 'Breakdown IN-1007', detail: 'Report and photos due', until: '2026-12-19T15:00:00Z', path: '/account/incident' });
  const late = glanceView({ ...r, incident: { number: 'IN-1008', kind: 'accident', due_at: '2026-12-18T10:00:00Z' } }).work;
  assert.equal(late?.title, 'Accident IN-1008');
  assert.equal(late?.until, null);
  assert.equal(late?.detail, 'Report overdue');
  assert.equal(glanceView({ ...base, incident: { number: 'IN-1', kind: 'accident', due_at: '2026-12-19T15:00:00Z' } }).work, null, 'not a renter: no activity');
});

// REQ-1191: the APNs push for a Live Activity (live-push.ts)
{
const view = (over: Partial<GlanceView>): GlanceView => ({ at: '2026-12-18T15:00:00Z', cards: [], trip: null, work: null, ...over });

test('an active trip becomes an update with the props as JSON text, once', () => {
  const v = view({ trip: { number: 'CC-1', car: 'Honda Civic', label: 'Return in', until: '2026-12-20T15:00:00Z', path: '/account/bookings/CC-1' } });
  const a = livePush('trip', v, null, 1000)!;
  const aps = JSON.parse(a.body).aps;
  assert.equal(aps.event, 'update');
  assert.equal(aps['content-state'].name, 'Trip');
  assert.deepEqual(JSON.parse(aps['content-state'].props), { car: 'Honda Civic', label: 'Return in', until: '2026-12-20T15:00:00Z', number: 'CC-1', pickup: false });
  assert.equal(livePush('trip', v, a.hash, 1060), null, 'unchanged: nothing sent');
});

test('push-to-start: starts a trip once, forgets it when nothing shows, no name or number in the alert', () => {
  const v = view({ trip: { number: 'CC-1', car: 'Honda Civic', label: 'Pickup in', until: '2026-12-18T20:00:00Z', path: '/account/bookings/CC-1' } });
  const a = livePushStart('trip', v, null, 1000);
  assert.ok(a && a !== 'clear');
  const aps = JSON.parse((a as { body: string }).body).aps;
  assert.equal(aps.event, 'start');
  assert.equal(aps['attributes-type'], 'LiveActivityAttributes');
  assert.equal(aps.attributes.url, 'carmacars://account/bookings/CC-1');
  assert.equal(aps['content-state'].name, 'Trip');
  assert.deepEqual(aps.alert, { title: 'Your trip', body: 'Pickup in: Honda Civic' });
  assert.equal(livePushStart('trip', v, (a as { hash: string }).hash, 1060), null, 'the same state is not started twice');
  assert.equal(livePushStart('trip', view({}), (a as { hash: string }).hash, 1120), 'clear');
  assert.equal(livePushStart('work', view({}), null, 1180), null);
  const w = livePushStart('work', view({ work: { kind: 'help', title: 'Breakdown IN-1', detail: 'Report and photos due', until: '2026-12-19T15:00:00Z', path: '/account/incident' } }), null, 1240) as { body: string };
  assert.equal(JSON.parse(w.body).aps['content-state'].name, 'Work');
  assert.equal(JSON.parse(w.body).aps.alert.title, 'Breakdown IN-1');
});

test('an activity with nothing to show ends', () => {
  const p = livePush('work', view({}), '{"kind":"job"}', 1000)!;
  assert.equal(JSON.parse(p.body).aps.event, 'end');
  assert.equal(livePush('work', view({}), p.hash, 1060), null);
});
}

// REQ-1190: what a spoken quote fills (dictation/extract.ts)
{
const NOW = new Date(2026, 11, 18, 9, 0); // Fri Dec 18 2026

// REQ-1190: a 30 second spoken quote fills the quote's fields for review
test('spoken quote: renter, dates, days and total are found', () => {
  const s = extractSpoken('Quote for Jane Smith, phone 416-555-0199, a 2022 Ram, from December 20th at 3 pm to December 24th at noon, total $1,250.50 with HST', NOW);
  assert.equal(s.name, 'Jane Smith');
  assert.equal(s.phone, '416-555-0199');
  assert.equal(s.pickup, '2026-12-20T15:00');
  assert.equal(s.ret, '2026-12-24T12:00');
  assert.equal(s.amount, 1250.5);
});
test('spoken days give the return date; weekdays and tomorrow work', () => {
  const s = extractSpoken('Pickup tomorrow at 10 am for 3 days, 900 dollars', NOW);
  assert.equal(s.pickup, '2026-12-19T10:00');
  assert.equal(s.ret, '2026-12-22T10:00');
  assert.equal(s.days, 3);
  assert.equal(s.amount, 900);
});
test('a date already past this year means next year', () => {
  assert.equal(extractSpoken('from January 3rd to January 5th', NOW).pickup, '2027-01-03T10:00');
});
test('booking numbers and plates are found, emails kept apart from phones', () => {
  const s = extractSpoken('Toll on CC-10692, plate ABCD 123, mail jane@x.ca', NOW);
  assert.deepEqual(s.bookings, ['CC-10692']);
  assert.deepEqual(s.plates, ['ABCD 123']);
  assert.equal(s.email, 'jane@x.ca');
});
test('a spoken card number is removed before anything is kept', () => {
  assert.equal(maskNumbers('card 4111 1111 1111 1111 ok'), 'card [number removed] ok');
  assert.equal(extractSpoken('the card is 4111111111111111', NOW).text.includes('4111'), false);
});
}

test('REQ-1323: car pictures in Messages are only for bookings this person can read, never ones the app names', () => {
  const src = readFileSync(new URL('../../server/messenger.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function carPictures'), src.indexOf('export async function msgRead'));
  assert.match(fn, /call\(w, 'list', \{\}\)/);
  assert.match(fn, /call\(w, 'thread', \{ key: p\.key \}\)/);
  assert.equal((fn.match(/\bp\./g) ?? []).length, 1, 'the conversation key is the only thing taken from the request');
});
