import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardHasOwnPage, glanceView, shortCar, type GlanceInput } from './model.ts';
import { livePush, livePushStart } from './live-push.ts';
import type { GlanceView } from './model.ts';
import { extractSpoken, maskNumbers } from '../dictation/extract.ts';
import { putLines, spokenExpense, spokenInvoice, spokenNotice } from '../dictation/extract-forms.ts';

const base: GlanceInput = { now: '2026-12-18T15:00:00Z', roles: { admin: false, staff: false, owner: false, renter: false }, need: null, handovers: null, trip: null, earned: null };

// REQ-1191: a rental in progress keeps its return clock the whole rental; a pickup far away does not
test('trip activity: a return clock shows all rental, a distant pickup does not', () => {
  const r = { ...base, roles: { ...base.roles, renter: true } };
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-22T15:00:00Z' } }).trip?.number, 'CC-1');
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Pickup in', until: '2026-12-22T15:00:00Z' } }).trip, null);
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-18T14:00:00Z' } }).trip?.number, 'CC-1', 'REQ-1364: a late return stays until the car is back');
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Return in', until: '2026-12-17T14:00:00Z' } }).trip, null, 'for a day');
  assert.equal(glanceView({ ...r, trip: { number: 'CC-1', car: 'Civic', label: 'Pickup in', until: '2026-12-18T14:00:00Z' } }).trip, null);
});

