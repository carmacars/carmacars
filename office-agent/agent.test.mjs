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

// REQ-1071 (Dec 12): the rules the owner stated are in every agent's brief, and each day's new rules reach it by the digest script.
test('every agent brief carries the Dec 12 owner rules', async () => {
  const rules = readFileSync(new URL('./briefs/rules.md', import.meta.url), 'utf8');
  for (const re of [/Credit card: deposit 1x/, /Debit, cash and e-Transfer: deposit 2x/, /3% fee/, /never cancelled over its card type/, /bankrollz/, /Signing never waits on the ID/, /Protection Plan booking never asks for insurer details/,
    /tax-included/, /invoice option/, /no dollar amounts/, /pay-only portal/, /only the CarmaCars number/, /REQ-613/, /Team WhatsApp group and What's new/]) assert.match(rules, re);
  assert.match(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /'common\.md', 'rules\.md', 'recent\.md'/);
  assert.doesNotMatch(readFileSync(new URL('./briefs/common.md', import.meta.url), 'utf8'), /Cards are off/);
});
test('the digest keeps recent rules only', async () => {
  const { digest } = await import('../scripts/agent-rules-digest.mjs');
  const md = '### REQ-1 Old\n- Asked: Nov 1 2026 (x)\n- Rule: old rule.\n### REQ-2 New\n- Asked: Dec 12 2026 (x)\n- Rule: new   rule\n  here.\n### REQ-3 No rule\n- Asked: Dec 12 2026\n';
  const out = digest(md, new Date(Date.UTC(2026, 11, 12, 20)), 2);
  assert.match(out, /REQ-2 New: new rule/);
  assert.doesNotMatch(out, /REQ-1|REQ-3/);
});

// REQ-1071: the General Admin agent is preview-only; each blocked action is tried.
test('the General Admin agent cannot confirm, use the browser, or leave the connector', async () => {
  const { guardCall } = await import('./guardrails.mjs');
  for (const t of ['update_booking', 'update_request', 'update_renter', 'complete_todo', 'match_toll', 'request_refund', 'record_payment', 'cancel_booking', 'set_setting', 'send_owner_agreement_reminder', 'waive_deposit', 'hire_applicant'])
    assert.match(guardCall('admin', `mcp__carmacars__${t}`, { confirm: true, preview_id: 'x' }) ?? '', /only preview/, `${t} confirm must be refused`);
  for (const t of ['update_booking', 'get_booking', 'list_bookings']) assert.equal(guardCall('admin', `mcp__carmacars__${t}`, { id: 'x' }), null, `${t} preview or read is fine`);
  assert.match(guardCall('admin', 'mcp__browser__navigate', {}) ?? '', /only the CarmaCars connector/);
  assert.match(guardCall('admin', 'mcp__carmacars__update_booking', { confirm: 'true' }) ?? '', /only preview/);
  assert.equal(guardCall('sales', 'mcp__carmacars__update_booking', { confirm: true }), null);
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  assert.equal(roles.admin.browser, false);
  for (const t of ['add_expense', 'resend_agreement', 'update_owner']) assert.ok(!roles.admin.write.includes(t), `admin must not write with ${t}`);
});
test('the runner passes the guard to the SDK as a PreToolUse hook', () => {
  assert.match(readFileSync(new URL('./sdk-runner.mjs', import.meta.url), 'utf8'), /PreToolUse[\s\S]*permissionDecision: 'deny'/);
  assert.match(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /guard: \(tool, input\) => guardCall\(role, tool, input\)/);
});
