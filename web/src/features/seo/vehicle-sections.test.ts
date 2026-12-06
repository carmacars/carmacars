// REQ-678: every section of the owner's Nov 30 list on a vehicle page in a place, a sample per body type and an electric car.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDepth, type DepthFacts, type DepthPoi } from './depth.ts';
import { buildVehicleSections, drivingScore, VEHICLE_DEPTH_OMIT, isElectric, mergeVehicleDepth, paymentsLine, requiredSections, SCORE_METHOD, VEHICLE_ORDER, type VsExtras, type VsInput, type VsPowertrain } from './vehicle-sections.ts';
import { bagsFit, BAG_PRESETS } from './luggage.ts';
import type { KitSpec } from './car-kit.ts';
import type { CostFacts } from './depth.ts';

const FACTS: DepthFacts = {
  brand: 'CarmaCars', minAge: 21, youngBands: [{ from: 21, to: 24, feeCents: 2500 }], licenceClasses: ['G'], otherLicenceReview: true, depositTiersCents: [50000], tollFeeCents: 1500,
  additionalDriverBps: 2500, deductibleCents: 250000, hstBps: 1300, maxDays: 30, weekFrom: 5, coverOptions: ['OPCF 27 on your own policy'], airports: ['Toronto Pearson'],
  fuel: { gasCents: 145, premiumExtraCents: 20, kwhCents: 15 }
};
const PLACE = { slug: 'port-credit', name: 'Port Credit', label: 'Port Credit', kind: 'neighbourhood', region: 'CA-ON', parentCity: 'Mississauga', km: 21.4, originLabel: 'our location',
  inReach: true, reachKm: 80, deliveryFromCents: 5000, airport: { name: 'Toronto Pearson International Airport', iata: 'YYZ', km: 14 },
  nearby: [{ name: 'Lakeview', path: '/cars/toyota/camry/2020/lakeview', km: 3 }, { name: 'Clarkson', path: '/cars/toyota/camry/2020/clarkson', km: 5 }] };
const POIS: DepthPoi[] = [
  { kind: 'go_station', agency: 'GO Transit', name: 'Port Credit GO', km: 0.6, source: 'gtfs', attribution: 'Stops: GO Transit GTFS (Metrolinx Open Data Licence)' },
  { kind: 'bus_stop', agency: 'MiWay', name: 'Lakeshore Rd at Hurontario St', km: 0.3, source: 'gtfs', attribution: 'Stops: MiWay GTFS (City of Mississauga Open Data Licence)' },
  { kind: 'parking_lot', agency: null, name: 'Elizabeth St lot', km: 0.4, source: 'osm', attribution: 'Parking: © OpenStreetMap contributors (ODbL)', detail: { capacity: 80, fee: 'yes' } }
];
const EXTRAS: VsExtras = {
  fleet: { cars: 3, colours: ['Grey', 'White'], seats: 5, tank_l: 60, fuel_grade: 'regular' },
  tires: { sets: [{ size: '235/45R18', brand: 'Michelin', season: 'all_season', n: 2 }] },
  oil: { interval_km: 8000, interval_months: 6, excluded_fuels: ['electric'] },
  trips: { n: 12, avg_days: 6.5, avg_km_day: 140, short: 4, week: 6, month: 2, occasions: 1, no_claim: 11 },
  events: [{ name: 'A waterfront festival', category: 'festival', venue: 'The harbour', city: 'Mississauga', starts_on: null, ends_on: null, usual_months: 'July', summary: null,
    source_name: 'The organiser', source_url: 'https://example.org/festival', km: 1.2 }],
  addons: [{ name: 'Child seat', description: null, unit: 'per_day', price_cents: 1500, cap_cents: 7500 }],
  payments: { card_types: 'credit', cards: true }
};
// public.vehicle_cost_facts (5971, 5972): the costs on our own records, a shop's dated price and the value
const COST_FACTS: CostFacts = {
  costs: [{ kind: 'oil', basis: 'recorded', n: 4, amount_cents: 8900, low_cents: 7900, high_cents: 9900, dated_on: '2026-11-02', label: null, source_name: null, source_url: null },
    { kind: 'tires', basis: 'recorded', n: 2, amount_cents: 98000, low_cents: 90000, high_cents: 106000, dated_on: '2026-10-01', label: null, source_name: null, source_url: null },
    { kind: 'rims', basis: 'entered', n: 1, amount_cents: 31000, low_cents: null, high_cents: null, dated_on: '2026-12-01', label: 'One 18 in alloy wheel', source_name: 'A tire shop', source_url: 'https://example.org/rim' }],
  value: { black_book_cents: 2100000, purchase_cents: 2400000, n_purchase: 2, black_book_of_bought_cents: 2100000, n: 2, msrp_cad: 2800000, ask_min_cents: null, ask_max_cents: null }
};
const spec = (field: string, value: string, extra: Partial<KitSpec> = {}): KitSpec => ({ field, value, source: 'oem', source_url: 'https://example.org/spec', ...extra });
const gasPt = (o: Partial<VsPowertrain> = {}): VsPowertrain => ({ engine: '2.5L 4 cyl', displ: 2.5, cyl: 4, trans: 'Automatic 8-speed', drive: 'Front-Wheel Drive', fuel: 'gasoline',
  l100_city: 8.7, l100_hwy: 6.2, l100_comb: 7.6, kwh100: null, ev_range_km: null, battery_kwh: null, charge240_h: null, luggage_cuft: 15.1, co2_g_km: 178, ...o });