// REQ-1364 (the owner, Dec 24: "You never built out the dynamic island stuff"): one card per person, the most pressing clock first
test('REQ-1364: the Dynamic Island card of every kind of person, and none all day for an Admin', () => {
  const none = { shift: null, job: null, claim: null, offer: null, pay: null };
  const row = (n: string, kind: 'pickup' | 'return', at: string, late = false) => ({ booking_number: n, kind, at, vehicle: 'Honda Civic', late });
  const as = (role: 'admin' | 'staff' | 'owner' | 'renter', over: Partial<GlanceInput>) => glanceView({ ...base, roles: { ...base.roles, [role]: true }, ...over }).work;
  assert.equal(as('admin', { handovers: [row('CC-1', 'pickup', '2026-12-18T17:00:00Z')] }), null, 'two hours away: nothing');
  assert.deepEqual([as('admin', { handovers: [row('CC-1', 'pickup', '2026-12-18T15:40:00Z')] })?.path, as('admin', { handovers: [row('CC-2', 'return', '2026-12-18T13:00:00Z', true)] })?.title], ['/admin/bookings/CC-1', 'Late back CC-2']);
  assert.equal(as('admin', { handovers: [row('CC-2', 'return', '2026-12-17T13:00:00Z', true)] }), null, 'half a day late is a To do, not a card');
  const job = { id: 'j1', kind: 'tracker_install', at: '2026-12-18T16:00:00Z', started: false, vehicle: 'Ram 1500', booking_number: null };
  const shift = { ends_at: '2026-12-18T22:00:00Z', jobs_left: 2 };
  assert.deepEqual(as('staff', { live: { ...none, job, shift, claim: { id: 'l1', until: '2026-12-18T15:12:00Z', owner: false } } }),
    { kind: 'lead', title: 'Your renter lead', detail: 'Contact them in time', until: '2026-12-18T15:12:00Z', path: '/staff/sales-leads/l1' });
  assert.deepEqual([as('staff', { live: { ...none, job, shift } })?.title, as('staff', { live: { ...none, shift } })?.detail, as('staff', { live: { ...none, shift: { ends_at: '2026-12-18T14:50:00Z', jobs_left: 0 } } })?.title], ['Tracker install', '2 jobs left today', 'Clock out']);
  const offer = { number: 'CC-5', vehicle: 'Kia Soul', until: '2026-12-18T20:00:00Z' };
  assert.equal(as('renter', { live: { ...none, offer, pay: offer } })?.path, '/account/bookings/CC-5/offer');
  assert.equal(as('renter', { live: { ...none, pay: offer } })?.path, '/account/bookings/CC-5/pay');
  const both = glanceView({ ...base, roles: { ...base.roles, renter: true }, live: { ...none, pay: offer }, trip: { number: 'CC-5', car: 'Kia Soul', label: 'Pickup today', until: offer.until } });
  assert.deepEqual([both.trip, both.work?.kind], [null, 'pay'], 'one card for one booking');
  assert.equal(as('renter', { live: { ...none, offer: { ...offer, until: '2026-12-21T20:00:00Z' } } }), null, 'an offer with days left has no card');
  const trip = { booking_number: 'CC-6', vehicle_name: 'Ram 1500', status: 'on_rent', pickup_at: '2026-12-10T15:00:00Z', return_at: '2026-12-18T21:00:00Z' };
  assert.deepEqual([as('owner', { carsOut: ['Ram 1500'], ownerTrips: [trip] })?.until, as('owner', { carsOut: ['Ram 1500'], ownerTrips: [{ ...trip, return_at: '2026-12-28T21:00:00Z' }] })?.until], ['2026-12-18T21:00:00Z', null]);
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
test('REQ-1369: a long car name loses its year and trim, never its model', () => {
  assert.deepEqual(['2022 Chrysler Pacifica Touring L', '2022 Honda Civic Touring', '2023 Land Rover Range Rover Sport', '2024 Mercedes-Benz C-Class C 300'].map(shortCar),
    ['Chrysler Pacifica', 'Honda Civic Touring', 'Range Rover Sport', 'Mercedes-Benz C-Class']);
});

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
  assert.equal(aps['stale-date'], Date.parse('2026-12-20T15:00:00Z') / 1000, 'REQ-1364: the phone draws it as due when the clock runs out');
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
  const job = (detail: string, until: string | null = '2026-12-18T17:00:00Z') => view({ work: { kind: 'job', title: 'Check-in CC-9', detail, until, path: '/staff/today' } });
  const j = livePushStart('work', job('Civic'), null, 1000) as { hash: string };
  assert.equal(livePushStart('work', job('Civic \u00b7 late'), j.hash, 1060), null, 'REQ-1364: a card swiped away does not come back because its words changed');
  assert.ok(livePush('work', job('Civic \u00b7 late'), livePush('work', job('Civic'), null, 1000)!.hash, 1060), 'while a running one does change');
  assert.equal(livePushStart('trip', view({}), (a as { hash: string }).hash, 1120), 'clear');
  assert.equal(livePushStart('work', view({}), null, 1180), null);
  const w = livePushStart('work', view({ work: { kind: 'help', title: 'Breakdown IN-1', detail: 'Report and photos due', until: '2026-12-19T15:00:00Z', path: '/account/incident' } }), null, 1240) as { body: string };
  assert.equal(JSON.parse(w.body).aps['content-state'].name, 'Work');
  assert.deepEqual(['1.0.37 ios', '1.0.38 ios', '1.1.0 ios', null].map(cardHasOwnPage), [false, true, true, false]);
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
// REQ-1190: tickets, tolls, invoices and expenses by voice; a day that already happened is never moved to next year
test('spoken ticket: kind, issuer, number, plate, day, amount and due date', () => {
  const n = spokenNotice('Parking ticket from the City of Toronto, notice number PT 4471 902, plate ABCD 123, on December 3rd at 3:30 pm at 12 King Street West, 75 dollars, due January 15th', NOW);
  assert.deepEqual({ ...n, text: '' }, { text: '', kind: 'parking', authority: 'City of Toronto', notice_number: 'PT4471902', plate: 'ABCD 123', day: '2026-12-03', time: '15:30', amount: 75, place: '12 King Street West', due_on: '2027-01-15', received_on: null });
  const t = spokenNotice('407 toll, plate CBXT 456, last Tuesday, $18.42', NOW);
  assert.deepEqual([t.kind, t.authority, t.day, t.time, t.amount], ['toll_invoice', '407 ETR', '2026-12-15', null, 18.42]);
});
test('spoken invoice: who, lines with quantities, due date; the spoken words are never a line', () => {
  const v = spokenInvoice('Invoice Blue Water Towing, three days of storage at 80 dollars a day and a tow for $1,250, claim CLM-1001, due January 5th', NOW);
  assert.deepEqual([v.name, v.claim, v.due_on], ['Blue Water Towing', 'CLM-1001', '2027-01-05']);
  assert.deepEqual(v.lines, [{ description: 'Storage', quantity: '3', unit: '80.00' }, { description: 'Tow', quantity: '1', unit: '1250.00' }]);
  const typed = { description: 'Typed', unit: '5.00' }, empty = { description: '', unit: '' };
  assert.deepEqual(putLines([typed, empty], v.lines, (l) => ({ description: l.description, unit: l.unit })).map((l) => l.description), ['Typed', 'Storage', 'Tow']);
});
test('spoken amounts in words, cents, terms of payment and words joined by and', () => {
  for (const [t, n] of [['two hundred fifty dollars', 250], ['one thousand five hundred dollars', 1500], ['seventy five dollars', 75], ['22 dollars and 60 cents', 22.6], ['twelve hundred dollars', 1200], ['$1,250.50', 1250.5], ['two hundred and fifty dollars', 250]] as const) assert.equal(extractSpoken(t, NOW).amount, n, t);
  assert.deepEqual(['Sam from December 28 to January 2 at sixty dollars a day', '3 days at $45.50 per day', 'sixty dollars a day', '60 dollars a day, 280 dollars total'].map((t) => extractSpoken(t, NOW).amount), [300, 136.5, null, 280]);
  const v = spokenInvoice('Invoice Bob due January 5th, cleaning and detailing one hundred twenty dollars and storage 80 dollars', NOW);
  assert.deepEqual([v.name, v.due_on, v.lines], ['Bob', '2027-01-05', [{ description: 'Cleaning and detailing', quantity: '1', unit: '120.00' }, { description: 'Storage', quantity: '1', unit: '80.00' }]]);
  const w = spokenInvoice('Bill Sam a cleaning fee of 75 dollars due in 30 days', NOW);
  assert.deepEqual([w.due_on, w.lines[0]?.description], ['2027-01-17', 'Cleaning fee']);
  const n = spokenNotice('Ticket from City of Toronto at 12 King Street received December 10, amount 75 dollars, plate ABCD 123, due December 15', NOW);
  assert.deepEqual([n.authority, n.received_on, n.amount, n.plate, n.due_on, n.place], ['City of Toronto', '2026-12-10', 75, 'ABCD 123', '2026-12-15', '12 King Street']);
});
test('spoken expense: the tax is not the amount, the day is in the past', () => {
  const x = spokenExpense('Oil change at Canadian Tire yesterday, 89 dollars plus 11.57 dollars HST, booking CC-10692', [{ code: 'maint', label: 'Oil and service' }], NOW);
  assert.deepEqual([x.amount, x.tax, x.on, x.vendor, x.category, x.booking], [89, 11.57, '2026-12-17', 'Canadian Tire', 'maint', 'CC-10692']);
});
}

test('REQ-1323: car pictures in Messages are only for bookings this person can read, never ones the app names', () => {
  const src = readFileSync(new URL('../../server/messenger.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function bookingsSeen'), src.indexOf('export async function msgRead'));
  assert.match(src, /'pics'\) return bookingPics\(await bookingsSeen\(w, p\)\)/); // REQ-1425: the photos go through the same door
  assert.match(fn, /call\(w, 'list', \{\}\)/);
  assert.match(fn, /call\(w, 'thread', \{ key: p\.key \}\)/);
  assert.equal((fn.match(/\bp\./g) ?? []).length, 1, 'the conversation key is the only thing taken from the request');
});
