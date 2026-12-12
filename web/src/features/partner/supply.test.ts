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
import { filterCars, matches, whoseChoices, type CarFacts } from '../car-picker/model.ts';
const cf = (id: string, o: Partial<CarFacts>): CarFacts => ({ id, make: 'Honda', model: 'Civic', year: 2019, trim: null, plate: null, code: null, fleet: null, group: 'owner', whose_id: 'o1', whose: 'Ali Khan', ...o });
const pickCars = [{ id: 'a', label: '2019 Honda Civic' }, { id: 'b', label: '2021 Toyota Corolla' }, { id: 'c', label: '2018 Porsche Cayenne' }];
const pickIndex = new Map([['a', cf('a', { plate: 'CKLM 123', code: 'CC-7F3A', fleet: 'F-014' })], ['b', cf('b', { make: 'Toyota', model: 'Corolla', year: 2021, group: 'partner', whose_id: 'p1', whose: '01 Motors' })],
  ['c', cf('c', { make: 'Porsche', model: 'Cayenne', year: 2018, group: 'company', whose_id: 'o9', whose: 'CarmaCars' })]]);
test('car picker matches make, model, year, plate, car code, fleet number and owner', () => {
  for (const q of ['honda', 'civic 2019', 'cklm123', 'CKLM 123', 'cc-7f3a', '7f3a', 'f-014', 'ali']) assert.equal(matches(pickCars[0]!, pickIndex.get('a'), q), true, q);
  assert.equal(matches(pickCars[0]!, pickIndex.get('a'), 'corolla'), false);
});
test('car picker filters by company, partner and owner and keeps the chosen car', () => {
  assert.deepEqual(filterCars(pickCars, pickIndex, '', 'company').map((c) => c.id), ['c']);
  assert.deepEqual(filterCars(pickCars, pickIndex, '', 'p1').map((c) => c.id), ['b']);
  assert.deepEqual(filterCars(pickCars, pickIndex, '', 'o1').map((c) => c.id), ['a']);
  assert.deepEqual(filterCars(pickCars, pickIndex, 'corolla', '', 'a').map((c) => c.id), ['a', 'b']);
  assert.deepEqual(whoseChoices(pickCars, pickIndex).map((x) => x.label), ['All cars', 'Company cars', 'Partner: 01 Motors', 'Owner: Ali Khan']);
});
