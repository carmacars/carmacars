import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colourOf, importRow, isHotelListing, planSite, type SiteCar } from './shopify.ts';
import { runNeedsLog } from './run-log.ts';

// REQ-706: a partner's store against the cars on file. Hotel listings are never new cars; a colour in brackets is its own car.
const car = (title: string, photos = 2): SiteCar => ({ title, handle: title, make: null, model: null, trim: null, year: null, class: 'luxury', body: null, base_cents: 30000, photos: Array.from({ length: photos }, (_, i) => `https://x/${title}${i}.jpg`), collections: [] });

test('a hotel listing is not a car of its own', () => {
  assert.equal(isHotelListing('Porsche Cayenne - Hotel'), true);
  assert.equal(isHotelListing('Porsche Cayenne'), false);
  const plan = planSite([car('Porsche Cayenne - Hotel'), car('Range Rover Sport V8 - Hotel')], []);
  assert.equal(plan.create.length, 0);
  assert.equal(isHotelListing('BMW X5 \u2013 Hotel'), true);
  assert.equal(isHotelListing('BMW X5 - Hotel Rate'), true);
});

test('a hotel listing with no base listing matches the car on file by its stripped title', () => {
  const fleet = [{ id: 'a', sheet: 'Audi S5', name: 'Audi S5' }];
  const plan = planSite([car('Audi S5 - Hotel'), car('Dodge Viper - Hotel')], fleet);
  assert.equal(plan.create.length, 0);
  assert.deepEqual(plan.matches.map((m) => m.vehicle_id), ['a']);
});

test('the same model in two colours is two cars', () => {
  const fleet = [{ id: 'a', sheet: 'Range Rover Velar', name: 'Land Rover Range Rover Velar' }, { id: 'b', sheet: 'Range Rover Velar', name: 'Land Rover Range Rover Velar' }];
  const plan = planSite([car('Range Rover Velar (White)')], fleet);
  assert.deepEqual(plan.create.map((c) => c.title), ['Range Rover Velar (White)']);
  assert.equal(plan.ambiguous.length, 0);
});

test('an unmarked tie is still left for a person, and a rerun adds nothing', () => {
  const fleet = [{ id: 'a', sheet: 'Mercedes C43 AMG', name: 'x' }, { id: 'b', sheet: 'Mercedes C43 AMG', name: 'x' }];
  assert.deepEqual(planSite([car('Mercedes C43 AMG')], fleet).ambiguous, ['Mercedes C43 AMG']);
  const after = [...fleet, { id: 'c', sheet: 'Mercedes C43 (White)', name: 'x' }];
  const again = planSite([car('Mercedes C43 (White)')], after);
  assert.equal(again.create.length, 0);
  // REQ-737: the one car on file under the site's exact title takes its photos; a title two cars share stays a person's choice
  assert.deepEqual(again.matches.map((m) => m.vehicle_id), ['c']);
  assert.deepEqual(planSite([car('Mercedes C43 AMG'), car('Mercedes C43 AMG (Black)')], [{ id: 'a', sheet: 'Mercedes C43 AMG', name: 'x' }, { id: 'b', sheet: 'Mercedes C43 AMG (Black)', name: 'x' }]).matches.map((m) => m.vehicle_id), ['a', 'b']);
});

test('a new car takes its colour from its title', () => {
  assert.equal(colourOf('Lamborghini Urus (Grey)'), 'Grey');
  assert.equal(colourOf('Mercedes G63 AMG'), null);
  assert.equal(importRow(car('Range Rover Velar (White)')).colour, 'White');
});

test('a title that joins or splits letters and digits names the same car', () => {
  const fleet = [{ id: 'a', sheet: '2020 BMW X4 M40i', name: 'BMW X4 M40i' }, { id: 'b', sheet: '2021 Mercedes-Benz GLB GLB35 AMG', name: 'GLB35' }, { id: 'c', sheet: 'Mercedes-Benz GLE GLE53 AMG', name: 'GLE53' }];
  const plan = planSite([car('BMW X4M40'), car('Mercedes-Benz GLB 35 AMG'), car('Mercedes GLE 53 AMG')], fleet);
  assert.equal(plan.create.length, 0);
  assert.deepEqual(plan.matches.map((m) => m.vehicle_id).sort(), ['a', 'b', 'c']);
});

test('REQ-910: a clean partner site run is not an error; a run with failures or ambiguous cars is', () => {
  assert.equal(runNeedsLog({ added: 3, copied: 5, failed: 0, ambiguous: 0, done: true }), false);
  assert.equal(runNeedsLog({ added: 0, copied: 0, failed: 0, ambiguous: 0, done: true }), false);
  assert.equal(runNeedsLog({ added: 0, copied: 2, failed: 1, ambiguous: 0, done: false }), true);
  // REQ-1059: ambiguous cars go to an Admin To do, never the site's errors
  assert.equal(runNeedsLog({ added: 1, copied: 0, failed: 0, ambiguous: 2, done: true }), false);
});
