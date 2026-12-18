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
  assert.equal(stepOfKey('drivers.0.email'), 2); assert.equal(stepOfKey('agree'), 5);  // REQ-1171: the chat's accident link starts an insurance replacement; it has no coverage price and its fields sit on step 3
  assert.deepEqual(fromLink({ cover: '5' }, '2026-12-08'), { coverage: '5' });
  assert.equal(quoteOptions({ ...d, coverage: '5' }, { todayIso: '2026-12-08', bookingType: 'standard' }).coverage_option, undefined);
  assert.equal(stepOfKey('insInsurer'), 3); assert.equal(emptyRequest().insInsurer, '');
});

// moved from the first request screen's tests (src/logic/booking.ts, removed): the rules the request form still uses
test('the driver\'s age counts on the pickup date, not today, and sets the young driver band the quote prices', async () => {
  const { ageOn, band } = await import('./web.ts');
  assert.equal(ageOn('2005', '11', '22', '2026-11-21'), 20);
  assert.equal(ageOn('2005', '11', '21', '2026-11-21'), 21);
  assert.equal(ageOn('2005', '2', '30', '2026-11-21'), null);
  assert.equal(band(ageOn('2005', '11', '22', '2026-11-21')), '18_to_20');
  assert.equal(band(ageOn('2005', '11', '21', '2026-11-21')), '21_to_25');
  assert.equal(band(null), '26_plus');
});

test('one request has one key, however often Send is pressed', async () => {
  const { requestKey } = await import('./form.ts');
  assert.match(requestKey('3f2c1a9e-77aa-4b0e-9c1d-000000000001'), /^app-[A-Za-z0-9-]{8,100}$/);
  assert.equal(requestKey('3f2c1a9e-77aa-4b0e-9c1d-000000000001'), requestKey('3f2c1a9e-77aa-4b0e-9c1d-000000000001'));
});