const SPECS: KitSpec[] = [spec('hp', '203'), spec('torque_nm', '250'), spec('zero_60_mph', '7.6'), spec('tire_size', '235/45R18'), spec('rim_size', '18 in'), spec('paint_colour', 'Celestial Silver', { code: '1J9' }),
  spec('generation', 'XV70 (2018 to 2024)'), spec('msrp_cad', '28000'), spec('production_start', '2017'), spec('assembly_plant', 'Georgetown, Kentucky'), spec('features', 'Adaptive cruise control'),
  spec('carplay', 'Standard'), spec('seats', '5'), spec('doors', '4'), spec('cargo_l', '428'), spec('suitcases', '3'), spec('safety_overall', '5'), spec('tank_l', '60')];
const EV_SPECS: KitSpec[] = [spec('fuel_type', 'Electric'), spec('hp', '283'), spec('battery_kwh', '75'), spec('charge_dc_kw', '250'), spec('charge_ac_kw', '11.5'), spec('charge_connector', 'NACS'),
  spec('range_km', '438'), spec('paint_colour', 'Pearl White'), spec('generation', 'First generation'), spec('msrp_cad', '55000'), spec('production_start', '2020'), spec('features', 'Heat pump'),
  spec('seats', '5'), spec('doors', '4'), spec('cargo_l', '854'), spec('safety_overall', '5')];

function page(o: { name: string; make: string; model: string; body: string; vclass: string; pt: VsPowertrain[]; specs: KitSpec[] }) {
  const input: VsInput = { name: o.name, make: o.make, model: o.model, year: 2020, bodyGroup: o.body, vclass: o.vclass, basePath: `/cars/x/${o.model.toLowerCase()}/2020`, facts: FACTS,
    specs: o.specs, pt: o.pt, place: PLACE, pois: POIS, extras: EXTRAS, costFacts: COST_FACTS,
    photo: { author: 'A photographer', licence: 'CC BY-SA 4.0', source_url: 'https://commons.wikimedia.org/wiki/File:Example.jpg', source_name: 'Wikimedia Commons', width: 2400, height: 1600,
      generation: 'XV70', year_from: 2018, year_to: 2024, match: 'exact' },
    trims: [{ name: 'LE', engines: ['2.5L 4 cyl'] }, { name: 'XSE', engines: ['3.5L 6 cyl'] }],
    years: [{ year: 2019, l100: 7.8, kwh100: o.pt[0]?.kwh100 ?? null }, { year: 2020, l100: 7.6, kwh100: o.pt[0]?.kwh100 ?? null }],
    similar: [{ name: '2020 Honda Accord', path: '/cars/honda/accord/2020', l100: 7.2, kwh100: 17 }, { name: '2020 Mazda 6', path: '/cars/mazda/6/2020', l100: 8.1, kwh100: 18 }],
    services: [{ name: 'Ceramic coating', href: '/t/ceramic-coating/x/y/2020/port-credit', kind: 'detailing' }], synonyms: ['car hire', 'vehicle rental'], recalls: 2,
    rental: { dailyCents: 6900, weeklyCents: 39900 } };
  const cars = [{ name: o.name, path: '/cars/a-car', dailyCents: 6900, weeklyCents: 39900, monthlyCents: 129900, depositCents: 50000 }];
  const depth = buildDepth({ path: `${input.basePath}/port-credit`, facts: FACTS, cars, place: PLACE, pois: POIS, omit: VEHICLE_DEPTH_OMIT, costFacts: COST_FACTS,
    vehicle: { name: o.name, specs: o.specs, maintenance: { per_year_cents: 90000, per_10k_km_cents: 60000, assumptions: 'Scheduled service and wear items.', source: 'A published cost study', source_url: 'https://example.org/costs' },
      safety: { year: 2020, recalls: [{ campaign: '20V000', date: '2020-01-01', component: 'AIR BAGS', summary: 'An air bag may not deploy.' }], complaints: { total: 40, components: [{ component: 'ENGINE', n: 12 }] } } },
    related: { cars: [{ href: '/cars/a-car', label: 'A car for rent' }] } });
  return { input, d: mergeVehicleDepth(depth, buildVehicleSections(input), EXTRAS.payments) };
}

