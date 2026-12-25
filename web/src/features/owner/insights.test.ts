import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountText, inCarsOrder, liveStatus, monthStats, payoutLine, payoutWaitingOn, nextPayout, upcoming, viewOf } from './insights.ts';
import type { OwnerBooking, OwnerVehicle } from './types.ts';
import { adminLinks, foldLines, leftOf, moneyLines, moneyNumbers, OWNER_LINKS, showOf, type LedgerHome } from '../owner-money/ledger.ts';
import { earnedThisMonth } from './now.ts';
import { invoiceStatus } from './types.ts';

// The owner portal's figures (2026-10-24-owner-investor-portal-design.md): the owner's own bookings, invoices and
// statements, by month and by car; a rental over two months counts in each by rental day.
const car = (id: string, status = 'available'): OwnerVehicle => ({ vehicle_id: id, name: `Car ${id}`, plate: null, status, management_mode: 'managed', onboarding_status: 'enrolled',
  enrollment_date: null, exit_date: null, insurance_fee_cents: 45000, tracker_fee_cents: 2500, revenue_share_bps: 3500, listing_status: null, listing_path: null, estimate_cents: null,
  government_forms: null, next: null, checklist: null });
const bk = (id: string, v: string, a: string, z: string, cents: number, status = 'closed', type = 'standard'): OwnerBooking => ({ booking_id: id, booking_number: id, booking_type: type, status,
  vehicle_id: v, vehicle_name: `Car ${v}`, pickup_at: a, return_at: z, rental_charge_cents: cents, renter_name: null, renter_mobile: null });

test('months: rental charges by rental day, per car, fees and payouts', () => {
  const home = { vehicles: [car('a'), car('b')],
    invoices: [{ id: 'i', invoice_number: 'INV-1', vehicle_id: 'a', vehicle_name: 'Car a', kind: 'monthly' as const, period_month: '2026-10-01', billing_date: '2026-10-01', retry_on: null, status: 'paid',
      fees_cents: 47500, hst_cents: 6175, late_fee_cents: 0, total_cents: 53675, balance_cents: 0, paid_at: null, payment_method: 'pre_authorized_debit', pending: false, payable: false }],
    statements: [{ id: 's', statement_number: 'ST-1', statement_month: '2026-09-01', payout_date: '2026-10-15', status: 'approved', payout_cents: 50000 }] };
  const bookings = [
    bk('1', 'a', '2026-09-28T18:00:00Z', '2026-10-03T18:00:00Z', 50000), // 5 nights: 3 in September (28 to 30), 2 in October
    bk('2', 'b', '2026-10-10T18:00:00Z', '2026-10-12T18:00:00Z', 20000),
    bk('3', 'b', '2026-10-15T18:00:00Z', '2026-10-17T18:00:00Z', 99999, 'cancelled'),
    bk('4', 'a', '2026-10-20T18:00:00Z', '2026-10-22T18:00:00Z', 0, 'confirmed', 'owner')
  ];
  const m = monthStats(home, bookings, '2026-10-24', 2);
  assert.deepEqual(m.map((x) => x.key), ['2026-09', '2026-10']);
  assert.equal(m[0]!.rental_cents, 30000); assert.equal(m[0]!.days, 3); assert.equal(m[0]!.payout_cents, 50000);
  assert.equal(m[1]!.rental_cents, 40000); assert.equal(m[1]!.days, 4); assert.equal(m[1]!.bookings, 2); assert.equal(m[1]!.fees_cents, 47500); assert.equal(m[1]!.current, true);
  assert.deepEqual(m[1]!.cars.map((c) => [c.vehicle_id, c.days, c.rental_cents]), [['a', 2, 20000], ['b', 2, 20000]]);
});

