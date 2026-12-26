// Release 49 (3610): Renter sent an e-Transfer (Sales) and Check e-Transfer (Finance).   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payOptions, type PayChoiceState } from './pay-choice.ts';
import { cents, coversWords, planWords, proofKind, reportProblem, statusTone, statusWords, waitingLine, MAX_PROOF_BYTES, type EtransferPlan } from './etransfer.ts';
import { BASELINE_SQL, baselineFn } from '../../lib/db/baseline-sql.ts';

const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
const SQL = BASELINE_SQL;

test('amounts as typed become cents; anything else is not an amount', () => {
  assert.equal(cents('1,240.50'), 124050);
  assert.equal(cents('$600'), 60000);
  assert.equal(cents(' 12.5 '), 1250);
  assert.equal(cents('12.345'), null);
  assert.equal(cents('abc'), null);
  assert.equal(cents(''), null);
  assert.equal(cents('-5'), null);
});

test('the Sales form says what is missing, in order, and sends only with a proof', () => {
  const file = { size: 2000, type: 'image/png' };
  assert.equal(reportProblem({ amount: '', covers: 'rental', file, hasDeposit: true }), 'Enter the amount the renter sent.');
  assert.equal(reportProblem({ amount: '0', covers: 'rental', file, hasDeposit: true }), 'Enter the amount the renter sent.');
  assert.match(reportProblem({ amount: '200000', covers: 'rental', file, hasDeposit: true }), /too large/);
  assert.equal(reportProblem({ amount: '100', covers: 'deposit', file, hasDeposit: false }), 'This booking has no deposit: choose the rental and fees.');
  assert.equal(reportProblem({ amount: '100', covers: 'rental', file: null, hasDeposit: true }), 'Add the screenshot or proof of the e-Transfer.');
  assert.equal(reportProblem({ amount: '100', covers: 'both', file: { size: MAX_PROOF_BYTES + 1, type: 'image/png' }, hasDeposit: true }), 'The proof must be under 10 MB.');
  assert.match(reportProblem({ amount: '100', covers: 'both', file: { size: 10, type: 'image/gif' }, hasDeposit: true }), /JPG or PNG/);
  assert.equal(reportProblem({ amount: '100', covers: 'both', file, hasDeposit: true }), '');
});

test('the proof is checked by its first bytes, not its name', () => {
  assert.deepEqual(proofKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), { ext: 'jpg', mime: 'image/jpeg' });
  assert.deepEqual(proofKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(proofKind(new TextEncoder().encode('%PDF-1.7')), { ext: 'pdf', mime: 'application/pdf' });
  assert.equal(proofKind(new TextEncoder().encode('<html>')), null);
  assert.equal(proofKind(new Uint8Array([])), null);
});

test('words: what it covers, where it stands, and the line every role sees while it waits', () => {
  assert.equal(coversWords('both'), 'the rental and the deposit');
  assert.equal(statusWords('open'), 'Waiting for Finance');
  assert.equal(statusWords('declined'), 'Not received');
  assert.equal(statusTone('open'), 'adm-b--amber');
  assert.equal(waitingLine({ amount_cents: 124050, covers: 'rental', reported_by_name: 'Marco Reyes' }, fmt),
    'e-Transfer reported, waiting for Finance: $1240.50 for the rental and fees, by Marco Reyes.');
});

test('Finance sees what Confirm received records, or why it cannot', () => {
  const p: EtransferPlan = { amount_cents: 90000, covers: 'both', rental_cents: 30000, deposit_cents: 60000, rental_open_cents: 30000, deposit_owed_cents: 60000, over_cents: 0, problem: null };
  assert.equal(planWords(p, fmt), 'Confirm received records $300.00 for the rental and fees (open $300.00) and $600.00 for the deposit (owed by e-Transfer $600.00) by e-Transfer.');
  assert.match(planWords({ ...p, covers: 'rental', rental_cents: 35000, deposit_cents: 0, over_cents: 5000 }, fmt), /\$50\.00 more than is owed/);
  assert.equal(planWords({ ...p, problem: 'Nothing is open' }, fmt), 'Nothing is open');
});

test('3610: Sales never records money; only Finance or an Admin confirms, by the record_payment path', () => {
  const report = baselineFn('app.etransfer_report');
  assert.ok(report.length > 0);
  assert.doesNotMatch(report, /insert into (payments|manual_payments|deposits)/, 'a report records no payment');
  assert.doesNotMatch(report, /record_booking_payment/);
  assert.match(report, /app\.user_va_has\(p_by, 'sales'\)/);
  assert.match(report, /b\.status <> 'pending_payment'/);
  const decide = baselineFn('app.etransfer_decide_pre3650');
  assert.match(decide, /if not app\.user_runs_finance\(p_by\) then raise exception/);
  assert.match(decide, /r\.reported_by = p_by and not app\.user_is_admin\(p_by\)/, 'the rep never confirms their own report');
  assert.match(decide, /app\.door\(p_by, p_aal, 'ops_do', 'record_booking_payment'/);
  assert.match(decide, /'method', 'e_transfer'/);
  assert.match(decide, /for update/);
});

test('3610: one open report per booking, audit rows, pg_temp and the server role only', () => {
  assert.match(SQL, /CREATE UNIQUE INDEX etransfer_reports_one_open ON public\.etransfer_reports USING btree \(booking_id\) WHERE \(status = 'open'::text\)/);
  for (const a of ['etransfer_report', 'etransfer_confirm', 'etransfer_decline']) assert.match(SQL, new RegExp(`'${a}', 'etransfer_reports'`), a);
  assert.match(SQL, /CREATE TRIGGER audit_etransfer_reports/);
  for (const f of ['etransfer_report', 'etransfer_decide', 'etransfer_decide_pre3650', 'etransfer_reports_view']) assert.match(baselineFn(`app.${f}`), /SECURITY DEFINER\n\s+SET search_path TO [^\n]+'pg_temp'\n/, f);
  assert.deepEqual(SQL.match(/^GRANT .*ON TABLE public\.etransfer_reports .*$/gm), ['GRANT SELECT ON TABLE public.etransfer_reports TO authenticated;', 'GRANT ALL ON TABLE public.etransfer_reports TO service_role;']);
});

test('REQ-1424: card coverage pays by that card; another way is offered as the Protection Plan and agreed first', () => {
  const s: PayChoiceState = { choice: 'credit', chosen: false, may_choose: true, why: null, card_on: true, credit_only: true, debit_fee_cents: 0, debit_fee_hst_cents: 0,
    debit_fee_bps: 0, debit_fee_fixed_cents: 0, deposit_cents: 30000, deposit_debit_cents: 60000, deposit_etransfer_cents: 60000,
    plan_switch: { add_cents: 4520, new_total_cents: 50000, problem: null } };
  const [credit, debit, et] = payOptions(s, fmt);
  assert.equal(credit!.confirm, undefined);
  assert.match(debit!.confirm!.body, /changes to the CarmaCars Protection Plan.*adds \$45\.20 with tax, new total \$500\.00/);
  assert.equal(et!.confirm!.yes, 'Switch and pay by e-Transfer');
  const none = payOptions({ ...s, plan_switch: { add_cents: null, new_total_cents: null, problem: 'Not offered on this car.' } }, fmt);
  assert.deepEqual(none.map((o) => !!o.off), [false, true, true]);
  assert.equal(payOptions({ ...s, credit_only: false, plan_switch: null }, fmt)[2]!.confirm, undefined);
});
