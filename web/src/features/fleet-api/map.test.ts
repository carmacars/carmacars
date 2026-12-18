import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetOut, refOf, type FleetIn } from './map.ts';

const car = (o: Partial<FleetIn> = {}): FleetIn => ({
  slug: 'a-b', path: '/cars/a-b', canonical_path: '/cars/a-b', year: 2023, make: 'Kia', model: 'Seltos', trim: null, colour: 'Grey', class: 'suv',
  body_style: 'suv', seats: 5, transmission: 'automatic', fuel: 'gas', home_area: 'Toronto', car_code: 'CC-7F3A', taking_requests: true,
  daily_rate_cents: 6500, weekly_rate_cents: 0, monthly_rate_cents: 180000, km_allowance_per_day: 200, deposit_cents: 50000,
  cover: { path: 'x/1.jpg', alt: 'Kia' }, updated_at: null, ...o
});
test('a car carries the ref tag and no private field', () => {
  const o = fleetOut([car()], 'https://carmacars.ca', (p) => `https://p/${p}`, 'boook')[0]!;
  assert.equal(o.url, 'https://carmacars.ca/cars/a-b?ref=boook');
  assert.equal(o.id, 'CC-7F3A');
  assert.equal(o.weekly_cad, null);
  assert.equal(o.monthly_cad, 1800);
  assert.deepEqual(Object.keys(o).filter((k) => /plate|vin|owner|fleet/.test(k)), []);
});
test('sample cars and cars not taking requests are left out', () => {
  assert.equal(fleetOut([car({ is_sample: true }), car({ taking_requests: false }), car({ daily_rate_cents: 0 })], 'https://x', (p) => p, null).length, 0);
});
test('only boook and ajar may ask for a ref', () => {
  assert.equal(refOf('ajar'), 'ajar');
  assert.equal(refOf('evil'), null);
  assert.equal(refOf(null), null);
});
