import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-094: the public site shows car codes, never the fleet size.
test('the about page does not print how many cars are listed', () => {
  const src = readFileSync(new URL('../../app/about/page.tsx', import.meta.url), 'utf8');
  assert.ok(!/Cars listed/.test(src));
  assert.ok(!/\{f\.fleet\.realCars\}/.test(src));
  assert.ok(!/\{c\.count\}/.test(src));
});

// REQ-934 (Dec 12): car pages written by plain code first; the model only when the code's page fails the checks.
import { plainCarCopy, carCopyProblems } from './copy.ts';
import { writeCar } from './worker.ts';
const carFacts = {
  brand: 'CarmaCars', car: { year: 2021, make: 'Hyundai', model: 'Tucson', trim: 'Preferred', colour: 'White', seats: 5, transmission: 'Automatic', fuel: 'Gas',
    drivetrain: 'All-wheel drive', body_style: 'SUV', equipment_known: ['Apple CarPlay', 'Android Auto', 'Heated seats', 'Backup camera', 'Bluetooth', 'Blind spot monitoring'] },
  prices: { daily: '$79', delivery_fee: '$40' }, place: { city: 'Toronto', area: 'Scarborough' },
  rules: { min_age: 21, licence: 'A full G licence', card: 'A credit card in the driver\'s name', identity: 'Photo ID that matches the licence' },
  included: ['Third-party liability coverage', 'Roadside assistance', 'Handover in person'], photos: ['front_left', 'interior']
};
const noModel = { name: 'none', model: 'none', generate: async () => { throw new Error('the model must not be called'); } } as never;
test('REQ-934: a car page by plain code passes every check and never calls the model', async () => {
  const c = plainCarCopy(carFacts);
  assert.deepEqual(carCopyProblems(c, carFacts), []);
  const r = await writeCar(noModel, { vehicle_id: 'v1', facts: carFacts, locked: [], current: {}, others: [], all_intros: [] }, { tries: 2, banned: [], maxSimilarity: 0.5 });
  assert.equal(r.ok, true);
  assert.equal(r.model, 'code');
  assert.equal(r.neurons, 0);
});
test('REQ-934: when the code page repeats another car, the model still writes it (fallback)', async () => {
  let called = 0;
  const model = { name: 'api', model: 'm', generate: async () => { called++; return { ok: false, reason: 'unavailable', message: 'down' }; } } as never;
  const twin = plainCarCopy(carFacts).intro;
  await writeCar(model, { vehicle_id: 'v1', facts: carFacts, locked: [], current: {}, others: [twin], all_intros: [twin] }, { tries: 1, banned: [], maxSimilarity: 0.5 });
  assert.equal(called, 1);
});
