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
