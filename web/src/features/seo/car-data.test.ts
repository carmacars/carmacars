// Release 36 (2001): the new free sources' parsers, the parking parser and the car data writing kit.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complaintRows, curatedSpecRows, osmParking, recallItemRows, tcRecallRows, vpicCanadaRows, wikidataRows } from './seo-data.ts';
import { drivingScore, luggageFit, renterTypes, kitRatings, kitSentences, kitTable, parkability, type KitSpec } from './car-kit.ts';
import { buildDepth } from './depth.ts';

const AT = '2026-11-11T00:00:00.000Z';
const T = { make: 'Cadillac', model: 'CTS', year: 2015 };

test('vPIC Canadian specs: the model\'s dimensions in mm (cm in the answer) and its weight, with the source', () => {
  const rows = vpicCanadaRows({ Results: [{ Specs: [{ Name: 'Model', Value: 'ATS' }, { Name: 'OL', Value: '464' }] }, { Specs: [{ Name: 'Model', Value: 'CTS' }, { Name: 'MYR', Value: '2015' }, { Name: 'OL', Value: '496.6' }, { Name: 'OW', Value: '183.3' }, { Name: 'OH', Value: '' }, { Name: 'CW', Value: '1640' }] }] }, T, AT);
  assert.deepEqual(rows.map((r) => [r.field, r.value]), [['length_mm', '4966'], ['width_mm', '1833'], ['curb_kg', '1640']]);
  assert.equal(rows[0]!.source, 'nhtsa_vpic'); assert.match(rows[0]!.source_url, /^https:\/\/vpic/);
});

test('NHTSA recall campaigns and complaints: one row per campaign, the most-reported components as common problems', () => {
  const r = recallItemRows({ results: [{ NHTSACampaignNumber: '15V123000', Component: 'ELECTRICAL SYSTEM: WIRING' }, { NHTSACampaignNumber: '', Component: 'X' }] }, T, AT);
  assert.deepEqual(r.map((x) => [x.code, x.value]), [['15V123000', 'Electrical System']]);
  const c = complaintRows({ results: [...Array(7).fill({ components: 'ENGINE,ELECTRICAL SYSTEM' }), ...Array(2).fill({ components: 'STEERING' })] }, T, AT);
  assert.deepEqual(c.map((x) => x.value), ['Electrical System (7 complaints to NHTSA)', 'Engine (7 complaints to NHTSA)']);
});

test('Transport Canada recalls: the count and each campaign, from the Name and Value list answer', () => {
  const ans = { ResultSet: [[{ Name: 'Recall number', Value: { Literal: '2015123' } }, { Name: 'System Type', Value: { Literal: 'AIR BAGS' } }], [{ Name: 'Recall number', Value: { Literal: '2015123' } }]] };
  const rows = tcRecallRows(ans, T, AT);
  assert.deepEqual(rows.map((x) => [x.field, x.value, x.code ?? null]), [['tc_recalls', '1', null], ['recall_item', 'Air Bags', 'TC 2015123']]);
  assert.deepEqual(tcRecallRows({ ResultSet: [] }, T, AT).map((x) => x.value), ['0']);
});

test('Wikidata: production years and plants of the matching model, never a year before production started', () => {
  const b = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
  const ans = { results: { bindings: [b({ model: 'http://www.wikidata.org/entity/Q1', modelLabel: 'Cadillac CTS', start: '2002-01-01', end: '2019-01-01', plantLabel: 'Lansing Grand River Assembly' }), b({ model: 'http://www.wikidata.org/entity/Q2', modelLabel: 'Escalade', start: '1998-01-01' })] } };
  const rows = wikidataRows(ans, [T, { ...T, model: 'XT9' }], AT);
  assert.deepEqual(rows.map((r) => [r.field, r.value]), [['production_start', '2002'], ['production_end', '2019'], ['assembly_plant', 'Lansing Grand River Assembly']]);
  assert.equal(rows[0]!.source_url, 'https://www.wikidata.org/wiki/Q1');
});

test('the curated CSV takes the new fields and still refuses a row without its source', () => {
  const r = curatedSpecRows([{ make: 'Cadillac', model: 'CTS', year: '2015', field: 'msrp_cad', value: '52895', source: 'oem', source_url: 'https://example.test/p' }, { make: 'Cadillac', model: 'CTS', year: '2015', field: 'carplay', value: 'Yes', source: 'oem', source_url: '' }], AT);
  assert.equal(r.rows.length, 1); assert.equal(r.rejected, 1);
});

