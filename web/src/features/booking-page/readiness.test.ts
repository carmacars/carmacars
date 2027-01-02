import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readyNext, READY_TARGET, readinessHref, readinessLines, readinessSummary, saleSteps, showReadiness, isLeftover, openToShow } from './readiness.ts';

test('the get-ready checklist: each line done or not, from the booking\'s facts', () => {
  const lines = readinessLines({ status: 'confirmed', dueCents: 50000, paidCents: 50000, insurerBilled: false,
    readiness: { all_drivers_verified: true, coverage_confirmed: false, deposit_ok: true, additional_drivers_accepted: true, agreement_completed: false },
    addons: { total: 2, ticked: 1 } });
  assert.deepEqual(lines.map((l) => `${l.key}:${l.done}`), ['offer:true', 'paid:true', 'identity:true', 'coverage:false', 'deposit:true', 'drivers:true', 'agreement:false', 'prepare:false']);
  assert.equal(readinessSummary(lines), '5 of 8 ready');
});

test('a booking with nothing missing is good to go; no add-ons, no add-on line', () => {
  const lines = readinessLines({ status: 'confirmed', dueCents: 0, paidCents: 0, insurerBilled: true,
    readiness: { all_drivers_verified: true, coverage_confirmed: true, deposit_waived: true, agreement_completed: true } });
  assert.equal(lines.some((l) => l.key === 'prepare'), false);
  assert.match(readinessSummary(lines), /^Good to go/);
});

test('shown while the booking is arranged and before the pickup', () => {
  assert.deepEqual(['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'].map(showReadiness), [false, true, true, true, false]);
});

test('r38: What\'s left: each line jumps to its tab and section; the next step is the first not done', () => {
  const base = '/admin/bookings/CC-1';
  assert.equal(readinessHref('paid', base), '/admin/bookings/CC-1?tab=money#bk-money');
  assert.equal(readinessHref('agreement', base), '/admin/bookings/CC-1?tab=documents#bk-documents');
  assert.equal(readinessHref('offer', '/staff/bookings/CC-1'), '/staff/bookings/CC-1?tab=review#bk-review');
  for (const k of ['offer', 'paid', 'identity', 'coverage', 'deposit', 'drivers', 'agreement', 'prepare']) assert.ok(READY_TARGET[k], k);
  const lines = readinessLines({ status: 'pending_payment', dueCents: 1000, paidCents: 1000, readiness: { all_drivers_verified: true }, insurerBilled: false });
  assert.equal(readyNext(lines)?.key, 'coverage');
  // the ids the links land on are on the booking page
  const page = readFileSync(new URL('./BookingPage.tsx', import.meta.url), 'utf8');
  for (const id of new Set(Object.values(READY_TARGET).map((t) => t.anchor))) assert.ok(page.includes(`id="${id}"`), id);
});

test('r48: the coverage line names what the renter still has to send, or that it waits for review', () => {
  const line = (r: Record<string, unknown>) => readinessLines({ status: 'confirmed', dueCents: 0, paidCents: 0, insurerBilled: false, readiness: { coverage_confirmed: false, ...r } }).find((l) => l.key === 'coverage')!;
  assert.match(line({ coverage_needs: ['your pink slip (the insurance card for your own car)'] }).hint, /^Waiting for the renter to send their pink slip.*Nothing to approve yet/);
  assert.match(line({ coverage_needs: [], coverage_waiting: true }).hint, /Approve all on Documents/);
  assert.match(line({}).hint, /Review the proof of coverage/);
});

test('r48 part 2: one driver reads "No additional drivers"; two list the acceptance', () => {
  const one = readinessLines({ status: 'confirmed', dueCents: 0, paidCents: 0, readiness: { drivers: [{ role: 'renter' }], additional_drivers_accepted: true }, insurerBilled: false });
  assert.equal(one.find((l) => l.key === 'drivers')?.label, 'No additional drivers');
  const two = readinessLines({ status: 'confirmed', dueCents: 0, paidCents: 0, readiness: { drivers: [{ role: 'renter' }, { role: 'additional' }], additional_drivers_accepted: false }, insurerBilled: false });
  const d = two.find((l) => l.key === 'drivers');
  assert.equal(`${d?.label}:${d?.done}`, 'Additional drivers accepted:false');
});

test('REQ-685: a cent leftover is not owed; the deposit step never asks for a deposit that is held', () => {
  assert.equal(isLeftover(15), true);
  assert.equal(isLeftover(100), false);
  assert.equal(openToShow(15), 0);
  assert.equal(openToShow(2500), 2500);
  const f = { status: 'confirmed', dueCents: 80230, paidCents: 80215, insurerBilled: false, readiness: { deposit_ok: true, drivers: [{ role: 'renter' }, { role: 'additional' }], additional_drivers_accepted: false } };
  assert.equal(readinessLines(f).find((l) => l.key === 'paid')?.done, true);
  const dep = saleSteps(f, '/admin/bookings/CC-1').find((x) => x.key === 'deposit')!;
  assert.doesNotMatch(dep.hint ?? '', /deposit link/);
  assert.match(dep.hint ?? '', /driver/);
  const notHeld = saleSteps({ ...f, readiness: { drivers: [{ role: 'renter' }] } }, '/admin/bookings/CC-1').find((x) => x.key === 'deposit')!;
  assert.match(notHeld.hint ?? '', /deposit link/);
});

test('REQ-685: the booking page draws one checklist and one protection card', () => {
  const page = readFileSync(new URL('./BookingPage.tsx', import.meta.url), 'utf8');
  assert.equal((page.match(/Ready for the rental/g) ?? []).length, 0);
  assert.equal((page.match(/<Card title="From sale to pickup"/g) ?? []).length, 1);
  assert.equal((page.match(/<Card title="Protection"/g) ?? []).length, 1);
  assert.equal((page.match(/(title|summary)="Billing schedule"/g) ?? []).length, 1); // REQ-818: a fold, still one block
});

test('REQ-1430: a step whose page the "Next step" button already opens has no second button', () => {
  const f = { status: 'requested', dueCents: 100000, paidCents: 0, insurerBilled: false, readiness: { drivers: [{ role: 'renter' }] } };
  const first = saleSteps(f, '/admin/bookings/CC-1')[0]!;
  assert.equal(first.cta, 'Go there');
  assert.equal(saleSteps(f, '/admin/bookings/CC-1', first.href)[0]!.cta, null);
});
