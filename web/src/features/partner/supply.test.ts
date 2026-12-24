import test from 'node:test';
import assert from 'node:assert/strict';
import { filterBySupply, partnerSteps, supplyFilter } from './supply.ts';

const cars = [{ id: 'a', supply_group: 'ours' }, { id: 'b', supply_group: 'o1_motors' }, { id: 'c', supply_group: 'partner' }, { id: 'd' }];

test('the Sales filter splits 01 Motors, other partners and our own', () => {
  assert.deepEqual(filterBySupply(cars, 'o1_motors').map((c) => c.id), ['b']);
  assert.deepEqual(filterBySupply(cars, 'partner').map((c) => c.id), ['c']);
  assert.deepEqual(filterBySupply(cars, 'ours').map((c) => c.id), ['a', 'd']);
  assert.equal(filterBySupply(cars, 'all').length, 4);
});
test('an unknown filter value shows all cars', () => assert.equal(supplyFilter('x'), 'all'));
test('the partner steps show until the partner ID is on file', () => {
  const c = { group: 'o1_motors' as const, partner_id: 'p', partner: '01 Motors', has_partner_id: false };
  assert.equal(partnerSteps(c).length, 4);
  assert.match(partnerSteps(c)[1]!, /01 Motors/);
  assert.deepEqual(partnerSteps({ ...c, has_partner_id: true }), []);
  assert.deepEqual(partnerSteps(null), []);
});

// REQ-1078: the shared car search and whose filter
import { carFacets, carPasses, carRef, carRefs, filterCars, matches, NO_CAR_CHOICE, readCarChoice, whoseChoices, withCarChoice, type CarChoice, type CarFacts } from '../car-picker/model.ts';
const cf = (id: string, o: Partial<CarFacts>): CarFacts => ({ id, make: 'Honda', model: 'Civic', year: 2019, trim: null, plate: null, code: null, fleet: null, group: 'owner', whose_id: 'o1', whose: 'Ali Khan', ...o });
const by = (o: Partial<CarChoice>): CarChoice => ({ ...NO_CAR_CHOICE, ...o });
const pickCars = [{ id: 'a', label: '2019 Honda Civic' }, { id: 'b', label: '2021 Toyota Corolla' }, { id: 'c', label: '2018 Porsche Cayenne' }];
const pickIndex = new Map([['a', cf('a', { plate: 'CKLM 123', code: 'CC-7F3A', fleet: 'F-014' })], ['b', cf('b', { make: 'Toyota', model: 'Corolla', year: 2021, group: 'partner', whose_id: 'p1', whose: '01 Motors' })],
  ['c', cf('c', { make: 'Porsche', model: 'Cayenne', year: 2018, group: 'company', whose_id: 'o9', whose: 'CarmaCars' })]]);
test('car picker matches make, model, year, plate, car code, fleet number and owner', () => {
  for (const q of ['honda', 'civic 2019', 'cklm123', 'CKLM 123', 'cc-7f3a', '7f3a', 'f-014', 'ali']) assert.equal(matches(pickCars[0]!, pickIndex.get('a'), q), true, q);
  assert.equal(matches(pickCars[0]!, pickIndex.get('a'), 'corolla'), false);
});
test('car picker filters by company, partner and owner and keeps the chosen car', () => {
  assert.deepEqual(filterCars(pickCars, pickIndex, '', by({ whose: 'company' })).map((c) => c.id), ['c']);
  assert.deepEqual(filterCars(pickCars, pickIndex, '', by({ whose: 'p1' })).map((c) => c.id), ['b']);
  assert.deepEqual(filterCars(pickCars, pickIndex, '', by({ whose: 'o1' })).map((c) => c.id), ['a']);
  assert.deepEqual(filterCars(pickCars, pickIndex, 'corolla', NO_CAR_CHOICE, 'a').map((c) => c.id), ['a', 'b']);
  assert.deepEqual(whoseChoices(pickCars, pickIndex).map((x) => x.label), ['All cars', 'Ours (not a partner\'s)', 'Company cars', 'Partner: 01 Motors', 'Owner: Ali Khan']);
});