test('live status, next payout and what is coming up', () => {
  const now = new Date('2026-10-24T15:00:00Z');
  const list = [bk('x', 'b', '2026-10-23T15:00:00Z', '2026-10-26T15:00:00Z', 1, 'confirmed'), bk('y', 'a', '2026-10-30T15:00:00Z', '2026-11-02T15:00:00Z', 1, 'confirmed')];
  assert.equal(liveStatus(car('a'), list, now).label, 'Available');
  assert.equal(liveStatus(car('b'), list, now).label, 'On rent');
  assert.equal(liveStatus(car('c', 'out_of_service'), list, now).label, 'In service');
  assert.equal(liveStatus({ ...car('d', 'onboarding'), onboarding_status: 'terms_set' }, list, now).key, 'onboarding');
  // a listed car whose schedule is not signed still counts as live, marked Schedule pending
  const pending = liveStatus({ ...car('e', 'available'), onboarding_status: 'terms' }, list, now);
  assert.equal(pending.key, 'available');
  assert.equal(pending.schedulePending, true);
  assert.deepEqual(upcoming(list, now).map((b) => b.booking_id), ['x', 'y']);
  assert.deepEqual(nextPayout({ statements: [{ id: 's', statement_number: 'ST-1', statement_month: '2026-09-01', payout_date: '2026-10-30', status: 'approved', payout_cents: 7 }], next_payout_date: '2026-11-15' }, '2026-10-24'), { date: '2026-10-30', cents: 7, statement_id: 's' });
  // an approved statement whose date has passed is still the next payout, marked overdue
  assert.deepEqual(nextPayout({ statements: [{ id: 'o', statement_number: 'ST-0', statement_month: '2026-09-01', payout_date: '2026-10-10', status: 'approved', payout_cents: 5 }], next_payout_date: '2026-11-15' }, '2026-10-24'), { date: '2026-10-10', cents: 5, statement_id: 'o', overdue: true });
  // REQ-1147: a statement merged into a later payout is never the next payout ([person 4]'s October showed as overdue)
  assert.deepEqual(nextPayout({ statements: [{ id: 'o', statement_number: 'ST-0', statement_month: '2026-09-01', payout_date: '2026-10-10', status: 'approved', payout_cents: 5, merged_into: 'October' }, { id: 'n', statement_number: 'ST-1', statement_month: '2026-10-01', payout_date: '2026-11-10', status: 'approved', payout_cents: 9 }], next_payout_date: '2026-12-10' }, '2026-10-24'), { date: '2026-11-10', cents: 9, statement_id: 'n' });
  assert.deepEqual(nextPayout({ statements: [], next_payout_date: '2026-11-15' }, '2026-10-24'), { date: '2026-11-15', cents: null, statement_id: null });
});

// 0156 (2026-10-25-hide-revenue-from-owner.md): a booking hidden from the owner arrives without its amount; it never counts
// in the figures (not even its days) until the database shows it, and one not shown at all is only "Unavailable".
test('hidden bookings: never in the figures, said as Booked or Unavailable', () => {
  const home = { vehicles: [car('a'), car('b')], invoices: [], statements: [] };
  const hidden: OwnerBooking = { ...bk('h', 'a', '2026-10-10T18:00:00Z', '2026-10-12T18:00:00Z', 0), rental_charge_cents: null, owner_view: 'booked' };
  const blocked: OwnerBooking = { ...bk('u', 'b', '2026-10-20T15:00:00Z', '2026-10-26T15:00:00Z', 0, 'confirmed'), booking_number: null, rental_charge_cents: null, owner_view: 'unavailable' };
  const shown = bk('s', 'a', '2026-10-14T18:00:00Z', '2026-10-15T18:00:00Z', 15000);
  const m = monthStats(home, [hidden, blocked, shown], '2026-10-24', 1)[0]!;
  assert.equal(m.rental_cents, 15000); assert.equal(m.days, 1); assert.equal(m.bookings, 1); assert.equal(m.held, 1);
  assert.deepEqual(m.cars.map((c) => [c.vehicle_id, c.days, c.rental_cents]), [['a', 1, 15000], ['b', 0, 0]]);
  const fmt = (c: number) => `$${c / 100}`;
  assert.equal(amountText(hidden, fmt), 'Booked');
  assert.equal(amountText(blocked, fmt), 'Booked');
  assert.equal(amountText(shown, fmt), '$150');
  assert.equal(amountText(bk('o', 'a', '2026-10-01T00:00:00Z', '2026-10-02T00:00:00Z', 0, 'confirmed', 'owner'), fmt), 'Your booking');
  assert.equal(viewOf({ rental_charge_cents: null }), 'booked');
  assert.equal(viewOf({ rental_charge_cents: 1 }), 'full');
  // the calendar stays true: the car is busy (unavailable), and a hidden rental under way is on rent
  const now = new Date('2026-10-24T15:00:00Z');
  assert.equal(liveStatus(car('b'), [blocked], now).label, 'Unavailable');
  assert.equal(liveStatus(car('a'), [{ ...hidden, pickup_at: '2026-10-23T15:00:00Z', return_at: '2026-10-25T15:00:00Z', status: 'confirmed' }], now).label, 'On rent');
});

