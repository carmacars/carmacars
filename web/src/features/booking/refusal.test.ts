import assert from 'node:assert/strict';
import { test } from 'node:test';
import { at, nearestFree, timeProblem } from '../calendar/availability.ts';
import { cleanName, freeCarFilters, planAges, sameName } from './request-options.ts';
import { KEPT_HERE, addonsNote, refusalResult, transient, uniqueDrivers } from './refusal.ts';

test('a refusal with a field puts the same message beside that field', () => {
  const r = refusalResult({ code: 'notice', field: 'dates', message: 'Pickup needs at least 2 hours of notice from now. Choose a later pickup time.', unexpected: false });
  assert.deepEqual(r, { ok: false, code: 'notice', message: 'Pickup needs at least 2 hours of notice from now. Choose a later pickup time.', fieldErrors: { dates: 'Pickup needs at least 2 hours of notice from now. Choose a later pickup time.' } });
});
test('a refusal without a field has the message only', () => {
  assert.equal(refusalResult({ code: 'rate_limited', field: null, message: 'Wait an hour.', unexpected: false }).fieldErrors, undefined);
});
test('no reason read: the answers are saved on the device, and nobody is told to call', () => {
  assert.equal(refusalResult(null).message, KEPT_HERE);
  assert.equal(refusalResult(null).code, 'unexpected');
  assert.doesNotMatch(KEPT_HERE, /call us/i);
});
test('an unexpected error says staff will contact them only when the follow-up was kept', () => {
  const m = 'Something went wrong on our side, not yours. We kept your request and our team will contact you to finish it.';
  assert.equal(refusalResult({ code: 'unexpected', field: null, message: m, unexpected: true, logged: true }).message, m);
  assert.equal(refusalResult({ code: 'unexpected', field: null, message: m, unexpected: true, logged: false }).message, KEPT_HERE);
});
test('the renter and a driver listed twice are sent once', () => {
  const renter = { full_name: 'Ana  Diaz', date_of_birth: '1990-01-02' };
  const out = uniqueDrivers(renter, [{ full_name: 'ana diaz', date_of_birth: '1990-01-02' }, { full_name: 'Ben Roy', date_of_birth: '1991-03-04' }, { full_name: 'Ben  Roy ', date_of_birth: '1991-03-04' }, { full_name: 'Ben Roy', date_of_birth: '1992-03-04' }]);
  assert.deepEqual(out.map((d) => d.date_of_birth), ['1991-03-04', '1992-03-04']);
});
test('a busy database or no answer is tried once more; a refusal is not', () => {
  assert.equal(transient(new TypeError('fetch failed')), true);
  assert.equal(transient(Object.assign(new Error('canceling statement due to statement timeout'), { name: 'DbError', code: '57014' })), true);
  assert.equal(transient(Object.assign(new Error('A mobile number is needed'), { name: 'DbError', code: '22023' })), false);
});
test('the add-ons a request is sent without are named for staff, inside the note limit', () => {
  assert.equal(addonsNote('Flight AC 123', [{ code: 'baby_seat', quantity: 2 }, { code: 'chauffeur', quantity: 1, hours: 4 }, { code: 'x', quantity: 0 }], 500),
    'Add-ons asked for, not added online, please confirm: 2 x baby seat, 1 x chauffeur (4 h). Flight AC 123');
  assert.equal(addonsNote('y'.repeat(600), [{ code: 'baby_seat', quantity: 1 }], 500).length, 500);
});

test('REQ-1310: the whole name typed in both boxes is split, a legal name is never shortened', () => {
  const c = (first: string, last: string) => { const n = cleanName({ first, last }); return `${n.first}|${n.last}`; };
  assert.equal(c('Ana Diaz', 'ana  DIAZ'), 'Ana|DIAZ');
  assert.equal(c('Ana Maria Diaz', 'Ana Maria Diaz'), 'Ana Maria|Diaz');
  assert.equal(c('Juan Carlos', 'Carlos'), 'Juan Carlos|Carlos');
  assert.equal(c('Singh', 'Singh Gill'), 'Singh|Singh Gill');
  assert.equal(c('Ana Maria Diaz', 'Maria Diaz'), 'Ana Maria Diaz|Maria Diaz');
  assert.equal(c('Ali', 'Ali'), 'Ali|Ali');
  assert.equal(c('Mary Jane', 'Watson'), 'Mary Jane|Watson');
});

test('REQ-1310: the same person whatever the case, accents or middle name; a relative is not', () => {
  assert.ok(sameName('avery TESTER', 'Avery Middle Tester'));
  assert.ok(sameName('Zoë O\'Neil', 'zoe oneil'));
  assert.ok(!sameName('Dina Tester', 'Maya Tester'));
});

test('REQ-1311: the free cars are asked for the drivers and options of the form', () => {
  const ask = (...bands: string[]) => JSON.parse(JSON.stringify(freeCarFilters({ drivers: bands.map((age_band) => ({ age_band })), pickup_method: 'delivered', rentalcover_quote_id: 'q1' })));
  assert.deepEqual(ask('26_plus', '18_to_20'), { young: true, options: { drivers: [{ age_band: '26_plus' }, { age_band: '18_to_20' }], pickup_method: 'delivered' } });
  assert.equal(ask('21_to_25').young, false);
});

test('REQ-1311: a taken car offers its nearest free dates of the same length, never in the past', () => {
  const blocks: Array<[number, number]> = [[at('2027-01-18', '08:30'), at('2027-01-20', '11:30')]];
  const ask = { from: '2027-01-17', tf: '10:00', to: '2027-01-20', tt: '10:00', blocks, until: '2027-06-01' };
  assert.deepEqual(nearestFree({ ...ask, earliest: at('2027-01-02') }), [{ from: '2027-01-14', to: '2027-01-17' }, { from: '2027-01-21', to: '2027-01-24' }]);
  assert.deepEqual(nearestFree({ ...ask, earliest: at('2027-01-15') }), [{ from: '2027-01-21', to: '2027-01-24' }]);
  assert.deepEqual(nearestFree({ ...ask, earliest: at('2027-01-15'), until: '2027-01-22' }), []);
});

test('REQ-1311: the notice message ends with one full stop', () => {
  const m = timeProblem({ from: '2027-01-05', tf: '09:00', to: '2027-01-05', tt: '18:00', blocks: [], todayIso: '2027-01-05', nowMinutes: 955, noticeMinutes: 120, noticeText: '2 hours', turnaroundText: '90 minutes' });
  assert.match(m, /6:00 p\.m\.$/);
  assert.doesNotMatch(m, /\.\.$/);
});

test('REQ-1563: the Protection Plan is offered only when every driver is 19 to 75 on the pickup day', () => {
  const born = (dobY: string) => ({ dobY, dobM: '01', dobD: '10' });
  const on = '2027-01-06';
  assert.equal(planAges({ ...born('2008'), drivers: [] }, on), false); // 18, 19 four days later
  assert.equal(planAges({ ...born('2008'), drivers: [] }, '2027-01-10'), true);
  assert.equal(planAges({ ...born('1951'), drivers: [] }, '2027-01-10'), false); // 76
  assert.equal(planAges({ ...born('1990'), drivers: [born('2008')] }, on), false);
  assert.equal(planAges({ ...born(''), drivers: [born('1990')] }, on), true); // not typed yet
});
