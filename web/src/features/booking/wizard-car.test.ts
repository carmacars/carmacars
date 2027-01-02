import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toWizardCar } from './wizard-car.ts';
import { fromCentsOf, fromLine, pickAsk, typeHref, typeLine, typeProblem, type TypePrice } from './category.ts';

test('the request form car from public.booking_car (0102)', () => {
  const c = toWizardCar({
    vehicle_id: 'v1', slug: '2021-kia-forte', make: 'Kia', model: 'Forte', year: null, trim: 'LX', name: 'Kia Forte LX, black', from_cents: 5500,
    daily_rate_cents: 6000, weekend_rate_cents: 6500, weekly_rate_cents: 38500, monthly_rate_cents: 150000, multi_day_rate_cents: 5800,
    insurance_included: true, no_credit_card: null, delivery_fee_cents: 5000, pickup_fee_cents: 4000, owner_location: false, allows_18_to_20: false,
    is_sample: false, cover: { path: 'a/b.jpg', alt: null }
  });
  assert.deepEqual(c, {
    slug: '2021-kia-forte', vehicleId: 'v1', name: 'Kia Forte', year: null, trim: 'LX', daily: 6000, weekend: 6500, weekly: 38500, monthly: 150000, multi: 5800,
    insuranceIncluded: true, noCreditCard: false, delivery: 5000, pickup: 4000, ownerLocation: false, allowsYoung: false, cover: { path: 'a/b.jpg', alt: '' }, from: 5500, isSample: false, planOffered: true
  });
});

test('1202: a car at the RentalCover cap offers no Protection Plan', () => {
  const base = { vehicle_id: 'v2', slug: 's', make: 'M', model: 'X', year: 2024, trim: null, name: 'M X', from_cents: 1, daily_rate_cents: 1, weekend_rate_cents: 1, weekly_rate_cents: 7,
    monthly_rate_cents: 30, delivery_fee_cents: 0, pickup_fee_cents: 0, owner_location: false, allows_18_to_20: false, cover: null };
  assert.equal(toWizardCar({ ...base, protection_plan_offered: false }).planOffered, false);
  assert.equal(toWizardCar(base).planOffered, true);
});

// REQ-1515: a type always says what it costs or plainly that there is none, and the car is asked for again only when its price can change
const t = (x: Partial<TypePrice>): TypePrice => ({ code: 'economy_sedan', label: 'Economy sedan', state: 'free', from_cents: 6000, ...x });
test('a type shows its price, or that it has no car; an insurance replacement shows no price', () => {
  assert.deepEqual([typeLine(t({})), typeLine(t({}), true), typeLine(t({ state: 'none', from_cents: undefined })), fromLine(t({ from_cents: 6050 })), fromLine(t({ state: 'none', from_cents: undefined }))],
    ['Economy sedan, from $60 a day', 'Economy sedan', 'Economy sedan (none right now)', 'From $60.50 a day', 'None right now']);
  assert.deepEqual([typeProblem(t({})), typeProblem(t({ state: 'taken' })), typeProblem(t({ state: 'none', label: 'SUV' })), typeProblem(null)],
    ['', 'No economy sedan is available for these dates. Change the dates or choose another type.', 'We have no SUV right now. Choose another type or a car.', '']);
});
test('the summary before dates says the price of the type, as its line does, not the month rate of the car picked for it', () => {
  assert.deepEqual([fromCentsOf(t({ from_cents: 13500 }), { from: 9000 }), fromCentsOf(t({ from_cents: 13500 }), null), fromCentsOf(t({ state: 'none', from_cents: undefined }), { from: 9000 }), fromCentsOf(null, { from: 9000 }), fromCentsOf(null, null)], [13500, 13500, 0, 9000, 0]);
});
test('the pick is asked again for other dates or drivers, never for a promo code or the plan quote', () => {
  const x = { category: 'suv', from: '2027-02-01', to: '2027-02-03', tf: '10:00', tt: '10:00', options: { drivers: [{ age_band: '26_plus' }] as object[], promo_code: undefined as string | undefined } };
  const k = (y: object) => JSON.stringify(pickAsk({ ...x, ...y }));
  assert.equal(k({}), k({ options: { ...x.options, promo_code: 'WIN10', rentalcover_quote_id: 'q' } }));
  assert.notEqual(k({}), k({ options: { drivers: [{ age_band: '18_to_20' }] } }));
  assert.notEqual(k({}), k({ to: '2027-02-04' }));
  assert.equal(typeHref('suv', '?from=2027-02-01&to=2027-02-03&make=BMW'), '/book?type=suv&from=2027-02-01&to=2027-02-03');
});