// REQ-973 (6570): the fee breakdown CSV ties every figure to its booking; a total row per car and for all cars; no cell runs as a formula
test('fee breakdown CSV: a row per booking, car and all-car totals, formula-safe', async () => {
  const { feeBreakdownCsv } = await import('../owner-fees/model.ts');
  const row = { booking_id: 'b1', booking_number: 'CC-1', vehicle_id: 'v1', owner_id: 'o1', status: 'closed', pickup_at: '2026-10-02T14:00:00Z', return_at: '2026-10-06T14:00:00Z',
    ends_on: '2026-10-06', in_progress: false, shareholder: true, fees: [], buckets: { rental: 40000, protection: 9900 }, charged_cents: 49900, hst_cents: 6487, total_cents: 56387,
    paid_cents: 56387, deposit_applied_cents: 0, owing_cents: 0, has_split: true, owner_revenue_cents: 49900, kept_before_share_cents: 0, company_share_bps: 1000,
    company_share_cents: 4990, owner_payout_cents: 44910, kickback_cents: 0, owner_expense_cents: 0, partner_cost_cents: null, statement_id: 's1', statement_number: 'ST-1',
    on_statement_owner_revenue_cents: 49900, on_statement_share_cents: 4990, on_statement_cents: 44910, on_statement_partial: false, earned_days: 4, rental_days: 4, counts_for_owner: true,
    payments: [{ kind: 'payment' as const, id: 'p1', at: '2026-10-01T10:00:00Z', method: 'e_transfer', provider: null, purpose: 'booking_total', amount_cents: 56387, reference: '=HYPERLINK("x")' }] };
  const totals = { bookings: 1, charged_cents: 49900, hst_cents: 6487, total_cents: 56387, paid_cents: 56387, deposit_applied_cents: 0, owing_cents: 0, owner_revenue_cents: 49900,
    kept_before_share_cents: 0, company_share_cents: 4990, owner_payout_cents: 44910, on_statement_cents: 44910, buckets: { rental: 40000, protection: 9900 } };
  const csv = feeBreakdownCsv({ cars: [{ vehicle_id: 'v1', vehicle_name: '2024 VW Jetta', plate: 'ABC', shareholder: true, totals, bookings: [row] }], totals });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0]!, /^Car,Plate,Booking,Pickup,Return,Status,Rental \(before tax\),Protection Plan \(before tax\),Charged before tax/);
  assert.match(lines[1]!, /^2024 VW Jetta,ABC,CC-1,2026-10-02,2026-10-06,closed,400\.00,99\.00,499\.00,64\.87,563\.87,563\.87,0\.00,0\.00,499\.00,0\.00,10,49\.90,449\.10,449\.10,ST-1,/);
  assert.match(lines[1]!, /ref\. =HYPERLINK/);
  assert.ok(!/,=HYPERLINK/.test(lines[1]!));
  assert.match(lines[2]!, /^Car totals: 2024 VW Jetta,ABC,/);
  assert.match(lines[3]!, /^All cars,,/);
});

