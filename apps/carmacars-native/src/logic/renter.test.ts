import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { activeCount, datesProblem, familyOf, makeOptions, noFilters, searchCars } from './search.ts';
import { nextStep, sortTrips } from './trip.ts';
import { targetFor } from './links.ts';
import { consentsLeft, initialsLeft, initialsOf, progress, stageOf } from './esign.ts';
import type { Available, CarCard, EsignView } from '../shared.ts';
import { sentence } from './words.ts';

const car = (slug: string, make: string, model: string, trim: string | null, o: Partial<CarCard> = {}): CarCard => ({ vehicle_id: `v-${slug}`, slug, year: 2023, make, model, trim, classes: ['sedan'], seats: 5,
  transmission: 'Automatic', fuel: 'gas', daily_rate_cents: 9000, cover: null, ...o });
const CARS = [car('c300', 'Mercedes-Benz', 'C300', '4MATIC'), car('c-class', 'Mercedes-Benz', 'C-Class', 'C300', { daily_rate_cents: 11000 }), car('glc', 'Mercedes-Benz', 'GLC', 'GLC300', { classes: ['suv'], daily_rate_cents: 14000 }),
  car('civic', 'Honda', 'Civic', 'LX', { daily_rate_cents: 6000, transmission: 'Manual' }), car('sienna', 'Toyota', 'Sienna', null, { classes: ['van'], seats: 8, daily_rate_cents: 12000 })];
const quote = (slug: string, daily: number): Available => ({ vehicle_id: `v-${slug}`, slug, daily_rate_cents: daily, billable_days: 3, rental_charge_cents: daily * 3, subtotal_cents: daily * 3, hst_cents: 0, total_cents: daily * 3, deposit_cents: 50000 });

// ---------------------------------------------------------------- search
test('search: "C300" and "C-Class" are one model family, as on the site', () => {
  assert.equal(familyOf(CARS[0]!).model, 'C-Class');
  assert.equal(familyOf(CARS[1]!).model, 'C-Class');
  const o = makeOptions(CARS, 'Mercedes-Benz');
  assert.deepEqual(o.makes, ['Honda', 'Mercedes-Benz', 'Toyota']);
  assert.deepEqual(o.families.map((f) => f.model), ['C-Class', 'GLC']);
  assert.deepEqual(makeOptions(CARS, null).families, []);
  assert.deepEqual(searchCars(CARS, { ...noFilters(), make: 'Mercedes-Benz', family: 'C-Class' }, null).map((h) => h.car.slug), ['c300', 'c-class']);
});

test('search: type, seats, transmission and the daily rate narrow the list; the count is the badge', () => {
  assert.deepEqual(searchCars(CARS, { ...noFilters(), classes: ['suv', 'van'] }, null).map((h) => h.car.slug), ['glc', 'sienna']);
  assert.deepEqual(searchCars(CARS, { ...noFilters(), seats: 7 }, null).map((h) => h.car.slug), ['sienna']);
  assert.deepEqual(searchCars(CARS, { ...noFilters(), transmission: 'manual' }, null).map((h) => h.car.slug), ['civic']);
  assert.deepEqual(searchCars(CARS, { ...noFilters(), maxDailyCents: 9000 }, null).map((h) => h.car.slug), ['c300', 'civic']);
  assert.equal(activeCount({ ...noFilters(), classes: ['suv', 'van'], seats: 7, maxDailyCents: 9000 }), 4);
  assert.equal(activeCount(noFilters()), 0);
});

test('search: with dates, only the free cars show, at the price for those dates', () => {
  const free = [quote('civic', 7500), quote('glc', 13000)];
  const hits = searchCars(CARS, noFilters(), free, 'price_low');
  assert.deepEqual(hits.map((h) => [h.car.slug, h.quote?.total_cents]), [['civic', 22500], ['glc', 39000]]);
  // the rate filter follows the dates' rate, not the list rate (the Civic is $75 a day that weekend, not $60)
  assert.deepEqual(searchCars(CARS, { ...noFilters(), maxDailyCents: 7000 }, free).map((h) => h.car.slug), []);
  assert.deepEqual(searchCars(CARS, noFilters(), [], 'price_high'), []);
  assert.deepEqual(searchCars(CARS, noFilters(), null, 'price_high').map((h) => h.car.slug)[0], 'glc');
});

