// REQ-786: the practice runs. npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setCompanyPhones } from '../../contact-guard/contact-leaks.ts';
import { blocker, choiceWhy, hasContact, inboxAt, press, PRACTICE_PATHS, runsFor, sideOf, switched, widgetProblem, type Step, type Values, type Widget } from './model.ts';
import { RUNS } from './runs.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', '..', '..');
const ROOT = join(SRC, '..', '..');

// the data-guide names of the Guide me flows (engine.test.ts proves each is still carried by a real screen)
const FLOW_DIR = join(SRC, 'features', 'guide-me', 'flows');
const FLOWS_TEXT = readdirSync(FLOW_DIR).filter((f) => f.endsWith('.json')).map((f) => readFileSync(join(FLOW_DIR, f), 'utf8')).join('\n');
const GUIDES = { has: (g: string) => FLOWS_TEXT.includes(`"${g}"`) };

test('every run copies screens that still exist: its data-guide names and its labels are in the real code', () => {
  for (const r of RUNS) {
    for (const g of r.guides) assert.ok(GUIDES.has(g), `${r.code}: no Guide me step points at "${g}" any more (the screen changed)`);
    for (const [file, label] of r.labels) assert.ok(readFileSync(join(SRC, file), 'utf8').includes(label), `${r.code}: "${label}" is no longer in ${file}`);
  }
});

test('the runs are well formed: one right button at most a step, every choice answer an option, codes match the migration', () => {
  const codes = new Set<string>();
  for (const r of RUNS) {
    assert.match(r.code, /^[a-z_]{2,20}$/); assert.ok(!codes.has(r.code), `${r.code} twice`); codes.add(r.code);
    assert.ok(r.paths.length && r.paths.every((p) => (PRACTICE_PATHS as readonly string[]).includes(p)), r.code);
    for (const s of r.steps) {
      assert.ok(s.buttons.filter((b) => b.right).length === (s.buttons.length ? 1 : 0), `${r.code}/${s.id}: one right button`);
      for (const b of s.buttons) if (!b.right) assert.ok(b.why, `${r.code}/${s.id}: "${b.label}" says why it is wrong`);
      for (const w of s.widgets) if (w.kind === 'choice') {
        assert.ok(w.answer >= 0 && w.answer < w.options.length, `${r.code}/${s.id}/${w.id}`);
        for (const k of Object.keys(w.why)) assert.notEqual(Number(k), w.answer, `${r.code}/${s.id}/${w.id}: the right answer has no why`);
      }
      assert.doesNotMatch(JSON.stringify(s), /—/, 'no em dash in site copy');
    }
    assert.ok(r.steps.at(-1)!.result, `${r.code}: the last step says what the real portal would have done`);
  }
  // the seed of academy_practice_runs: the same codes with the same paths
  const sql = readFileSync(join(ROOT, 'supabase', 'migrations', '6030_req786_academy_practice.sql'), 'utf8');
  const seed = [...sql.matchAll(/\('([a-z_]+)',\s+'[^']+',\s+array\[([^\]]+)\], \d+\)/g)].map((m) => [m[1]!, m[2]!.split(',').map((x) => x.trim().replace(/'/g, '')).sort().join(' ')]);
  assert.deepEqual(Object.fromEntries(seed), Object.fromEntries(RUNS.map((r) => [r.code, [...r.paths].sort().join(' ')])));
});

test('every role that does offers or bookings has a run for it, and every practice path has runs', () => {
  for (const p of PRACTICE_PATHS) assert.ok(runsFor(RUNS, [p]).length > 0, p);
  for (const p of ['cs', 'sales_in_person', 'sales_remote']) for (const c of ['offer', 'request', 'rental']) assert.ok(runsFor(RUNS, [p]).some((r) => r.code === c), `${p} ${c}`);
  assert.ok(runsFor(RUNS, ['field']).some((r) => r.code === 'rental'), 'field adds rentals');
  assert.deepEqual(runsFor(RUNS, ['admin']), [], 'the Admin path (Admins, the role agents) has none');
});