test('REQ-1061 (6740): the owner sees each step their payout waits for, until none is left', () => {
  const steps = [{ code: 'agreement' as const, label: 'Sign the Vehicle Enrollment Agreement (EA-1)', href: '/owner/sign' }, { code: 'invoice_choice' as const, label: 'Pick what to do with your invoices', href: '/owner/money?tab=invoices' }];
  assert.deepEqual(payoutWaitingOn({ vehicles: [car('a')], payout_waiting_on: steps }), steps);
  assert.deepEqual(payoutWaitingOn({ vehicles: [car('a')], payout_waiting_on: [] }), []);
  assert.deepEqual(payoutWaitingOn({ vehicles: [car('a', 'onboarding')], payout_waiting_on: steps }), []); // REQ-1374
  assert.deepEqual(payoutWaitingOn({ vehicles: [], payout_waiting_on: steps }), []);
  assert.deepEqual(payoutWaitingOn({ vehicles: [car('a')] }), []);
});

// REQ-1175: the one owner money page (features/owner-money/ledger.ts)
const ledgerHome: LedgerHome = {
  next_payout_date: '2027-01-10',
  statements: [
    { id: 's1', statement_number: 'ST-1', statement_month: '2026-10-01', payout_date: '2026-11-10', status: 'paid', payout_cents: 120000 },
    { id: 's2', statement_number: 'ST-2', statement_month: '2026-11-01', payout_date: '2026-12-10', status: 'approved', payout_cents: 95050 }
  ],
  invoices: [
    { id: 'i1', invoice_number: 'INV-1', vehicle_name: 'Civic', billing_date: '2026-12-15', status: 'issued', total_cents: 33900, balance_cents: 33900, payable: true, kind: 'monthly' },
    { id: 'i2', invoice_number: 'INV-2', vehicle_name: 'Civic', billing_date: '2026-11-15', status: 'paid', total_cents: 33900, balance_cents: 0, payable: false, kind: 'monthly' },
    { id: 'i3', invoice_number: 'INV-3', vehicle_name: 'Civic', billing_date: '2026-11-16', status: 'void', total_cents: 5000, balance_cents: 5000, payable: false, kind: 'custom' }
  ],
  payouts: [{ id: 'p1', kind: 'owner_statement', amount_cents: 120000, scheduled_for: '2026-11-10', status: 'paid' }]
};
const ledgerMtd = { month: '2026-12-01', final: false, in_progress: [], totals: { owner_revenue_cents: 80000, revenue_share_cents: 20000, net_earnings_cents: 60000, deductions_cents: 0,
  kickbacks_earned_cents: 0, hst_on_payout_cents: 0, balance_brought_forward_cents: 0, payout_cents: 60000, balance_carried_forward_cents: 0 } } as never;

test('REQ-1175: the three numbers are the ones the portal showed before (earned this month, open invoices, next payout)', () => {
  const n = moneyNumbers(ledgerHome, ledgerMtd, '2026-12-18');
  assert.equal(n.earned.cents, earnedThisMonth(ledgerMtd).cents);
  assert.equal(n.earned.cents, 60000);
  assert.equal(n.billed.cents, 33900, 'paid and void invoices are not open');
  assert.equal(n.billed.count, 1);
  assert.equal(n.receive.cents, nextPayout(ledgerHome, '2026-12-18').cents);
  assert.equal(n.receive.cents, 95050);
  assert.equal(n.receive.state, 'late', 'an approved statement past its date is late');
  const steps = [{ code: 'bank' as const, label: 'Bank', href: '/owner/account' }];
  assert.equal(moneyNumbers({ ...ledgerHome, vehicles: [{}], payout_waiting_on: steps }, ledgerMtd, '2026-12-18').receive.state, 'waiting', 'it waits on the owner, not on us');
});