test('search: dates in the past, backwards or too long are said before the server is asked', () => {
  assert.equal(datesProblem('2026-11-19', '2026-11-22', '2026-11-20', 30), 'The pickup date has passed.');
  assert.equal(datesProblem('2026-11-22', '2026-11-22', '2026-11-20', 30), 'The return date must be after the pickup date.');
  assert.equal(datesProblem('2026-11-22', '2027-01-22', '2026-11-20', 30), 'The longest rental is 30 days.');
  assert.equal(datesProblem('2026-11-20', '2026-11-22', '2026-11-20', 30), null);
  assert.equal(datesProblem(null, '2026-11-22', '2026-11-20', 30), null);
});

// ---------------------------------------------------------------- trips
const trip = (o: Record<string, unknown>) => ({ booking_number: 'CC-1042', status: 'confirmed', pickup_at: '2026-11-21T15:00:00Z', return_at: '2026-11-24T15:00:00Z', ...o });
test('trip: the one button follows what the server says is next, and goes where the button of the site goes', () => {
  assert.equal(nextStep(trip({ status: 'offered', sign_pay: { step: 'offer', due_cents: 0 } })).key, 'offer');
  assert.deepEqual(nextStep(trip({ status: 'pending_payment', sign_pay: { step: 'sign', due_cents: 30000 } })), { key: 'sign', title: 'Sign your rental agreement', cta: 'Read and sign', path: '/account/bookings/CC-1042/checkout' });
  assert.match(nextStep(trip({ status: 'pending_payment', sign_pay: { step: 'sign', due_cents: 30000, stale: true } })).title, /updated agreement/);
  assert.equal(nextStep(trip({ status: 'pending_payment', sign_pay: { step: 'drivers', due_cents: 30000 } })).cta, null);
  assert.equal(nextStep(trip({ status: 'pending_payment', sign_pay: { step: 'pay', due_cents: 30000 } })).path, '/account/bookings/CC-1042/checkout#pay');
  const need = { complete: false, items: [
    { key: 'dob', label: 'Your date of birth', status: 'done' as const, reason: null, action: null },
    { key: 'address', label: 'Your home address', status: 'missing' as const, reason: null, action: { label: 'Add it', path: '/account/profile' } },
    { key: 'licence', label: 'Your driver\'s licence', status: 'rejected' as const, reason: 'Blurry', action: { label: 'Take it again', path: '/account/bookings/CC-1042/verify' } },
    { key: 'review', label: 'Your selfie', status: 'review' as const, reason: null, action: null }] };
  // what was not accepted comes before what is missing
  assert.deepEqual(nextStep(trip({ still_needed: need })), { key: 'need', title: 'Not accepted: Your driver\'s licence', cta: 'Take it again', path: '/account/bookings/CC-1042/verify' });
  assert.equal(nextStep(trip({ still_needed: { ...need, items: need.items.slice(0, 2) } })).title, 'Your home address');
  assert.equal(nextStep(trip({ still_needed: { complete: false, items: [need.items[3]!] } })).key, 'none');
  assert.equal(nextStep(trip({}), { selfCheckin: true }).path, '/account/bookings/CC-1042/pickup');
  assert.equal(nextStep(trip({})).key, 'none');
  assert.equal(nextStep(trip({ status: 'on_rent' })).key, 'extend');
  assert.equal(nextStep(trip({ status: 'closed', still_needed: need })).key, 'none');
  // every address a next step gives is one the app opens as a screen
  for (const t of [trip({ status: 'pending_payment', sign_pay: { step: 'sign', due_cents: 1 } }), trip({ status: 'pending_payment', sign_pay: { step: 'pay', due_cents: 1 } }), trip({ still_needed: need }), trip({ status: 'on_rent' })]) {
    assert.equal(targetFor(nextStep(t).path)?.kind, 'screen', nextStep(t).path ?? '');
  }
  assert.deepEqual(targetFor(nextStep(trip({}), { selfCheckin: true }).path), { kind: 'screen', href: '/trip/CC-1042/checkin' });
});
test('trips: on trip first, then upcoming by pickup, then past newest first', () => {
  const list = [{ status: 'closed', pickup_at: '2026-01-01' }, { status: 'confirmed', pickup_at: '2026-12-01' }, { status: 'on_rent', pickup_at: '2026-11-19' }, { status: 'requested', pickup_at: '2026-11-25' }, { status: 'cancelled', pickup_at: '2026-06-01' }];
  const s = sortTrips(list);
  assert.deepEqual(s.current.map((b) => b.status), ['on_rent', 'requested', 'confirmed']);
  assert.deepEqual(s.past.map((b) => b.status), ['cancelled', 'closed']);
});

