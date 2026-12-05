import test from 'node:test';
import assert from 'node:assert/strict';
import { classOf, importRow, jpegUrl, nameTokens, planSite, siteCars } from './shopify.ts';

const P = (title: string, price: string, n = 2) => ({ title, handle: title.toLowerCase().replace(/\W+/g, '-'), variants: [{ price }],
  images: Array.from({ length: n }, (_, i) => ({ src: `https://cdn.shopify.com/s/files/1/x/files/${title.replace(/\W+/g, '')}_${i}.heic?v=1` })) });

test('a photo is asked for as a JPEG', () => {
  const u = new URL(jpegUrl('https://cdn.shopify.com/s/files/1/x/files/a.heic?v=1')!);
  assert.equal(u.searchParams.get('format'), 'jpg'); assert.equal(u.searchParams.get('v'), '1');
  assert.equal(jpegUrl('http://insecure.example.test/a.jpg'), null);
});

test('every collection counts, the chauffeur one too (the owner: every car of both companies)', () => {
  const cars = siteCars([{ handle: 'suv', products: [P('BMW X5', '280.00')] }, { handle: 'chaffeur-services', products: [P('BMW X5', '280.00'), P('Mercedes S680 Chauffeur', '500.00')] },
    { handle: 'hotel-vehicles', products: [P('Cadillac Escalade', '400.00')] }]);
  assert.deepEqual(cars.map((c) => c.title), ['BMW X5', 'Mercedes S680 Chauffeur', 'Cadillac Escalade']);
  assert.equal(cars[0]!.class, 'suv'); assert.equal(cars[0]!.body, 'SUV');
  assert.equal(cars[2]!.class, 'luxury');
  assert.equal(cars[0]!.base_cents, 28000);
});

test('the collection order decides the class', () => {
  assert.equal(classOf(['sedans', '01-motors-exotics']).class, 'exotic');
  assert.equal(classOf(['frontpage']).class, 'luxury');
});

test('words ignore colours and filler', () => {
  assert.deepEqual(nameTokens('Mercedes C43 AMG Blue'), ['mercedes', 'c43', 'amg']);
  assert.deepEqual(nameTokens('BMW 3 Series'), ['bmw', '3']);
  assert.ok(nameTokens('BMW M4 Comp Convertible').includes('competition'));
});

test('a site car goes to the most alike car on file; two colours of one model get nothing; the rest are added', () => {
  const fleet = [{ id: 'a', sheet: 'Mercedes A220', name: 'x' }, { id: 'b', sheet: 'Mercedes A35 AMG', name: 'x' }, { id: 'c1', sheet: 'Mercedes C43 AMG Blue', name: 'x' },
    { id: 'c2', sheet: 'Mercedes C43 AMG Grey', name: 'x' }, { id: 'm', sheet: 'BMW M4', name: 'x' }, { id: 'mc', sheet: 'BMW M4 Competition Black', name: 'x' }];
  const site = siteCars([{ handle: 'luxury-car-rentals', products: [P('Mercedes A220 AMG', '140.00'), P('Mercedes C43 AMG', '300.00'), P('BMW M4 Comp Convertible', '550.00'), P('Corvette C8 Stingray', '650.00'), P('Free Car', '')] }]);
  const plan = planSite(site, fleet);
  assert.deepEqual(plan.matches.map((m) => m.vehicle_id), ['a', 'mc']);
  assert.deepEqual(plan.ambiguous, ['Mercedes C43 AMG']);
  assert.deepEqual(plan.create.map((c) => c.title), ['Corvette C8 Stingray']);
});

test('the import row for a new car repeats the one price and names make and model', () => {
  const [c] = siteCars([{ handle: 'sedans', products: [P('Dodge Challenger', '180.00')] }]);
  const r = importRow(c!);
  assert.equal(r.base, 18000); assert.equal(r.multi, 18000); assert.equal(r.long, 18000);
  assert.equal(r.make, 'Dodge'); assert.equal(r.model, 'Challenger'); assert.equal(r.class, 'premium'); assert.equal(r.year, 2025);
});