test('REQ-1175: one list holds every statement, live invoice and payout with the same amounts, newest first', () => {
  const all = moneyLines(ledgerHome, OWNER_LINKS);
  assert.deepEqual(all.map((l) => l.key), ['i:i1', 's:s2', 'i:i2', 'p:p1', 's:s1'], 'the void invoice is left out');
  assert.equal(all.filter((l) => l.kind === 'earned').reduce((t, l) => t + l.cents, 0), 215050);
  assert.equal(all.find((l) => l.key === 'i:i1')!.href, '/owner/invoices/INV-1');
  assert.equal(moneyLines(ledgerHome, adminLinks('o1')).find((l) => l.key === 's:s2')!.href, '/admin/statements/s2');
  assert.deepEqual(moneyLines(ledgerHome, OWNER_LINKS, 'billed').map((l) => l.number), ['INV-1', 'INV-2']);
});

test('REQ-1175: the old tab addresses open the list filtered', () => {
  assert.equal(showOf({ tab: 'statements' }), 'earned');
  assert.equal(showOf({ tab: 'payouts' }), 'paid');
  assert.equal(showOf({ tab: 'invoices' }), 'billed');
  assert.equal(showOf({ show: 'billed', tab: 'payouts' }), 'billed');
  assert.equal(showOf({}), 'all');
});

test('REQ-1301: the next payout is one answer: waiting, on its date, expected from the month so far, or a date alone', () => {
  const paid = { ...ledgerHome, statements: ledgerHome.statements.slice(0, 1) };
  assert.deepEqual(payoutLine(ledgerHome, null, '2026-12-01'), { cents: 95050, date: '2026-12-10', state: 'on', statement_id: 's2' });
  assert.deepEqual(payoutLine(paid, ledgerMtd, '2026-12-18'), { cents: 60000, date: '2027-01-10', state: 'expected', statement_id: null });
  assert.deepEqual(payoutLine(paid, null, '2026-12-18'), { cents: null, date: '2027-01-10', state: 'date', statement_id: null });
});

test('REQ-1301: the list opens with what is due, folds the old lines and says what is left on a partly paid invoice', () => {
  const invoices = Array.from({ length: 20 }, (_, i) => ({ id: `x${i}`, invoice_number: `INV-${i}`, vehicle_name: 'Civic', billing_date: `2026-11-${String(i + 1).padStart(2, '0')}`, status: i === 0 ? 'issued' : 'paid',
    total_cents: 45000, balance_cents: i === 0 ? 25000 : 0, payable: i === 0, kind: 'monthly' }));
  const lines = moneyLines({ ...ledgerHome, statements: [], payouts: [], invoices }, OWNER_LINKS);
  const { first, older } = foldLines(lines);
  assert.equal(first.length, 12); assert.equal(older.length, 8);
  assert.equal(first[0]!.number, 'INV-0', 'the oldest one is due, so it comes first');
  assert.equal(leftOf(first[0]!), 25000);
  assert.equal(leftOf(first[1]!), null);
  assert.equal(invoiceStatus({ ...first[0]!.invoice!, pending: false } as never).label, 'Partly paid');
  assert.equal(foldLines(lines.slice(0, 14)).older.length, 0, 'two lines are not worth a fold');
});

test('REQ-1307: terms and statements list the cars in the order of the Cars page; a car that left comes last', () => {
  const rows = [{ vehicle_id: 'gone' }, { vehicle_id: 'a' }, { vehicle_id: 'b' }, { vehicle_id: 'c' }];
  assert.deepEqual(inCarsOrder(rows, [car('c'), car('a'), car('b')]).map((r) => r.vehicle_id), ['c', 'a', 'b', 'gone']);
  assert.equal(rows[0]!.vehicle_id, 'gone', 'the rows given are not changed');
});