test('every run can be finished by doing it right, and nothing passes without it', () => {
  for (const r of RUNS) {
    for (const s of r.steps) {
      const v = solve(s);
      const right = s.buttons.find((b) => b.right)?.label ?? null;
      if (s.widgets.some((w) => !['info', 'price', 'changes'].includes(w.kind) && !(w.kind === 'text' && w.optional))) assert.equal(press(s, {}, right).ok, false, `${r.code}/${s.id}: empty does not pass`);
      assert.deepEqual(press(s, v, right).ok, true, `${r.code}/${s.id}: solved passes`);
      for (const b of s.buttons.filter((x) => !x.right)) { const p = press(s, v, b.label); assert.equal(p.ok, false); assert.equal(p.mistake, true); assert.equal(p.message, b.why); }
    }
  }
});

test('the checks: typed values, dates, choices, photos and no contact details in a text', () => {
  const t: Widget = { kind: 'text', id: 'o', label: 'Odometer', expect: '48213', hint: 'type it' };
  assert.equal(widgetProblem(t, { o: '48,213 km' }), null); assert.equal(widgetProblem(t, { o: '48,000' }), 'type it'); assert.equal(widgetProblem(t, {}), 'type it');
  const d: Widget = { kind: 'dates', id: 'w', from: 'a', to: 'b', hint: 'h' };
  assert.equal(widgetProblem(d, { 'w.from': '2026-12-10T10:00', 'w.to': '2026-12-12T18:00' }), null);
  assert.equal(widgetProblem(d, { 'w.from': '2026-12-12T10:00', 'w.to': '2026-12-10T18:00' }), 'h', 'the return comes after the pickup');
  const c: Extract<Widget, { kind: 'choice' }> = { kind: 'choice', id: 'c', label: 'L', options: ['x', 'y'], answer: 1, why: { 0: 'not x' }, hint: 'h' };
  assert.equal(choiceWhy(c, 0), 'not x'); assert.equal(choiceWhy(c, 1), '');
  const lead: Widget = { kind: 'text', id: 'b', label: 'Text', forbid: 'contact', expect: 'CarmaCars', hint: 'sign it' };
  assert.equal(widgetProblem(lead, { b: 'Hi Sam, the Corolla is free Friday. CarmaCars' }), null);
  assert.match(widgetProblem(lead, { b: 'Call me at 416 555 0142. CarmaCars' }) ?? '', /phone number/);
  assert.match(widgetProblem(lead, { b: 'Write to me at me@example.com. CarmaCars' }) ?? '', /email/);
  assert.equal(hasContact('Friday 10:00 to Sunday 18:00'), false, 'times are not a phone number');
  const s: Step = { id: 's', at: '/x', heading: 'H', say: 'S', widgets: [{ kind: 'photos', id: 'p', label: 'P', shots: ['a', 'b'], hint: 'all photos' }], buttons: [{ label: 'Go', right: true }] };
  assert.deepEqual(blocker(s, { p: ['a'] }), { id: 'p', hint: 'all photos' });
  assert.deepEqual(press(s, { p: ['a'] }, 'Go'), { ok: false, mistake: true, message: 'Not yet: all photos' }, 'pressed too early is a mistake that says what is left');
  assert.deepEqual(press(s, { p: ['a'] }, null), { ok: false, mistake: false, message: 'Not yet: all photos' }, 'Continue too early is not');
});

