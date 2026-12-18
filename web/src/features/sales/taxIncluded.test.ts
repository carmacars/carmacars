import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beforeTax, discountOrder, bpsOf, breakdown, convertBoxes, convertTyped, dollarsToCents, hstOf, linesBeforeTax, solveRental, shownAmount, splitIncluded, taxWords, toBeforeTax, totalDifference, newMemo, totalSendable, totalState, totalWords, withTax } from './taxIncluded.ts';

const HST = 1300;   // the tests' setting; the screens read it from the quote or the booking

test('HST rounds half away from zero, as public.calc_bps', () => {
  assert.equal(hstOf(4425, HST), 575);            // 575.25
  assert.equal(hstOf(23894, HST), 3106);          // 3106.22
  assert.equal(bpsOf(50, 1000), 5);               // exactly .0
  assert.equal(bpsOf(5, 1000), 1);                // 0.5 rounds up
  assert.equal(bpsOf(-5, 1000), -1);              // -0.5 rounds away from zero (a discount line)
  assert.equal(hstOf(-2500, HST), -325);
});

test('before tax is round(after / (1 + rate)), as app.price_before_tax', () => {
  assert.equal(beforeTax(10000, HST), 8850);      // 88.4956
  assert.equal(beforeTax(11300, HST), 10000);
  assert.equal(beforeTax(21000, HST), 18584);
  assert.equal(beforeTax(9999, HST), 8849);
  assert.equal(beforeTax(123456, HST), 109253);
  assert.equal(beforeTax(5, HST), 4);
  assert.equal(beforeTax(1, HST), 1);
  assert.equal(beforeTax(0, HST), 0);
  assert.equal(beforeTax(10000, 0), 10000);       // no HST
  assert.equal(beforeTax(10500, 500), 10000);     // another rate from the settings
});

test('tax included splits to the cent: before + HST is exactly the amount typed, for every amount up to $1,000', () => {
  for (let c = 0; c <= 100000; c++) { const s = splitIncluded(c, HST); assert.equal(s.before + s.hst, c); }
  assert.deepEqual(splitIncluded(27000, HST), { before: 23894, hst: 3106, with: 27000 });
});

test('$320 cash with a $50 Protection Plan after tax: rental 238.94 + plan 44.25 + HST 36.81 = 320.00', () => {
  const plan = toBeforeTax(5000, 'after', true, HST);
  assert.equal(plan, 4425);
  assert.equal(withTax(plan, HST), 5000);
  const rentalWith = solveRental(32000, withTax(plan, HST), 0)!;   // no rental line yet: the total is the plan alone
  assert.equal(rentalWith, 27000);
  const r = splitIncluded(rentalWith, HST);
  assert.equal(r.before, 23894);
  const lines = [{ amount_cents: r.before, hst_cents: r.hst }, { amount_cents: plan, hst_cents: hstOf(plan, HST) }];
  assert.deepEqual(breakdown(lines), { subtotal: 28319, hst: 3681, total: 32000 });
});

test('the total typed back-solves the rental line, the other lines kept', () => {
  // the quote now: rental $200.00 + $26.00, delivery $50.00 + $6.50 = $282.50
  const total = 20000 + 2600 + 5000 + 650;
  const w = solveRental(30000, total, 20000 + 2600)!;
  assert.equal(w, 24350);
  const r = splitIncluded(w, HST);
  assert.equal(r.before + r.hst + 5000 + 650, 30000);
  assert.equal(solveRental(1000, total, 22600), null);   // below the other lines: no rental charge makes it
  // a line that follows the rental (10% non-refundable discount) moves with it: a second step lands it
  const priced = (with_: number) => { const s = splitIncluded(with_, HST); const d = -bpsOf(s.before, 1000); return with_ + d + hstOf(d, HST) + 5650; };
  let rw = 22600; let t = priced(rw);
  for (let i = 0; i < 6 && t !== 30000; i++) { rw = solveRental(30000, t, rw)!; t = priced(rw); }
  assert.equal(t, 30000);
});