test('OpenStreetMap parking: public lots with their detail and streets with parking lanes; private lots left out', () => {
  const rows = osmParking({ elements: [
    { type: 'way', id: 1, center: { lat: 43.65, lon: -79.38 }, tags: { amenity: 'parking', name: 'Green P 36', parking: 'multi-storey', fee: 'yes', capacity: '400' } },
    { type: 'way', id: 2, center: { lat: 43.65, lon: -79.38 }, tags: { amenity: 'parking', access: 'private', name: 'Condo lot' } },
    { type: 'node', id: 3, lat: 43.6, lon: -79.3, tags: { amenity: 'parking' } },
    { type: 'way', id: 4, center: { lat: 43.66, lon: -79.39 }, tags: { highway: 'residential', name: 'Beverley Street', 'parking:both': 'lane', 'parking:both:maxstay': '3 hours' } },
    { type: 'way', id: 5, center: { lat: 43.66, lon: -79.39 }, tags: { highway: 'residential', name: 'No Park Road', 'parking:both': 'no' } }
  ] }, AT);
  assert.deepEqual(rows.map((r) => [r.kind, r.name]), [['parking_lot', 'Green P 36'], ['street_parking', 'Beverley Street']]);
  assert.deepEqual(rows[0]!.detail, { parking: 'multi-storey', fee: 'yes', capacity: 400 });
  assert.equal(rows[1]!.detail!.maxstay, '3 hours');
});

const S = (field: string, value: string, code?: string): KitSpec => ({ field, value, code, source: 'oem', source_url: 'https://example.test/s' });
test('the writing kit: the table in its order, sentences only from values, ratings with their basis, parkability', () => {
  const specs = [S('length_mm', '4966'), S('width_mm', '1833'), S('fuel_combined_l100', '10.2'), S('msrp_cad', '52895'), S('production_start', '2014'), S('production_end', '2019'),
    S('assembly_plant', 'Lansing Grand River Assembly'), S('carplay', 'Yes'), S('android_auto', 'Yes'), S('safety_overall', '5'), S('recalls', '2')];
  assert.deepEqual(kitTable(specs).slice(0, 2), [['MSRP (Canada)', '$52,895 CAD'], ['Fuel economy, combined', '10.2 L/100 km']]);
  const text = kitSentences('2015 Cadillac CTS', specs).join(' ');
  assert.match(text, /was built from 2014 to 2019 at Lansing Grand River Assembly/);
  assert.match(text, /Apple CarPlay and Android Auto/);
  assert.doesNotMatch(text, /suitcases|Charging/);
  const r = Object.fromEntries(kitRatings(specs).map((x) => [x.label, x.score]));
  assert.equal(r['Crash safety'], 10); assert.equal(r['Recall record'], 7); assert.equal(r['Phone connection'], 10);
  assert.equal(r.Parkability, 5.1);
  assert.equal(parkability([S('width_mm', '1800')]), null);
  assert.ok(parkability([S('length_mm', '4100')])!.score === 10);
});

test('the depth sections: the ratings section and a parking section from the page data', () => {
  const facts = { brand: 'CarmaCars', minAge: 21, youngBands: [], licenceClasses: ['G'], otherLicenceReview: false, depositTiersCents: [50000], tollFeeCents: null, additionalDriverBps: null,
    deductibleCents: null, hstBps: 1300, maxDays: 30, weekFrom: 7, coverOptions: [], airports: [] };
  const d = buildDepth({ path: '/x', facts, cars: [], vehicle: { name: '2015 Cadillac CTS', specs: [S('length_mm', '4966'), S('safety_overall', '5')] },
    place: { name: 'Downtown', label: 'Downtown', kind: 'neighbourhood', region: 'CA-ON', km: 2, originLabel: 'our location', inReach: true, reachKm: 80, deliveryFromCents: null },
    pois: [{ kind: 'parking_lot', agency: null, name: 'Green P 36', km: 0.4, source: 'osm', attribution: 'x', detail: { parking: 'multi-storey', capacity: 400, fee: 'yes' } }] });
  assert.ok(d.sections.some((x) => x.id === 'ratings'));
  const pk = d.sections.find((x) => x.id === 'parking')!;
  assert.match(pk.paras[0]!, /Green P 36, 0\.4 km \(garage, 400 spaces, paid\)/);
});

