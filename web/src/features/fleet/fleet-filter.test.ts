import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fleetRows, type FleetCar } from './fleet-filter.ts';

type C = FleetCar & { fam: string; colour: string };
const car = (id: string, make: string, fam: string, colour: string): C => ({ vehicle_id: id, make, model: fam, fam, colour, year: 2022, trim: null, body_style: 'Sedan', fuel: 'gasoline', classes: [], seats: 5, transmission: 'Automatic', daily_rate_cents: 6000 });
const cars = [car('a', 'Toyota', 'Corolla', 'White'), car('b', 'Toyota', 'Camry', 'Black'), car('c', 'Honda', 'Civic', 'White')];
const base = { cls: [], seats: 'any', trans: 'any', inst: false, make: '', model: '', col: [] as string[], maxDollars: 999, words: [] };
const run = (f: Partial<typeof base>) => fleetRows(cars, { ...base, ...f }, { avail: null, hasDates: false, sort: 'featured', labels: {}, makeOf: (c) => c.make, familyOf: (c) => c.fam, colourOf: (c) => c.colour })
  .filter((r) => r.ok).map((r) => r.c.vehicle_id).sort();

test('REQ-405: /cars filters by make, by model within the make, and by colour', () => {
  assert.deepEqual(run({}), ['a', 'b', 'c']);
  assert.deepEqual(run({ make: 'Toyota' }), ['a', 'b']);
  assert.deepEqual(run({ make: 'Toyota', model: 'Camry' }), ['b']);
  assert.deepEqual(run({ col: ['White'] }), ['a', 'c']);
  assert.deepEqual(run({ make: 'Toyota', col: ['White'] }), ['a']);
  assert.deepEqual(run({ make: 'Honda', col: ['Black'] }), []);
});