// REQ-1356: whose car, make, model and class, on every staff list that shows a car
test('REQ-1356: the car filter keeps ours, a partner, a make, a model and a class', () => {
  const all = [cf('a', { classes: ['Economy'] }), cf('b', { make: 'Toyota', model: 'Corolla', group: 'partner', whose_id: 'p1', whose: '01 Motors', classes: ['Economy', 'Sedan'] }), cf('c', { make: 'Porsche', model: 'Cayenne', group: 'company', whose_id: 'o9', whose: 'CarmaCars', classes: ['SUV'] })];
  const ids = (c: Partial<CarChoice>) => all.filter((f) => carPasses(f, by(c))).map((f) => f.id).join('');
  assert.deepEqual([ids({}), ids({ whose: 'ours' }), ids({ whose: 'p1' }), ids({ make: 'Honda' }), ids({ cls: 'Economy' }), ids({ whose: 'ours', cls: 'Economy' })], ['abc', 'ac', 'b', 'a', 'ab', 'a']);
  assert.equal(carPasses(undefined, by({ make: 'Honda' })), false); // a row with no car is not "a Honda"
  assert.deepEqual(carFacets(all, by({ whose: 'ours' })).make.map((o) => o.label), ['Honda (1)', 'Porsche (1)']);
  assert.deepEqual(withCarChoice(by({ make: 'Honda', model: 'Civic' }), 'make', 'Toyota'), by({ make: 'Toyota' }));
  assert.deepEqual(readCarChoice((n) => ({ car_whose: 'p1', car_class: 'SUV' })[n]), by({ whose: 'p1', cls: 'SUV' }));
});
test('REQ-1356: the car of a row is its car id, else its booking or its own id, and only when it shows a car', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.equal(carRef({ vehicle_id: id, booking_number: 'CC-10001' }), id);
  assert.equal(carRef({ vehicle: '2019 Honda Civic', booking_number: 'CC-10001', id }), 'CC-10001');
  assert.equal(carRef({ plate: null, id }), id);
  assert.equal(carRef({ amount_cents: 5, id }), null);
  assert.equal(carRefs([{ amount_cents: 5, id }]), null);
});

// REQ-1078: the car search with owner and partner names is for staff only: no public, renter or owner page or feature uses it
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
test('the staff car picker and its owner and partner index are never used by public, renter or owner code', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|mjs)$/.test(n) ? [p] : []; });
  const banned = ['src/app/cars', 'src/app/account', 'src/app/owner', 'src/app/car-rental', 'src/app/[lang]', 'src/features/booking', 'src/features/car', 'src/features/fleet', 'src/features/places', 'src/features/seo', 'src/features/owner', 'src/features/vehicles/LeadForm.tsx'];
  const hits = banned.flatMap((b) => (statSync(b, { throwIfNoEntry: false })?.isDirectory() ? walk(b) : statSync(b, { throwIfNoEntry: false }) ? [b] : []))
    .filter((f) => /car-picker|car-index/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
  assert.match(readFileSync('src/app/api/staff/car-index/route.ts', 'utf8'), /realUser\(\)[\s\S]*ops_read/);
});

// REQ-1078 (7th pass, Dec 13): an Admin or staff form that picks from the whole fleet uses the car field (search and whose car),
// never a plain select
test('every Admin and staff form field that lists the whole fleet is a car field', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : []; });
  const fleet = /\{ name: 'vehicle(?:_id)?', label: '[^']*', type: '(\w+)'(?: as const)?, (?:required: true, )?options: (?:vehicles\.rows|v\.vehicles|s\.vehicles|carOptions)\b/g;
  const found = ['src/app/admin', 'src/app/staff', 'src/features'].flatMap(walk).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(fleet)].map((m) => `${f}: ${m[1]}`));
  assert.ok(found.length >= 5, found.join('\n'));
  assert.deepEqual(found.filter((x) => !x.endsWith(': car')), []);
});

// REQ-911: every staff form with a car field uses the shared picker (search and the whose filter), never a plain car list
test('REQ-911: the staff car fields use the shared car picker', () => {
  for (const f of ['src/features/finance/InvoiceBuilder.tsx', 'src/features/expenses/ExpenseCapture.tsx', 'src/features/reviews/OutsideReviewForm.tsx', 'src/features/admin/Act.tsx']) {
    const s = readFileSync(f, 'utf8');
    assert.match(s, /<CarPicker |<FilterSelect /, f);
    assert.doesNotMatch(s, /cars\??\.map\(\(c\) => <option /, f);
  }
});

// REQ-911: the partner portal reads no staff car index, so its car pickers must still search by the label.
test('a car picker with no index still filters by its label, and the partner forms use it', async () => {
  const mine = [{ id: 'x', label: '2019 Honda Civic, ABCD123' }, { id: 'y', label: '2021 Kia Rio, ZZZZ999' }];
  assert.deepEqual(filterCars(mine, new Map(), 'civic', NO_CAR_CHOICE).map((c) => c.id), ['x']);
  const { readFileSync } = await import('node:fs');
  for (const f of ['src/features/partner-portal/PartnerForms.tsx']) {
    const s = readFileSync(f, 'utf8');
    assert.match(s, /<CarPicker /, f);
    assert.doesNotMatch(s, /<select[^>]*id="(pb-car|po-car)"/, f);
  }
});