test('lines without HST are unaffected; lines typed after tax report the cents rounding left', () => {
  assert.equal(toBeforeTax(5000, 'after', false, HST), 5000);
  assert.equal(toBeforeTax(5000, 'before', true, HST), 5000);
  const { cents, residual } = linesBeforeTax([{ key: 'coverage_sold', typed: 5000, hst: true }, { key: 'delivery', typed: 4000, hst: true }, { key: 'custom', typed: 2500, hst: false }], 'after', HST);
  assert.deepEqual(cents, { coverage_sold: 4425, delivery: 3540, custom: 2500 });
  // $40.00 after tax: 35.40 before, 4.60 HST (4.602): exactly 40.00, nothing left over
  assert.equal(residual, 0);
  // $1.00 after tax: 0.88 + 0.11 = 0.99, a cent short; $2.00: 1.77 + 0.23 = 2.00
  const odd = linesBeforeTax([{ key: 'a', typed: 100, hst: true }, { key: 'b', typed: 200, hst: true }], 'after', HST);
  assert.deepEqual(odd.cents, { a: 88, b: 177 });
  assert.equal(odd.residual, 1);
  assert.equal(linesBeforeTax([{ key: 'a', typed: 100, hst: true }], 'before', HST).residual, 0);
});

test('the toggle keeps a box meaning the same money', () => {
  assert.equal(convertTyped(4425, 'before', 'after', true, HST), 5000);
  assert.equal(convertTyped(5000, 'after', 'before', true, HST), 4425);
  assert.equal(convertTyped(5000, 'after', 'before', false, HST), 5000);
  for (let b = 0; b <= 20000; b++) assert.equal(convertTyped(convertTyped(b, 'before', 'after', true, HST), 'after', 'before', true, HST), b);
});

test('dollars typed and the difference in words', () => {
  assert.equal(dollarsToCents('$1,250.50'), 125050);
  assert.equal(dollarsToCents(' 320 '), 32000);
  assert.equal(dollarsToCents(''), null);
  assert.equal(dollarsToCents('abc'), null);
  const m = (c: number) => `$${(c / 100).toFixed(2)}`;
  assert.equal(totalDifference(32000, 32000, m), '');
  assert.equal(totalDifference(32001, 32000, m), 'The total priced is $320.01: $0.01 more than the $320.00 typed.');
  assert.equal(totalDifference(31999, 32000, m), 'The total priced is $319.99: $0.01 less than the $320.00 typed.');
  assert.equal(totalDifference(31999, null, m), '');
});

// 2026-10-30: the review screen's boxes are converted once when the device's saved mode is After tax
test('convertBoxes: before, after and back is exact to the cent at 13%, for every amount up to $2,000', () => {
  for (let c = 0; c <= 200_000; c += 1) {
    const before = { coverage: (c / 100).toFixed(2), 'fee:cleaning': (c / 100).toFixed(2), price_tax: 'plus' };
    const keys: Array<[string, boolean]> = [['coverage', true], ['fee:cleaning', true]];
    const after = convertBoxes(before, keys, 'before', 'after', 1300);
    const back = convertBoxes(after, keys, 'after', 'before', 1300);
    if (back.coverage !== before.coverage || back['fee:cleaning'] !== before['fee:cleaning']) assert.fail(`${c} cents: ${after.coverage} came back as ${back.coverage}`);
  }
  const keys: Array<[string, boolean]> = [['coverage', true], ['fee:x', false], ['empty', true]];
  const a = convertBoxes({ coverage: '100.00', 'fee:x': '25.00', empty: '', price_tax: 'plus' }, keys, 'before', 'after', 1300);
  assert.deepEqual(a, { coverage: '113.00', 'fee:x': '25.00', empty: '', price_tax: 'included' });
  assert.equal(convertBoxes(a, keys, 'after', 'after', 1300), a);
});

// 2026-11-11: the toggle of the price step works end to end: a total typed after tax is exactly the total priced
test('after tax: $410.19 and $1,490.00 typed split into before tax + HST that add back exactly', () => {
  for (const [typed, before, hst] of [[41019, 36300, 4719], [149000, 131858, 17142]] as const) {
    const s = splitIncluded(typed, HST);
    assert.deepEqual([s.before, s.hst], [before, hst]);
    assert.equal(s.before + s.hst, typed);
    assert.equal(toBeforeTax(typed, 'after', true, HST), before);
    assert.equal(toBeforeTax(typed, 'before', true, HST), typed);   // before tax: sent as typed
  }
});

test('the price step shows each line in the way of typing chosen', () => {
  assert.equal(shownAmount(36300, 4719, 'after'), 41019);
  assert.equal(shownAmount(36300, 4719, 'before'), 36300);
  assert.equal(shownAmount(5000, 0, 'after'), 5000);                 // a line without HST is the same either way
  assert.equal(taxWords('after'), 'HST included');
  assert.equal(taxWords('before'), 'before tax');
  // the boxes keep meaning the same money when the toggle moves, and back
  assert.equal(convertTyped(36300, 'before', 'after', true, HST), 41019);
  assert.equal(convertTyped(41019, 'after', 'before', true, HST), 36300);
});

