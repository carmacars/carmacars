import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, fits, fromParam, pick, toParam, type Quiz } from './quiz.ts';
import type { CarRow } from '@/lib/types';
import { fleetRows, type FleetCar } from './fleet-filter.ts';

const car = (o: Partial<CarRow>) => ({ daily_rate_cents: 6000, seats: 5, fuel: 'gasoline', transmission: 'Automatic', allows_18_to_20: false, classes: [], body_style: 'Sedan', is_featured: false, ...o }) as CarRow;
const q = (o: Partial<Quiz>): Quiz => ({ ...EMPTY, ...o });

test('quiz: budget, seats, gearbox and the 18 to 20 rule rule cars out', () => {
  assert.equal(fits(car({ daily_rate_cents: 12000 }), q({ budget: 100 })), false);
  assert.equal(fits(car({ seats: 5 }), q({ seats: '7' })), false);
  assert.equal(fits(car({ transmission: 'Manual' }), q({ trans: 'Automatic' })), false);
  assert.equal(fits(car({}), q({ age: 'u21' })), false);
  assert.equal(fits(car({ allows_18_to_20: true }), q({ age: 'u21' })), true);
});

test('quiz: fuel answers', () => {
  assert.equal(fits(car({ fuel: 'hybrid' }), q({ fuel: 'efficient' })), true);
  assert.equal(fits(car({ fuel: 'gasoline' }), q({ fuel: 'efficient' })), false);
  assert.equal(fits(car({ fuel: 'plug-in hybrid' }), q({ fuel: 'gas' })), false);
  assert.equal(fits(car({ fuel: 'electric' }), q({ fuel: 'electric' })), true);
});

test('quiz: best match first, ties keep the site order', () => {
  const a = car({ slug: 'a' }); const b = car({ slug: 'b', fuel: 'hybrid' }); const c = car({ slug: 'c' });
  assert.deepEqual(pick([a, b, c], q({ use: 'city' })).map((x) => x.slug), ['b', 'a', 'c']);
});

test('quiz: the address form round-trips and rejects junk', () => {
  const a = q({ budget: 100, seats: '7', fuel: 'efficient', use: 'family' });
  assert.deepEqual(fromParam(toParam(a)), a);
  assert.equal(fromParam('x|y'), null);
  assert.equal(fromParam(null), null);
});


type FC = FleetCar & { fam: string; colour: string };
const fcar = (id: string, make: string, fam: string, colour: string): FC => ({ vehicle_id: id, make, model: fam, fam, colour, year: 2022, trim: null, body_style: 'Sedan', fuel: 'gasoline', classes: [], seats: 5, transmission: 'Automatic', daily_rate_cents: 6000 });
const fcars = [fcar('a', 'Toyota', 'Corolla', 'White'), fcar('b', 'Toyota', 'Camry', 'Black'), fcar('c', 'Honda', 'Civic', 'White')];
const fbase = { cls: [], seats: 'any', trans: 'any', inst: false, make: '', model: '', col: [] as string[], maxDollars: 999, words: [] };
const frun = (f: Partial<typeof fbase>) => fleetRows(fcars, { ...fbase, ...f }, { avail: null, hasDates: false, sort: 'featured', labels: {}, makeOf: (c) => c.make, familyOf: (c) => c.fam, colourOf: (c) => c.colour })
  .filter((r) => r.ok).map((r) => r.c.vehicle_id).sort();

test('REQ-405: /cars filters by make, by model within the make, and by colour', () => {
  assert.deepEqual(frun({}), ['a', 'b', 'c']);
  assert.deepEqual(frun({ make: 'Toyota' }), ['a', 'b']);
  assert.deepEqual(frun({ make: 'Toyota', model: 'Camry' }), ['b']);
  assert.deepEqual(frun({ col: ['White'] }), ['a', 'c']);
  assert.deepEqual(frun({ make: 'Toyota', col: ['White'] }), ['a']);
  assert.deepEqual(frun({ make: 'Honda', col: ['Black'] }), []);
  // REQ-1017: in Trending a pinned car, then the cars with a studio (edited) first photo; a real but unedited photo does not lead
  const led = [fcars[0]!, { ...fcars[1]!, cover: { generated: true } }, { ...fcars[2]!, pinned: true }];
  assert.deepEqual(fleetRows(led, fbase, { avail: null, hasDates: false, sort: 'featured', labels: {}, makeOf: (c) => c.make, familyOf: (c) => c.fam, colourOf: (c) => c.colour }).map((r) => r.c.vehicle_id), ['c', 'b', 'a']);
});