test('driving score, luggage fit and renter types come only from the car\'s own figures (REQ-678)', () => {
  assert.equal(drivingScore([S('length_mm', '4966'), S('safety_overall', '5')]), null);
  const specs = [S('length_mm', '4100'), S('safety_overall', '5'), S('fuel_combined_l100', '6.0'), S('cargo_l', '500'), S('seats', '5')];
  const ds = drivingScore(specs)!;
  assert.ok(ds.score >= 1 && ds.score <= 10); assert.match(ds.basis, /mean of 4 ratings/);
  assert.equal(luggageFit([S('seats', '5')]), null);
  assert.deepEqual(luggageFit(specs)!.rows.slice(0, 3), [['Carry-on bags (40 L)', '10'], ['Medium suitcases (70 L)', '6'], ['Large suitcases (100 L)', '4']]);
  const types = renterTypes(specs).map((r) => r.type);
  assert.deepEqual(types, ['Families', 'Airport trips with luggage', 'Daily commuting and rideshare drivers', 'City driving and tight parking']);
  assert.deepEqual(renterTypes([S('length_mm', '5000')]), []);
});

test('rivals and events sections name only what the inputs hold, with their sources (REQ-678)', () => {
  const facts = { brand: 'CarmaCars', minAge: 21, youngBands: [], licenceClasses: ['G'], otherLicenceReview: false, depositTiersCents: [50000], tollFeeCents: null, additionalDriverBps: null,
    deductibleCents: null, hstBps: 1300, maxDays: 30, weekFrom: 7, coverOptions: [], airports: [], payments: ['Interac e-Transfer'], addOns: [{ label: 'Winter tire', unit: 'per_day', amountCents: 1500, capCents: 15000 }] };
  const base = { path: '/x', facts, cars: [], vehicle: { name: '2023 Toyota RAV4', specs: [S('length_mm', '4600')] } };
  const none = buildDepth(base);
  assert.ok(!none.sections.some((x) => x.id === 'rivals' || x.id === 'events'));
  const d = buildDepth({ ...base, rivals: [{ name: 'Honda CR-V', path: '/rent/honda/cr-v/2023', l100: 7.6, vclass: 'Small Sport Utility Vehicle' }],
    events: [{ name: 'CNE', city: 'Toronto', when: '2026-08-14 to 2026-09-07', path: '/events/cne', sourceName: 'CNE', sourceUrl: 'https://example.test/cne' }] });
  assert.match(d.sections.find((x) => x.id === 'rivals')!.paras[0]!, /Honda CR-V \(7\.6 L\/100 km combined\)/);
  assert.match(d.sections.find((x) => x.id === 'events')!.paras[0]!, /CNE, Toronto/);
  assert.ok(d.attributions.includes('Events: https://example.test/cne'));
  const text = d.sections.find((x) => x.id === 'car')!.paras.join(' ');
  assert.match(text, /Add-ons you can book with the 2023 Toyota RAV4: winter tire \$15 a day/);
  assert.match(text, /You can pay by Interac e-Transfer/);
});

test('costs and value sections print only recorded or dated entries (REQ-678)', () => {
  const facts = { brand: 'CarmaCars', minAge: 21, youngBands: [], licenceClasses: ['G'], otherLicenceReview: false, depositTiersCents: [50000], tollFeeCents: null, additionalDriverBps: null,
    deductibleCents: null, hstBps: 1300, maxDays: 30, weekFrom: 7, coverOptions: [], airports: [] };
  const base = { path: '/x', facts, cars: [], vehicle: { name: '2023 Toyota RAV4', specs: [S('length_mm', '4600')] } };
  assert.ok(!buildDepth({ ...base, costFacts: { costs: [], value: null } }).sections.some((x) => x.id === 'costs' || x.id === 'value'));
  const d = buildDepth({ ...base, costFacts: { costs: [
    { kind: 'oil', basis: 'recorded', n: 3, amount_cents: 14000, low_cents: 10000, high_cents: 18000, dated_on: '2026-11-02', label: null, source_name: null, source_url: null },
    { kind: 'tires', basis: 'entered', n: 1, amount_cents: 80000, low_cents: null, high_cents: null, dated_on: '2026-12-01', label: 'Four all-season tires', source_name: 'Example Shop', source_url: 'https://example.test/t' }],
    value: { black_book_cents: 3000000, n: 2, msrp_cad: 4000000, ask_min_cents: null, ask_max_cents: null } } });
  const c = d.sections.find((x) => x.id === 'costs')!;
  assert.deepEqual(c.table!.rows[0], ['Oil change', '$140 ($100 to $180)', 'What it cost CarmaCars, 3 jobs, latest 2026-11-02']);
  assert.deepEqual(c.table!.rows[1]!.slice(0, 1).concat(c.table!.rows[1]!.slice(2)), ['Four all-season tires', 'Example Shop, 2026-12-01']);
  assert.match(d.sections.find((x) => x.id === 'value')!.paras[0]!, /\$30,000.*25% below its \$40,000 CAD list price/);
  assert.ok(d.attributions.includes('Price: https://example.test/t'));
});

