import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, SIG, EDITABLE_BOXES } from './layout.ts';
import { sampleFacts } from './sample.ts';
import { toBlindSpotFacts } from './facts.ts';
import { richFacts } from '../agreement/rich-fixture.ts';
import { BLANK, BOXES, SIGNED, boxOf } from './boxes.ts';

// Release 21b, item 8: every box of Blind Spot's form is filled (a value, or N/A when it does not apply) in some booking, or
// is on the list of boxes left blank on purpose; and layout.ts draws no box that is not on the form's list.
const MAILING = { line: '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2', street: '2967 Dundas St W', unit: 'Unit 208B', city: 'Toronto', province: 'ON', postal_code: 'M6P 1Z2' };
function drawn(): Set<string> {
  const out = new Set<string>();
  const add = (l: ReturnType<typeof layout>) => { for (const t of l.texts) out.add(t.box); };
  add(layout(sampleFacts({ mailing: MAILING, hst_number: '79878 1234 RT0001' })));
  add(layout(sampleFacts({ mailing: MAILING, hst_number: '79878 1234 RT0001' }, { insurer: true })));
  for (const st of ['open', 'pickup', 'return'] as const) { const { f, x, bs } = richFacts(st); add(layout(toBlindSpotFacts(f, bs as never, x))); }
  return out;
}
test('every box layout.ts draws is a box of the form', () => {
  const unknown = [...drawn()].map(boxOf).filter((b) => !(b in BOXES));
  assert.deepEqual([...new Set(unknown)], []);
});
test('no unmapped box: each is drawn in some booking or left blank on purpose, with the reason', () => {
  const got = new Set([...drawn()].map(boxOf));
  const unmapped = Object.keys(BOXES).filter((b) => !got.has(b) && !BLANK[b]);
  assert.deepEqual(unmapped, []);
  for (const b of Object.keys(BLANK)) assert.ok(b in BOXES, `${b}: a box of the form`);
});
test('every signature and initials box is accounted for', () => {
  const boxes = Object.values(SIG).map((s) => s.box);
  assert.deepEqual(boxes.filter((b) => !SIGNED[b]), []);
  assert.deepEqual(Object.keys(SIGNED).filter((b) => !boxes.includes(b)), []);
});
test('a box left blank on purpose is not drawn in the sample bookings (the reason stays true)', () => {
  const got = new Set([...drawn()].map(boxOf));
  assert.deepEqual(Object.keys(BLANK).filter((b) => got.has(b)), []);
});

// REQ-353 (Oct 27, the owner: "Every box needs to be filled out ... Insurance boxes is not only for bookings to an insurer,
// it's used in every instance"): the insurance boxes (12 and 13) hold the booking's own coverage on every direct rental, and
// no box the form draws is empty.
test('REQ-353: boxes 12 and 13 hold the coverage of each kind of rental, never empty', () => {
  const cov = { insurer_name: 'Example Auto Insurance', policy_number: 'POL-778', policy_expiry: '2027-09-01', card_issuer: 'Visa', card_last4: '4242', coverage_provider: 'Assurant', activation_ref: 'ACT-1' };
  for (const [opt, want12, want13] of [[1, 'OPCF 27', 'POL-778'], [2, 'credit card rental coverage', '4242'], [3, 'Protection Plan', 'ACT-1'], [4, 'included with the car', null]] as const) {
    const f = sampleFacts({ mailing: MAILING, hst_number: null });
    f.booking.coverage_option = opt; f.extra.coverage = { coverage_option: opt, ...cov };
    const l = layout(f);
    const by = (b: string) => l.texts.find((t) => t.box === b)?.text ?? '';
    assert.ok(by('12').includes(want12), `option ${opt}: box 12 says ${want12}, got "${by('12')}"`);
    if (want13) assert.ok(by('13').includes(want13), `option ${opt}: box 13 has ${want13}, got "${by('13')}"`);
    assert.ok(by('12') !== '' && by('12') !== 'N/A', `option ${opt}: box 12 is the coverage, not N/A`);
  }
});
test('REQ-353: no box of the form is drawn empty', () => {
  const empty: string[] = [];
  for (const o of [{}, { insurer: true }] as const) for (const t of layout(sampleFacts({ mailing: MAILING, hst_number: '79878 1234 RT0001' }, o as never)).texts) if (!t.text.trim()) empty.push(t.box);
  for (const st of ['open', 'pickup', 'return'] as const) { const { f, x, bs } = richFacts(st); for (const t of layout(toBlindSpotFacts(f, bs as never, x)).texts) if (!t.text.trim()) empty.push(`${st}:${t.box}`); }
  assert.deepEqual(empty, []);
});

// REQ-606: every box of the form can be typed into (the car boxes too), except the signatures; each has its place on the page.
test('REQ-606: every drawn box is editable, and a typed value lands in each editable box', () => {
  const names = new Set(EDITABLE_BOXES.map(([n]) => n));
  const drawnNames = [...drawn()].map((n) => n.replace(/-na$/, '')).filter((n) => !(boxOf(n) in SIGNED) && n !== 'ra' && n !== 'address');
  assert.deepEqual([...new Set(drawnNames)].filter((n) => !names.has(n)), []);
  for (const car of ['22', '23', '24-make', '24-model', 'r-22', '30', '32', '8-dob', '5-city']) assert.ok(names.has(car), `${car} is editable`);
  const base = sampleFacts({ mailing: MAILING, hst_number: null });
  const overrides = Object.fromEntries(EDITABLE_BOXES.map(([n]) => [n, 'T']));
  const l = layout({ ...base, extra: { ...base.extra, overrides } } as never);
  const missing = EDITABLE_BOXES.map(([n]) => n).filter((n) => !l.texts.some((t) => t.box === n && t.text === 'T'));
  assert.deepEqual(missing, []);
});