// ---------------------------------------------------------------- signing
const view = (o: Partial<EsignView> = {}): EsignView => ({ id: 's1', signer_name: 'Rita Renter', channels: [{ channel: 'sms', to: '(647) •••-••99' }], code_sent_to: null, verified: false, viewed: false, code_required: false,
  required_initials: ['km', 'fuel'], required_consents: ['esign', 'erecords', 'card'], initials: [], consents: [], signature: null, signed: false, ready: false, ...o });
test('signing: one step at a time, in the order the site asks, and the code only when Program settings ask for it', () => {
  assert.equal(stageOf(view()), 'read');
  assert.equal(stageOf(view({ code_required: true })), 'code');
  assert.equal(stageOf(view({ code_required: true, verified: true })), 'read');
  assert.equal(stageOf(view({ viewed: true })), 'initials');
  assert.deepEqual(initialsLeft(view({ viewed: true, initials: ['km'] })), ['fuel']);
  assert.equal(stageOf(view({ viewed: true, initials: ['km', 'fuel'] })), 'consents');
  assert.deepEqual(consentsLeft(view({ consents: ['esign'] })), ['erecords', 'card']);
  assert.equal(stageOf(view({ viewed: true, initials: ['km', 'fuel'], consents: ['esign', 'erecords', 'card'] })), 'signature');
  assert.equal(stageOf(view({ viewed: true, initials: ['km', 'fuel'], consents: ['esign', 'erecords', 'card'], signature: 'drawn' })), 'ready');
  assert.equal(stageOf(view({ signed: true })), 'done');
  assert.deepEqual(progress(view({ viewed: true, initials: ['km'] })), { done: 2, total: 7 });
  assert.deepEqual(progress(view({ code_required: true, verified: true })), { done: 1, total: 8 });
  assert.equal(initialsOf(' rita marie  renter '), 'RMR');
});

// REQ-844: every booking page of the site opens its own screen; Sign and pay is one screen that links to the signing
test('links: the booking pages open their native screens, messages with the ask prefill', () => {
  const at = (u: string) => targetFor(u);
  assert.deepEqual(at('/account/bookings/cc-1042/offer'), { kind: 'screen', href: '/trip/CC-1042/offer' });
  assert.deepEqual(at('/account/bookings/CC-1042/addons/pay'), { kind: 'screen', href: '/trip/CC-1042/addons-pay' });
  assert.deepEqual(at('/account/bookings/CC-1042/checkout'), { kind: 'screen', href: '/trip/CC-1042/pay' });
  assert.deepEqual(at('/account/bookings/CC-1042/returned'), { kind: 'screen', href: '/trip/CC-1042/checkout' });
  assert.deepEqual(at('/account/bookings/CC-1042/check-in'), { kind: 'screen', href: '/trip/CC-1042/check-in' });
  assert.deepEqual(at('/account/bookings/CC-1042?ask=driver#messages'), { kind: 'screen', href: '/trip/CC-1042/chat?ask=driver' });
  assert.deepEqual(at('/account/bookings/CC-1042#documents'), { kind: 'screen', href: '/trip/CC-1042' });
  assert.deepEqual(at('/account'), { kind: 'screen', href: '/trips' });
  assert.deepEqual(at('/account/trackers'), { kind: 'screen', href: '/trackers' });
});

test('initials are sent as a drawing: the server refuses typed ones (REQ-1428)', () => {
  const files = readdirSync(new URL('../', import.meta.url).pathname, { recursive: true }).map(String).filter((f) => f.endsWith('.tsx'));
  const typed = files.filter((f) => /kind: 'initial',[^}]*typed/.test(readFileSync(new URL(`../${f}`, import.meta.url).pathname, 'utf8')));
  assert.deepEqual(typed, []);
  // REQ-1435: what the agreement still needs is asked before the first step (scripts/sign-live-test.mjs signs for real)
  const sign = readFileSync(new URL('../../app/trip/[number]/sign.tsx', import.meta.url).pathname.replaceAll('%5B', '[').replaceAll('%5D', ']'), 'utf8');
  assert.ok(sign.indexOf('<DetailsForm') > 0 && sign.indexOf('<DetailsForm') < sign.indexOf('<EsignSteps'));
});

test('a sentence that ends in a time has one full stop (REQ-1438)', () => {
  assert.equal(sentence('Mon, Dec 28, 8:00 a.m.'), 'Mon, Dec 28, 8:00 a.m.');
  assert.equal(sentence('Monday'), 'Monday.');
});
