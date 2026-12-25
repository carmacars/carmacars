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
import { plainCarCopy, plainCopies, carCopyProblems } from './copy.ts';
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
test('REQ-934: a car like another one gets another text by code, and never the words of another kind of car', async () => {
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    const r = await writeCar(noModel, { vehicle_id: `v${i}`, facts: carFacts, locked: [], current: {}, others: seen, all_intros: seen }, { tries: 1, banned: [], maxSimilarity: 0.5 });
    assert.equal(r.model, 'code');
    seen.push((r.copy as { intro: string }).intro);
  }
  assert.equal(new Set(seen).size, 12);
  const words = (car: Record<string, unknown>) => Array.from({ length: 40 }, (_, n) => plainCarCopy({ ...carFacts, car }, n).intro).join(' ');
  assert.ok(!/sedan|stroller|family|groceries|trunk/i.test(words({ make: 'McLaren', model: '600LT', seats: 2 })));
  // every n is another text, and a two-door car with no seat count says nothing about its seats
  const m4 = Array.from({ length: plainCopies({ ...carFacts, car: { make: 'BMW', model: 'M4', body_style: 'Coupe' } }) }, (_, n) => plainCarCopy({ ...carFacts, car: { make: 'BMW', model: 'M4', body_style: 'Coupe' } }, n).intro);
  assert.equal(new Set(m4).size, m4.length);
  assert.ok(!/back seats|best seats|front pair|everyone/i.test(m4.join(' ')));
  assert.ok(!/sedan/i.test(words({ make: 'Volkswagen', model: 'Atlas', seats: 7 })));
});

// REQ-1093 (Google rater guidelines, Dec 10 2026): honest "Updated" dates and no exaggerated claims.
import { factsUpdated } from './lastmod.ts';
import { claimHits, claimSource } from './copy-lint.ts';
test('REQ-1093: the Updated day ignores a car row edit and takes the real fact dates', () => {
  const cars = [{ published_at: '2026-10-01T10:00:00Z', updated_at: '2026-12-12T09:00:00Z' }];
  assert.equal(factsUpdated(cars, '2026-11-20T10:00:00Z', ['2026-11-02']), '2026-11-20');
  assert.equal(factsUpdated([], null, []), null);
  const src = readFileSync(new URL('./facts.ts', import.meta.url), 'utf8');
  assert.ok(!/updated_at \?\? x\.published_at/.test(src), 'facts.ts must not date the facts by car updated_at');
});
test('REQ-1093: exaggerated claims are caught in shown text, not in code names', () => {
  for (const t of ['The #1 car rental in Toronto', 'Lowest prices guaranteed', "Toronto's best car rental", 'Award-winning service', '100% satisfaction'])
    assert.ok(claimHits(t).length > 0, t);
  for (const t of ['From $49 a day', 'Our lowest rate this week', '## 1. What this agreement is for', 'We know shops around Toronto best'])
    assert.equal(claimHits(t).length, 0, t);
  assert.equal(claimSource('const cheapest = cars[0];').length, 0);
  assert.equal(claimSource("const h = 'The best car rental in town';").length, 1);
});

// REQ-675: the AI-text detector runs in the copy checks, so the search job writes machine-sounding copy again.
import { styleProblems } from './copy.ts';
import { gscReason } from './actions-model.ts';
test('REQ-675: copy that reads as machine-written fails the checks; plain copy passes', () => {
  assert.ok(styleProblems('Elevate your trip with a seamless rental. Unlock peace of mind in Toronto.').some((p) => p.includes('machine-written')));
  assert.ok(!styleProblems('Pick the car up at our Scarborough lot. Bring your licence and a card in your name; we check both at the handover.').some((p) => p.includes('machine-written')));
});

// REQ-170: every public SEO page template carries the business block (name, address, phone, hours, offerings).
test('every SEO page template renders the business block', () => {
  const root = new URL('../../', import.meta.url);
  for (const f of ['features/seo/Shell.tsx', 'features/places/ServicePage.tsx', 'features/places/HubPage.tsx', 'features/turo-pages/TuroPage.tsx',
    'features/vehicles/parts.tsx', 'features/trackers/TrackerPage.tsx', 'app/car-rental/[slug]/page.tsx', 'app/guides/[slug]/page.tsx']) {
    assert.ok(/<BusinessInfo\b/.test(readFileSync(new URL(f, root), 'utf8')), `${f} has no <BusinessInfo />`);
  }
});

// REQ-1257: a page that still gets clicks but whose content is old is queued as "stale" and says so in words.
test('a stale page is explained as old content that still gets clicks', () => {
  const text = gscReason({ reason: 'stale', impressions: 100, ctr: 0.05, position: 4 });
  assert.match(text, /not changed for 180 days/);
});
