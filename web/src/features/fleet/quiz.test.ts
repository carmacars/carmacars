import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, fits, fromParam, pick, toParam, type Quiz } from './quiz.ts';
import type { CarRow } from '@/lib/types';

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