test('REQ-794: the job runs go back and forth, every code arrives on the phone that types it, every role has its job', () => {
  for (const r of RUNS) {
    const renter = r.steps.some((s) => sideOf(s) === 'renter');
    if (renter) assert.ok(r.renter, `${r.code}: a run with renter steps names the renter`);
    r.steps.forEach((s, i) => {
      for (const w of s.widgets) if (w.kind === 'text' && w.expect && /^\d{6}$/.test(w.expect))
        assert.ok(inboxAt(r.steps, i, sideOf(s)).some((m) => m.code === w.expect), `${r.code}/${s.id}: the code ${w.expect} pops up on that phone`);
      for (const m of s.inbox ?? []) assert.ok(!hasContact(m.body), `${r.code}/${s.id}: no phone number or email address in a message`);
    });
  }
  const has = (p: string, codes: string[]) => { const mine = runsFor(RUNS, [p]).map((r) => r.code); for (const c of codes) assert.ok(mine.includes(c), `${p}: ${c}`); };
  for (const p of ['cs', 'sales_in_person', 'sales_remote']) has(p, ['book_card', 'book_opcf', 'book_plan', 'edit_offer', 'lead_call']);
  has('cs', ['extension', 'late_return', 'chat_reply']);
  has('finance', ['payment', 'deposit', 'tolls_tickets', 'return_fees', 'late_return', 'approve']);
  has('field', ['pickup', 'return', 'expense', 'late_return']);
  has('fleet', ['pickup', 'return', 'service', 'deposit', 'late_return']);
  has('growth', ['lead', 'lead_call']);
  const book = RUNS.find((r) => r.code === 'book_opcf')!;
  assert.ok(book.steps.some((s, i) => switched(book.steps, i) && sideOf(s) === 'staff') && book.steps.some((s, i) => switched(book.steps, i) && sideOf(s) === 'renter'), 'both ways');
});

test('the player sends one thing to the server: the done of the run', () => {
  const src = readFileSync(join(HERE, 'Practice.tsx'), 'utf8');
  assert.deepEqual([...src.matchAll(/opsAct[^(]*\('([a-z_]+)'/g)].map((m) => m[1]), ['academy_practice_done']);
  assert.doesNotMatch(src, /fetch\(|from '@\/server\/actions\/(?!ops')/, 'no other action or request');
});

/** The right values of a step. */
function solve(s: Step): Values {
  const v: Values = {};
  for (const w of s.widgets) {
    if (w.kind === 'text') v[w.id] = w.expect ?? (w.optional ? '' : 'Sample words');
    if (w.kind === 'dates') { v[`${w.id}.from`] = '2026-12-11T10:00'; v[`${w.id}.to`] = '2026-12-13T18:00'; }
    if (w.kind === 'choice') v[w.id] = String(w.answer);
    if (w.kind === 'check') v[w.id] = true;
    if (w.kind === 'photos') v[w.id] = [...w.shots];
    if (w.kind === 'late') v[w.id] = JSON.stringify({ option: w.answer, days: '', amount: '', reason: '' });
  }
  return v;
}

// REQ-613 refined (REQ-1072): our own number and carmacars.ca emails pass, extensions in any format pass, anything else is blocked
test('contact guard: own number, own emails and extensions pass; other numbers and emails are blocked', () => {
  assert.equal(hasContact('Call 289-312-5991'), true, 'our number is known from Site settings only (REQ-104)');
  setCompanyPhones(['+1 (289) 312-5991', null]);
  for (const ok of ['Call 289-312-5991, press 9 then enter extension 105', 'Call (289) 312-5991 ext. 105', 'call 1-289-312-5991 x105', '+1 289 312 5991 ext 12', '289.312.5991', '2893125991',
    'extension 1 0 5', 'Write to sam.ahmed@CarmaCars.ca or contact@carmacars.ca', 'Friday 10:00 to Sunday 18:00', 'Booking CC-10482, $745.90']) assert.equal(hasContact(ok), false, ok);
  for (const bad of ['My cell is 416-555-0199', 'text 4165550199', 'WhatsApp 289-312-5991 or 647 555 0123', 'write to sam@gmail.com', 'owners@carmacars.ca and a@x.com', '+44 20 7946 0958', 'sam@carmacars.ca.evil.com']) assert.equal(hasContact(bad), true, bad);
});
