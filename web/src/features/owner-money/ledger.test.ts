import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminLinks, moneyLines, moneyNumbers, OWNER_LINKS, showOf, type LedgerHome } from './ledger.ts';
import { earnedThisMonth } from '../owner/now.ts';
import { nextPayout } from '../owner/insights.ts';

const home: LedgerHome = {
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
const mtd = { month: '2026-12-01', final: false, in_progress: [], totals: { owner_revenue_cents: 80000, revenue_share_cents: 20000, net_earnings_cents: 60000, deductions_cents: 0,
  kickbacks_earned_cents: 0, hst_on_payout_cents: 0, balance_brought_forward_cents: 0, payout_cents: 60000, balance_carried_forward_cents: 0 } } as never;

test('REQ-1175: the three numbers are the ones the portal showed before (earned this month, open invoices, next payout)', () => {
  const n = moneyNumbers(home, mtd, '2026-12-18');
  assert.equal(n.earned.cents, earnedThisMonth(mtd).cents);
  assert.equal(n.earned.cents, 60000);
  assert.equal(n.billed.cents, 33900, 'paid and void invoices are not open');
  assert.equal(n.billed.count, 1);
  assert.equal(n.receive.cents, nextPayout(home, '2026-12-18').cents);
  assert.equal(n.receive.cents, 95050);
  assert.equal(n.receive.overdue, true, 'an approved statement past its date is late');
});

test('REQ-1175: one list holds every statement, live invoice and payout with the same amounts, newest first', () => {
  const all = moneyLines(home, OWNER_LINKS);
  assert.deepEqual(all.map((l) => l.key), ['i:i1', 's:s2', 'i:i2', 'p:p1', 's:s1'], 'the void invoice is left out');
  assert.equal(all.filter((l) => l.kind === 'earned').reduce((t, l) => t + l.cents, 0), 215050);
  assert.equal(all.find((l) => l.key === 'i:i1')!.href, '/owner/invoices/INV-1');
  assert.equal(moneyLines(home, adminLinks('o1')).find((l) => l.key === 's:s2')!.href, '/admin/statements/s2');
  assert.deepEqual(moneyLines(home, OWNER_LINKS, 'billed').map((l) => l.number), ['INV-1', 'INV-2']);
});

test('REQ-1175: the old tab addresses open the list filtered', () => {
  assert.equal(showOf({ tab: 'statements' }), 'earned');
  assert.equal(showOf({ tab: 'payouts' }), 'paid');
  assert.equal(showOf({ tab: 'invoices' }), 'billed');
  assert.equal(showOf({ show: 'billed', tab: 'payouts' }), 'billed');
  assert.equal(showOf({}), 'all');
});
