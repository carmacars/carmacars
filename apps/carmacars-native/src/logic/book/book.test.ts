import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickDay } from './pick.ts';
import { clock, monthCells, shortDate } from './dates.ts';

// REQ-844: the car page's and the request form's date picker refuse what the website's calendar refuses (book flow)
const days = { '2026-12-10': { full: true }, '2026-12-12': { freeFrom: 900, text: 'free from 3:00 p.m.' } };
const o = { min: '2026-12-08', maxDays: 30, days };

test('the first tap is the pickup, the second the return', () => {
  const a = pickDay('2026-12-08', { from: '', to: '' }, o);
  assert.equal(a.from, '2026-12-08'); assert.equal(a.to, ''); assert.equal(a.say, 'Pickup Tue, Dec 8. Now pick a return date.');
  const b = pickDay('2026-12-09', a, o);
  assert.deepEqual([b.from, b.to, b.bad], ['2026-12-08', '2026-12-09', false]);
  assert.equal(b.say, 'Tue, Dec 8 to Wed, Dec 9, 1 day.');
});

test('a past day, a taken day, a stretch across a booking and a too long stretch are refused', () => {
  assert.equal(pickDay('2026-12-01', { from: '', to: '' }, o).say, 'That date has passed.');
  assert.equal(pickDay('2026-12-10', { from: '', to: '' }, o).say, 'Thu, Dec 10 is not available for this car.');
  const x = pickDay('2026-12-11', { from: '2026-12-08', to: '' }, o);
  assert.equal(x.bad, true); assert.equal(x.from, '2026-12-08'); assert.equal(x.to, '');
  assert.equal(pickDay('2027-02-01', { from: '2026-12-13', to: '' }, o).say, 'One booking covers up to 30 days.');
});

test('dates read as the website writes them', () => {
  assert.equal(shortDate('2026-11-20'), 'Fri, Nov 20');
  assert.equal(clock('00:30'), '12:30 a.m.'); assert.equal(clock('13:00'), '1:00 p.m.');
  assert.equal(monthCells('2026-11').length, 30);
});

test('the request form takes the car page link and prices it as the website does (quote options, add-ons, age band)', async () => {
  const { fromLink, emptyRequest } = await import('./form.ts');
  const { addonsFromQuery, quoteOptions, stepOfKey } = await import('./web.ts');
  assert.deepEqual(fromLink({ from: '2026-12-01', to: '2026-12-04', tf: '09:30', deliver: '1' }, '2026-12-08'), { tf: '09:30', pickupAt: 'delivery' });
  assert.deepEqual(fromLink({ from: '2026-12-10', to: '2026-12-12', collect: 'airport', promo: 'win-10' }, '2026-12-08'), { from: '2026-12-10', to: '2026-12-12', returnAt: 'airport', promo: 'WIN-10' });
  const d = { ...emptyRequest('jetta'), from: '2026-12-10', dobY: '2003', dobM: '12', dobD: '11', pickupAt: 'airport' as const, pickupAirport: 'YYZ', coverage: '3',
    addons: addonsFromQuery('baby_seat:2,chauffeur:1:4,BAD:1'), promo: 'win-10' };
  const o = quoteOptions(d, { todayIso: '2026-12-08', bookingType: 'standard' });
  assert.equal(o.drivers[0]!.age_band, '21_to_25');
  assert.deepEqual(o.pickup_location, { kind: 'airport', airport_code: 'YYZ' });
  assert.equal(o.pickup_method, 'delivered'); assert.equal(o.return_method, 'returned'); assert.equal(o.coverage_option, 3);
  assert.deepEqual(o.addons, [{ code: 'baby_seat', quantity: 2 }, { code: 'chauffeur', quantity: 1, hours: 4 }]);
  assert.equal(o.promo_code, 'WIN-10');
  assert.equal(stepOfKey('drivers.0.email'), 2); assert.equal(stepOfKey('agree'), 5);
});