const BODIES = [
  { name: '2020 Toyota Camry', make: 'Toyota', model: 'Camry', body: 'car', vclass: 'Midsize Cars' },
  { name: '2020 Toyota RAV4', make: 'Toyota', model: 'RAV4', body: 'suv', vclass: 'Small Sport Utility Vehicle 4WD' },
  { name: '2020 Ford F-150', make: 'Ford', model: 'F-150', body: 'pickup', vclass: 'Standard Pick-up Trucks 4WD' },
  { name: '2020 Honda Odyssey', make: 'Honda', model: 'Odyssey', body: 'van', vclass: 'Minivan - 2WD' },
  { name: '2020 Ford Mustang', make: 'Ford', model: 'Mustang', body: 'sports', vclass: 'Subcompact Cars' },
  { name: '2020 Subaru Outback', make: 'Subaru', model: 'Outback', body: 'wagon', vclass: 'Small Station Wagons' }
];

for (const b of BODIES) {
  test(`a ${b.body} page in a place shows every section of the owner's list, in order (${b.name})`, () => {
    const { d } = page({ ...b, pt: [gasPt()], specs: SPECS });
    const ids = d.sections.map((s) => s.id);
    for (const id of requiredSections(false)) assert.ok(ids.includes(id), `${b.name}: missing ${id}`);
    assert.ok(!ids.includes('ev'), 'no battery section on a gas car');
    assert.deepEqual(ids, [...ids].sort((x, y) => VEHICLE_ORDER.indexOf(x) - VEHICLE_ORDER.indexOf(y)), 'the owner\'s order');
    for (const s of d.sections) assert.ok(s.icon, `${s.id} has an icon`);
    const text = d.sections.flatMap((s) => [s.heading, ...s.paras, ...(s.table?.rows.flat() ?? [])]).join(' ');
    assert.doesNotMatch(text, /\u2014/, 'no em dash');
    assert.doesNotMatch(text, /undefined|NaN|null/, 'no missing value printed');
  });
}

test('an electric page shows the battery and charging instead of engine and oil data', () => {
  const ev = gasPt({ engine: 'Electric motor', displ: null, cyl: null, trans: 'Automatic (A1)', drive: 'All-Wheel Drive', fuel: 'electric', l100_city: null, l100_hwy: null, l100_comb: null,
    kwh100: 16.2, ev_range_km: 438, battery_kwh: 75, charge240_h: 10, luggage_cuft: null, co2_g_km: 0 });
  const { input, d } = page({ name: '2020 Tesla Model Y', make: 'Tesla', model: 'Model Y', body: 'suv', vclass: 'Small Sport Utility Vehicle 4WD', pt: [ev], specs: EV_SPECS });
  assert.ok(isElectric(input));
  const ids = d.sections.map((s) => s.id);
  for (const id of requiredSections(true)) assert.ok(ids.includes(id), `EV: missing ${id}`);
  assert.ok(!ids.includes('oil'), 'no oil section on an electric car');
  const perf = d.sections.find((s) => s.id === 'performance')!;
  assert.doesNotMatch(perf.table?.rows.flat().join(' ') ?? '', /cylinders/);
  const evs = d.sections.find((s) => s.id === 'ev')!;
  assert.match(evs.paras.join(' '), /75 kWh, about 438 km of range/);
  assert.match(evs.paras.join(' '), /250 kW on a DC fast charger/);
  assert.match(d.sections.find((s) => s.id === 'gas')!.paras.join(' '), /A full charge: about \$11\.25/);
});

