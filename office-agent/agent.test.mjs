import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAnswers, parseResult } from './agent.mjs';

test('the last RESULT line decides', () => {
  assert.deepEqual(parseResult('Looked it up.\nRESULT {"result":"done","summary":"Resent the agreement."}'), { result: 'done', summary: 'Resent the agreement.' });
  assert.equal(parseResult(JSON.stringify({ result: 'x\nRESULT {"result":"hand_back","summary":"Refund asked."}' })).result, 'hand_back');
});
test('no RESULT line is a failure, never a success', () => {
  assert.equal(parseResult('I think it is fine').result, 'failed');
  assert.equal(parseResult('RESULT {"result":"great"}').result, 'failed');
  assert.equal(parseResult('RESULT {broken').result, 'failed');
});
test('no role may move money out, change settings or staff, or accept an offer', () => {
  const never = ['record_payment', 'etransfer_check', 'stripe_record_paid', 'helcim_record_paid', 'airwallex_record_paid', 'airwallex_payment_link', 'airwallex_import_payouts', 'book_offer_now', 'set_setting',
    'hire_applicant', 'set_staff_functions', 'rename_staff', 'end_staff_access', 'restore_staff_access', 'verify_staff_pay_details', 'approve_onboarding', 'reject_onboarding', 'issue_owner_invoice',
    'void_owner_invoice', 'change_owner_terms', 'cancel_booking', 'waive_deposit', 'waive_deposit_decide', 'set_car_rates', 'set_car_fee', 'townhall_set_call_url', 'company_document_upload'];
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  for (const [r, v] of Object.entries(roles)) for (const t of never) assert.ok(!v.write.includes(t), `${r} must not have ${t}`);
});
test('every role has a brief, and the brief says what never to do', () => {
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  for (const r of Object.keys(roles)) assert.ok(readFileSync(new URL(`./briefs/${r}.md`, import.meta.url), 'utf8').length > 100, r);
  assert.match(readFileSync(new URL('./briefs/common.md', import.meta.url), 'utf8'), /Move money out/);
});
test('the academy answers come from the last ANSWERS line only', () => {
  assert.deepEqual(parseAnswers(JSON.stringify({ result: 'a\nANSWERS {"q1": 2, "q2": 0}' })), { q1: 2, q2: 0 });
  assert.equal(parseAnswers('no line'), null);
  assert.equal(parseAnswers('ANSWERS [1,2]'), null);
});
