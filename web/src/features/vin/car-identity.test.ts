import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carBody, carIdentity, carMake, carShown, familyGroups } from './car-identity.ts';

// The same cases as supabase/tests/99_r48an_renders_identity.sql (app.car_identity, 3151).
const CASES = JSON.parse(readFileSync(new URL('./car-identity.cases.json', import.meta.url), 'utf8')) as Array<[string, string, string | null, string, string, string | null]>;

describe('one make, model family and trim per car (3151)', () => {
  for (const [make, model, trim, wMake, wModel, wTrim] of CASES) {
    it(`${make} ${model}${trim ? ` / ${trim}` : ''}`, () => {
      const id = carIdentity(make, model, trim);
      assert.deepEqual([id.make, id.model, id.trim], [wMake, wModel, wTrim]);
    });
  }
  it('an unknown model of a make we keep families for is flagged, another make is not', () => {
    assert.equal(carIdentity('Audi', 'Zeppelin', null).known, false);
    assert.equal(carIdentity('Acme', 'Thing', null).known, null);
  });
  it('REQ-1317: a listing typed wrong reads right: a model as the make, a model cut in two, one wrong letter, an electric car as gasoline', () => {
    const say = (make: string, model: string, trim: string | null, fuel = 'gasoline') => { const s = carShown({ make, model, trim, fuel }); return [s.make, s.model, s.trim, s.fuel].join('|'); };
    assert.equal(say('Elantra', 'N', null), 'Hyundai|Elantra|N|gasoline');
    assert.equal(say('Hyundai', 'Santa', 'Fe'), 'Hyundai|Santa Fe||gasoline');
    assert.match(say('Lamborghini', 'Huracon', 'Evo Spyder'), /^Lamborghini\|Huracan\|Evo Spyder/);
    assert.match(say('Porsche', 'Taycan', 'Turbo'), /electric$/);
    assert.equal(say('Toyota', 'Camry', 'SE'), 'Toyota|Camry|SE|gasoline');
  });
  it('one body name', () => {
    assert.deepEqual(['Compact SUV', 'Mid-size sedan', 'Four-door coupe', 'Pickup truck', 'Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)', 'Cabriolet', 'Minivan', 'Hatchback'].map(carBody),
      ['SUV', 'Sedan', 'Coupe', 'Pickup truck', 'SUV', 'Convertible', 'Minivan', 'Hatchback']);
  });
  it('the filter lists families only: CLA 250 and CLA-Class are one option', () => {
    const g = familyGroups([{ make: 'Mercedes', model: 'CLA 250' }, { make: 'Mercedes-Benz', model: 'CLA-Class', trim: 'CLA250-4M' }, { make: 'BMW', model: '330i' }, { make: 'BMW', model: '3 Series', trim: 'M340i' }]);
    assert.deepEqual(g, [{ make: 'BMW', families: [{ model: '3 Series', count: 2 }] }, { make: 'Mercedes-Benz', families: [{ model: 'CLA-Class', count: 2 }] }]);
  });
});

describe('near-duplicate makes cannot come back (REQ-1155)', () => {
  it('a one-letter typo of a known make is that make', () => {
    const want: Record<string, string> = { 'Mecedes Benz': 'Mercedes-Benz', 'Mercedes Bens': 'Mercedes-Benz', 'Mercedez-Benz': 'Mercedes-Benz', Toyata: 'Toyota', Volkswagon: 'Volkswagen', Porshe: 'Porsche' };
    for (const [t, m] of Object.entries(want)) assert.equal(carMake(t), m, t);
  });
  it('short names and unknown makes are left as typed', () => {
    for (const t of ['Kia', 'Ram', 'Ford', 'Acme Motors']) assert.equal(carMake(t), t);
  });
  it('the make filter lists Mercedes-Benz once for every spelling', () => {
    const mk = ['Mecedes Benz', 'Mercedes Benz', 'Mercedes-Benz'].map((m) => carMake(m));
    assert.deepEqual([...new Set(mk)], ['Mercedes-Benz']);
  });
});