test('performance: 0 to 60 mph only from a source, else the page says no source publishes it', () => {
  const withIt = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS }).d.sections.find((s) => s.id === 'performance')!;
  assert.match(withIt.paras.join(' '), /0 to 60 mph takes 7\.6 seconds/);
  const without = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS.filter((s) => s.field !== 'zero_60_mph') }).d.sections.find((s) => s.id === 'performance')!;
  assert.match(without.paras.join(' '), /No free source we can cite publishes a 0 to 60 mph time/);
  assert.doesNotMatch(without.table?.rows.flat().join(' ') ?? '', /0 to 60/);
});

test('a section with no source is left out, never filled with a guess', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: [] });
  const ids = d.sections.map((s) => s.id);
  assert.doesNotMatch(d.sections.find((s) => s.id === 'value')?.paras.join(' ') ?? '', /suggested retail price/, 'no MSRP, no MSRP line (the value is the cost facts\' alone)');
  assert.ok(!ids.includes('colours') || d.sections.find((s) => s.id === 'colours')!.paras.join(' ').includes('Our Camry cars come in grey and white'));
  const tires = d.sections.find((s) => s.id === 'tires')!;
  assert.doesNotMatch(tires.paras.join(' '), /Factory/);
  assert.match(tires.paras.join(' '), /A set of tires for our Camry cars has cost us \$980 before HST \(the middle of 2 jobs, \$900 to \$1,060, latest 2026-10-01\)/);
  assert.match(tires.paras.join(' '), /One 18 in alloy wheel: \$310 before HST \(A tire shop, 2026-12-01\)/);
});

test('oil: our schedule and our cost, the capacity left to the owner\'s manual', () => {
  const oil = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS }).d.sections.find((s) => s.id === 'oil')!;
  const t = oil.paras.join(' ');
  assert.match(t, /every 8,000 km or 6 months, whichever comes first/);
  assert.match(t, /An oil change for our Camry cars has cost us \$89 before HST \(the middle of 4 jobs/);
  assert.match(t, /owner's manual/);
  // a sourced grade and capacity (5973, entered with its source in 5974) replace the manual line
  const sourced = page({ ...BODIES[0]!, pt: [gasPt()], specs: [...SPECS, spec('oil_grade', '0W-20'), spec('oil_capacity_l', '4.8')] }).d.sections.find((s) => s.id === 'oil')!;
  assert.match(sourced.paras.join(' '), /It takes 0W-20 oil, 4\.8 L with the filter \(https:\/\/example\.org\/spec\)/);
  assert.doesNotMatch(sourced.paras.join(' '), /owner's manual/);
});

test('the driving score: the average of its parts, the method on the page, two parts at least', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS });
  const s = d.sections.find((x) => x.id === 'score')!;
  assert.ok(s.paras.includes(SCORE_METHOD));
  assert.equal(s.chart?.bars.length, 4);
  const sc = drivingScore({ specs: SPECS, pt: [gasPt()], recalls: 2, extras: EXTRAS })!;
  const mean = Math.round((sc.parts.reduce((a, p) => a + p.score, 0) / sc.parts.length) * 10) / 10;
  assert.equal(sc.score, mean);
  assert.equal(drivingScore({ specs: [], pt: [gasPt()], recalls: null, extras: null }), null, 'one part is not a score');
});