test('a total the linear step misses by cents is found by walking from the nearest rental charge (Dec 7: 449.99 for 450.00)', () => {
  // a line the screen does not know follows the rental (rounded on its own): the linear step lands a few cents off
  const priced = (w: number) => { const lines = [{ charge_type: 'rental_charge', amount_cents: w, hst_cents: 0 }, { charge_type: 'surcharge', amount_cents: 20000 + Math.floor(w / 7), hst_cents: 0 }]; return { total: w + lines[1]!.amount_cents, hst: 0, lines }; };
  const tried = newMemo();
  let w = 24999;
  for (let i = 0; i < 12; i++) { const s = totalState(45000, 'after', HST, priced(w), tried); if (s.kind !== 'step') break; w = s.w; }
  assert.equal(priced(w).total, 45000);
});

// REQ-1121 (Dec 12, CC-10880 on a phone: "It's just stuck on working"). The total typed ($318.60) was below the other lines
// (Protection Plan $341.71 + young driver $135.60): the screen said "Working out the rental charge" forever.
const L = (charge_type: string, amount_cents: number, description = charge_type) => ({ charge_type, amount_cents, hst_cents: hstOf(amount_cents, HST), description });
const priceOf = (lines: ReturnType<typeof L>[]) => ({ total: lines.reduce((s, l) => s + l.amount_cents + l.hst_cents, 0), hst: lines.reduce((s, l) => s + l.hst_cents, 0), lines });
const cc10880 = (rentalBefore: number) => priceOf([L('rental_charge', rentalBefore), L('lead_time', bpsOf(rentalBefore, 1500)), L('young_driver_18_20', 12000, 'Young driver'), L('coverage_sold', 30240, 'Protection Plan')]);

test('REQ-1121: a total below the other lines says so at once, names them, and cannot be sent', () => {
  const p = cc10880(37000);
  assert.equal(p.total, 95813);
  const s = totalState(31860, 'after', HST, p, newMemo());
  assert.equal(s.kind, 'impossible');
  assert.equal(s.kind === 'impossible' && s.others, 13560 + 34171);
  const words = totalWords(s, 'after', 31860, (c) => `$${(c / 100).toFixed(2)}`, (l) => l.description ?? l.charge_type);
  assert.match(words, /already come to \$477\.31 with HST \(Young driver \$135\.60, Protection Plan \$341\.71\)/);
  assert.doesNotMatch(words, /Working out/);
  assert.equal(totalSendable(s), false);
});

test('REQ-1121: a reachable total lands in one step with a +15% short-notice line (cents walked after), before and after tax', () => {
  for (const [mode, target] of [['after', 70000], ['before', 60000], ['after', 81234]] as const) {
    const tried = newMemo();
    let rental = 37000; let steps = 0; let s = totalState(target, mode, HST, cc10880(rental), tried);
    while (s.kind === 'step') { rental = beforeTax(s.w, HST); steps++; s = totalState(target, mode, HST, cc10880(rental), tried); }
    if (s.kind === 'closest') rental = beforeTax(s.w, HST);   // the screen goes back to the nearest rental charge
    const p = cc10880(rental);
    const got = mode === 'after' ? p.total : p.total - p.hst;
    assert.ok(s.kind === 'match' || (s.kind === 'closest' && totalSendable(s)), `${mode} ${target}: ${JSON.stringify(s)}`);
    assert.ok(Math.abs(got - target) <= 2, `${mode} ${target}: priced ${got}`);
    assert.ok(steps <= 6, `${mode} ${target}: ${steps} steps`);
    // the first step alone is within a few cents (plain arithmetic, no guessing loop)
    const first = totalState(target, mode, HST, cc10880(37000), newMemo());
    const p1 = cc10880(beforeTax(first.kind === 'step' ? first.w : 0, HST));
    assert.ok(Math.abs((mode === 'after' ? p1.total : p1.total - p1.hst) - target) <= 3, `${mode} ${target}: first step`);
  }
});