test('the value section compares the cars we bought with their Black Book value (REQ-678, 5972)', () => {
  const facts = { brand: 'CarmaCars', minAge: 21, youngBands: [], licenceClasses: ['G'], otherLicenceReview: false, depositTiersCents: [50000], tollFeeCents: null, additionalDriverBps: null,
    deductibleCents: null, hstBps: 1300, maxDays: 30, weekFrom: 7, coverOptions: [], airports: [] };
  const d = buildDepth({ path: '/x', facts, cars: [], vehicle: { name: '2020 Mercedes-Benz CLA-Class', specs: [S('length_mm', '4600')] },
    costFacts: { costs: [], value: { black_book_cents: 3000000, purchase_cents: 4000000, n_purchase: 2, black_book_of_bought_cents: 3000000, n: 2, msrp_cad: null, ask_min_cents: null, ask_max_cents: null } } });
  assert.match(d.sections.find((x) => x.id === 'value')!.paras.join(' '), /We paid \$40,000 on average for 2 of these cars.*\$30,000, 25% below what we paid/);
});

test('Wikidata: the generation of a model year is a named generation in production that year, never a variant (REQ-678)', () => {
  const bind = (id: string, label: string, start: string, end?: string) => ({ model: { value: `http://www.wikidata.org/entity/${id}` }, modelLabel: { value: label }, start: { value: start }, ...(end ? { end: { value: end } } : {}) });
  const answer = { results: { bindings: [bind('Q1', 'Toyota Corolla', '1966-01-01'), bind('Q2', 'Toyota Corolla (E210)', '2018-01-01'), bind('Q3', 'Toyota Corolla (E170)', '2013-01-01', '2019-01-01'), bind('Q4', 'Toyota Corolla GR', '2022-01-01')] } };
  const rows = wikidataRows(answer, [{ make: 'Toyota', model: 'Corolla', year: 2019 }, { make: 'Toyota', model: 'Corolla', year: 2023 }, { make: 'Toyota', model: 'Corolla', year: 2005 }], AT).filter((r) => r.field === 'generation');
  assert.deepEqual(rows.map((r) => [r.year, r.value]), [[2019, 'Toyota Corolla (E210)'], [2023, 'Toyota Corolla (E210)']]);
  assert.equal(rows[0]!.source, 'wikidata');
});

test('estimates: worked out from the car\'s own figures or its class, with the rule, and never over a sourced value (REQ-678)', async () => {
  const { estimateFigures } = await import('./car-kit.ts');
  const e = (specs: KitSpec[], year?: number, seg?: string) => Object.fromEntries(estimateFigures(specs, year, seg).map((x) => [x.item, x.value]));
  const a = e([S('hp', '158'), S('curb_kg', '1300'), S('engine', '2.0L I4'), S('tire_size', '215/55R17')], 2022);
  assert.equal(a['0 to 60 mph'], 'about 8.1 s'); assert.equal(a['Oil capacity with filter'], 'about 4.4 L'); assert.equal(a['Oil grade'], '0W-20 synthetic');
  assert.equal(a['Oil change'], 'about $95 ($80 to $120)'); assert.equal(a['Tires, a set of four'], 'about $760 ($190 each)'); assert.equal(a['Rims, one alloy wheel'], 'about $230');
  assert.equal(e([S('zero_100_s', '6.0'), S('zero_60_mph', '5.6')])['0 to 60 mph'], undefined);
  assert.equal(e([S('zero_100_s', '6.0')])['0 to 60 mph'], 'about 5.8 s');
  const ev = e([S('kwh100_combined', '17'), S('hp', '300')]); assert.equal(ev['Oil change'], undefined);
  const seg = e([], 2021, 'Small Sport Utility Vehicle'); assert.equal(seg['Oil change'], 'about $95 ($80 to $120)'); assert.equal(seg['Rims, one alloy wheel'], 'about $180');
  assert.deepEqual(e([]), {});
});