test('trims are listed with no link (trim pages are deleted); the synonyms and services are on the page', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS });
  const trims = d.sections.find((s) => s.id === 'trims')!;
  assert.equal(trims.links, undefined);
  assert.deepEqual(trims.table?.rows.map((r) => r[0]), ['LE', 'XSE']);
  const svc = d.sections.find((s) => s.id === 'services')!;
  assert.match(svc.paras.join(' '), /"car hire" and "vehicle rental"/);
  assert.ok(svc.links?.some((l) => l.href === '/t/ceramic-coating/x/y/2020/port-credit'));
});

test('the place sections: travel time, parking, transit, tolls, events and the payments we take', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS });
  const by = (id: string) => d.sections.find((s) => s.id === id)!.paras.join(' ');
  assert.match(by('travel'), /about 21 km in a straight line from our location/);
  assert.match(by('parking'), /Elizabeth St lot/);
  assert.match(by('transit'), /Port Credit GO, 0\.6 km away/);
  assert.match(by('tolls'), /407 ETR has no toll booths.*\$15 for each toll invoice/);
  assert.match(by('tolls'), /The 407 runs through Mississauga/);
  assert.match(by('events'), /A waterfront festival at The harbour \(July, 1\.2 km away\)/);
  assert.match(by('requirements'), /Payment: the rental and the deposit hold go on a credit card/);
  assert.equal(paymentsLine({ card_types: 'any', cards: true }), 'Payment: we take credit, debit and prepaid cards for the rental and the deposit hold.');
  assert.equal(paymentsLine({ card_types: 'credit', cards: false }), null);
  assert.ok(d.attributions.some((a) => a.includes('https://example.org/festival')), 'each event names its source');
});

test('the luggage fit tool: bag volumes against the luggage space', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS });
  const lug = d.sections.find((s) => s.id === 'luggage')!;
  assert.deepEqual(lug.tool, { kind: 'luggage', litres: 428, suitcases: 3 });
  const carryOn = BAG_PRESETS[1]!, checked = BAG_PRESETS[2]!;
  assert.equal(carryOn.l + carryOn.w + carryOn.h, 118);
  assert.equal(checked.l + checked.w + checked.h, 158, 'the checked bag is the 158 cm linear limit');
  assert.deepEqual(bagsFit([{ ...carryOn, n: 2 }, { ...checked, n: 2 }], 428), { litres: 328, share: 77, fits: true });
  assert.equal(bagsFit([{ ...checked, n: 4 }], 428).fits, false);
  // no published cargo figure: the EPA's luggage volume, converted and said so
  const epa = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS.filter((s) => s.field !== 'cargo_l') }).d.sections.find((s) => s.id === 'luggage')!;
  assert.match(epa.paras[0]!, /428 L of luggage \(the EPA's 15\.1 cubic feet, converted\)/);
});

test('one section each where both builders had one: costs, value, score, luggage and renters on the year page (train 2 merge)', () => {
  const { d } = page({ ...BODIES[0]!, pt: [gasPt()], specs: SPECS });
  const ids = d.sections.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'no section twice');
  for (const id of VEHICLE_DEPTH_OMIT.filter((x) => x !== 'value')) assert.ok(!ids.includes(id), `${id}: depth.ts's version is left out`);
  const value = d.sections.find((s) => s.id === 'value')!.paras.join(' ');
  assert.match(value, /suggested retail price new was \$28,000 in Canada/);
  assert.match(value, /Canadian Black Book average trade-in value of our 2020 Toyota Camry \(2 cars\) is \$21,000, 25% below/);
  assert.match(value, /We paid \$24,000 on average for 2 of these cars/);
  const lug = d.sections.find((s) => s.id === 'luggage')!;
  assert.ok(lug.table?.rows.some((r) => r[0] === 'Medium suitcases (70 L)'), 'the bag table of car-kit.ts in the luggage section');
  assert.match(d.sections.find((s) => s.id === 'renters')!.paras.join(' '), /From its own figures it suits families \(5 seats and 428 L of cargo\)/);
  const est = d.sections.find((s) => s.id === 'estimates');
  if (est) assert.ok(!est.table!.rows.some((r) => r[0] === 'Oil change' || r[0]!.startsWith('Tires') || r[0]!.startsWith('Rims')), 'no estimate over a cost the cost facts give');
});