test('REQ-1121: a price limit stops at the closest total instead of looping, and cannot be sent', () => {
  // the car's minimum brings the rental back up: the database adds a price_limit line whatever rental is asked
  const p = priceOf([L('rental_charge', 10000), L('price_limit', 20000), L('coverage_sold', 5000)]);
  const tried = newMemo();
  const s1 = totalState(25000, 'after', HST, p, tried);
  assert.equal(s1.kind, 'step');
  const s2 = totalState(25000, 'after', HST, p, tried);   // priced again: the limit held the total where it was
  assert.equal(s2.kind, 'closest');
  assert.equal(s2.kind === 'closest' && s2.limited, true);
  assert.equal(totalSendable(s2), false);
  assert.match(totalWords(s2, 'after', 25000, (c) => `$${(c / 100).toFixed(2)}`, (l) => l.charge_type), /price limits stop the total at \$395\.50/);
  assert.equal(totalSendable({ kind: 'closest', off: 1, limited: false, w: 0 }), true);
  assert.equal(totalSendable(null), false);   // not priced yet: Send waits (ManualRentalForm has no other fresh check)
});

// REQ-347 (Nov 12): the switch changes how a typed amount is read: $320 typed is $320.00 with HST under After tax, $361.60 under Before tax
test('the same amount typed gives a different total under Before tax and After tax', () => {
  const total = (mode: 'before' | 'after') => { const b = linesBeforeTax([{ key: 'rental', typed: 32000, hst: true }], mode, HST).cents.rental ?? 0; return withTax(b, HST); };
  assert.equal(total('after'), 32000);
  assert.equal(total('before'), 36160);
});

test('REQ-1189: a lower total is cut from short notice, then young driver, then the Protection Plan, then the rental', () => {
  const lines = [
    { charge_type: 'rental_charge', amount_cents: 30000, hst_cents: 3900 },
    { charge_type: 'lead_time', amount_cents: 3000, hst_cents: 390 },
    { charge_type: 'young_driver_21_25', amount_cents: 4500, hst_cents: 585 },
    { charge_type: 'coverage_sold', amount_cents: 6000, hst_cents: 780 }
  ];
  const priced = { total: 43500 + 5655, hst: 5655, lines };
  // before tax: 435.00 priced; 420.00 typed = 15.00 cut: the short notice fee goes whole (30.00, the typed price drops the lead-time line), the rental takes back 15.00
  let p = discountOrder(42000, 'before', priced);
  assert.deepEqual(p.cuts.map((c) => [c.kind, c.cut, c.left]), [['short_notice', 3000, 0]]);
  assert.equal(p.rentalCut, 0);
  // 360.00 typed = 75.00 cut: short notice 30, young driver 45 (all), plan untouched, rental untouched
  p = discountOrder(36000, 'before', priced);
  assert.deepEqual(p.cuts.map((c) => [c.kind, c.cut, c.left]), [['short_notice', 3000, 0], ['young_driver', 4500, 0]]);
  assert.equal(p.rentalCut, 0);
  // 320.00 typed = 115.00 cut: plan cut 40 of 60, rental untouched
  p = discountOrder(32000, 'before', priced);
  assert.deepEqual(p.cuts.map((c) => [c.kind, c.cut, c.left]), [['short_notice', 3000, 0], ['young_driver', 4500, 0], ['protection', 4000, 2000]]);
  assert.equal(p.rentalCut, 0);
  // 250.00 typed = 185.00 cut: every fee gone, the rental charge takes the last 50.00
  p = discountOrder(25000, 'before', priced);
  assert.equal(p.cuts.length, 3);
  assert.equal(p.rentalCut, 5000);
  // after tax: measured with HST; the same order
  p = discountOrder(49155 - 3390, 'after', priced);
  assert.deepEqual(p.cuts.map((c) => [c.kind, c.cut]), [['short_notice', 3390]]);
  // staff who may not change fees: only the short notice fee, the rest from the rental
  p = discountOrder(36000, 'before', priced, false);
  assert.deepEqual(p.cuts.map((c) => c.kind), ['short_notice']);
  assert.equal(p.rentalCut, 4500);
  // the form cannot price the plan (not the Protection Plan option): the plan is skipped, the rental takes it
  p = discountOrder(32000, 'before', priced, true, false);
  assert.deepEqual(p.cuts.map((c) => c.kind), ['short_notice', 'young_driver']);
  assert.equal(p.rentalCut, 4000);
  // a total at or above the price: nothing is cut
  assert.deepEqual(discountOrder(43500, 'before', priced).cuts, []);
});
