import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, fits, fromParam, pick, toParam, type Quiz } from './quiz.ts';
import type { CarRow } from '@/lib/types';
import { fleetRows, type FleetCar } from './fleet-filter.ts';
import { carWords, colourGroup, searchRule, type SearchCar } from './car-search.ts';
import { debitFeeWords, payTokens, todaysPage, todaysRules } from '../../lib/pay-words.ts';

const car = (o: Partial<CarRow>) => ({ daily_rate_cents: 6000, seats: 5, fuel: 'gasoline', transmission: 'Automatic', allows_18_to_20: false, classes: [], body_style: 'Sedan', is_featured: false, ...o }) as CarRow;
const q = (o: Partial<Quiz>): Quiz => ({ ...EMPTY, ...o });

test('quiz: budget, seats, gearbox and the 18 to 20 rule rule cars out', () => {
  assert.equal(fits(car({ daily_rate_cents: 12000 }), q({ budget: 100 })), false);
  assert.equal(fits(car({ seats: 5 }), q({ seats: '7' })), false);
  assert.equal(fits(car({ transmission: 'Manual' }), q({ trans: 'Automatic' })), false);
  assert.equal(fits(car({}), q({ age: 'u21' })), false);
  assert.equal(fits(car({ allows_18_to_20: true }), q({ age: 'u21' })), true);
  // REQ-1317: a blank gearbox and a CVT are automatics, never hidden by the answer
  for (const transmission of [null, '', 'Automatic (CVT)']) { assert.equal(fits(car({ transmission }), q({ trans: 'Automatic' })), true); assert.equal(fits(car({ transmission }), q({ trans: 'Manual' })), false); }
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

test('REQ-1317: Automatic keeps blank and CVT cars, drivers 18 to 20 and the deposit sort work, paint names become plain colours', () => {
  const cars = [{ ...fcars[0]!, transmission: null, deposit_cents: 100000 }, { ...fcars[1]!, transmission: 'Automatic (CVT)', deposit_cents: 50000, allows_18_to_20: true }, { ...fcars[2]!, transmission: 'Manual', deposit_cents: 250000 }];
  const run = (f: object, sort = 'featured') => fleetRows(cars, { ...fbase, ...f }, { avail: null, hasDates: false, sort, labels: {}, makeOf: (c) => c.make, familyOf: (c) => c.fam, colourOf: (c) => c.colour }).filter((r) => r.ok).map((r) => r.c.vehicle_id);
  assert.deepEqual(run({ trans: 'Automatic' }), ['a', 'b']);
  assert.deepEqual(run({ trans: 'Manual' }), ['c']);
  assert.deepEqual(run({ young: true }), ['b']);
  assert.deepEqual(run({}, 'deposit'), ['b', 'a', 'c']);
  assert.deepEqual(['Obsidian Black', 'Alpine White', 'Daytona Gray', 'Navy', 'Mystery', '', null].map(colourGroup), ['Black', 'White', 'Grey', 'Blue', 'Other', '', '']);
});

test('REQ-1317: "8 seater", "van", "EV", "truck", "chevy" and "benz" find cars', () => {
  const c = (o: Partial<SearchCar>): SearchCar => ({ make: 'Toyota', model: 'Camry', body_style: 'Sedan', fuel: 'gasoline', classes: [], seats: 5, transmission: null, ...o });
  const van = c({ model: 'Sienna', body_style: 'Minivan', seats: 8 }), ev = c({ make: 'Tesla', model: 'Model 3', fuel: 'electric' }), truck = c({ make: 'Ford', model: 'F-150', body_style: 'Pickup truck' });
  const chevy = c({ make: 'Chevrolet', model: 'Malibu' }), benz = c({ make: 'Mercedes-Benz', model: 'GLE' }), all = [van, ev, truck, chevy, benz, c({ model: 'Chevron' })];
  const want: Array<[string, SearchCar]> = [['8 seater', van], ['8-seater van', van], ['a van for rent', van], ['EV', ev], ['truck', truck], ['pick up', truck], ['chevy', chevy], ['benz', benz]];
  for (const [typed, hit] of want) assert.deepEqual(all.filter(searchRule(typed)), [hit], typed);
  assert.match(carWords(van), /8 seater.*van/);
});

test('REQ-1317, REQ-412, REQ-1107: the public pages say the payment ways and the deposit time of the settings', () => {
  const now = payTokens({ deposit_timing: 'pickup_day', deposit_auto_hour: 8, card_payments: true, debit_deposit_multiplier: 2, offline_deposit_multiplier: 2, debit_deposit_fee_bps: 300 });
  assert.equal(now.payWays, 'credit card, debit card or e-Transfer');
  assert.equal(now.depWhen, 'at 8 am on pickup day');
  assert.equal(now.depOther, 'With a debit card or by e-Transfer the deposit is twice the credit card amount. With debit, a 3% processing fee on that deposit is added to the rental.');
  // the fee is named while Program settings charge it, and leaves every sentence at 0
  const free = payTokens({ deposit_timing: 'pickup_day', debit_deposit_fee_bps: 0 });
  assert.deepEqual([now.debitFee, free.debitFee, free.depOther], ['3%', '', 'With a debit card or by e-Transfer the deposit is twice the credit card amount.']);
  const lines = ['The deposit is lowest with a credit card, and debit adds a fee. A card stays', 'The deposit is higher, and debit adds a fee, both shown before you pay.', 'The deposit is higher and a fee is added, both shown before you pay.', 'with a credit card, and a debit card adds a fee. If'];
  assert.deepEqual(lines.map((x) => debitFeeWords(x, true)), lines);
  assert.equal(debitFeeWords('Yes, with a higher deposit and a fee, both shown before you pay. It is twice as much, and a fee is added. You see both before you pay.', false), 'Yes, with a higher deposit, shown before you pay. It is twice as much. You see it before you pay.');
  assert.deepEqual(lines.map((x) => debitFeeWords(x, false)), ['The deposit is lowest with a credit card. A card stays', 'The deposit is higher, shown before you pay.', 'The deposit is higher, shown before you pay.', 'with a credit card. If']);
  const other = payTokens({ deposit_timing: 'handover', card_payments: false, offline_deposit_multiplier: 1 });
  assert.deepEqual([other.payWays, other.depWhen, other.depOther], ['e-Transfer', 'at the handover', '']);
  // the landing pages and guides kept in the database say today's rules too, whatever was written
  const says: Array<[string, string]> = [
    ['It is taken about {{depLead}} before pickup, never when you book.', 'It is taken {{depWhen}}, never when you book.'],
    ['on your card, taken {{depLead}} before pickup and released', 'on your card, taken {{depWhen}} and released'],
    ['About 1 hour before pickup.', '{{DepWhen}}.'],
    ['You need a credit card in your own name.', 'You need a credit card, debit card or e-Transfer in your own name.'],
    ["No. The payment and the deposit need a credit card in the renter's name.", "Yes. The payment and the deposit need a credit card, debit card or e-Transfer in the renter's name."],
    ["Debit cards and prepaid cards are not accepted, and you cannot use a parent's card.", "Prepaid cards are not accepted, and you cannot use a parent's card."],
    ["Most of our cars need a credit card in the renter's name.", 'You can pay for any of our cars by {{payWays}}, in your own name.'],
    ['For a rental of 7 days or less, it is a hold on your card. For anything longer, the deposit is charged, then refunded after you return the car, within 7 business days. If you renew', 'On a card the deposit is a hold, not a charge, renewed before it lapses on a longer rental. If you renew'],
    ['On a rental of 7 days or less it is a hold on your card. On a longer rental it is charged and then refunded.', 'On a card the deposit is a hold, not a charge, renewed before it lapses on a longer rental.']
  ];
  says.push(['Card coverage needs a credit card in your own name.', 'Card coverage needs a credit card in your own name.']);
  for (const [old, now] of says) assert.equal(todaysRules(old), now);
  const cover = 'You can pay with a credit card whose rental terms apply to the car.';
  assert.deepEqual(todaysPage({ a: [cover, 7, null] }), { a: [cover, 7, null] });
});
