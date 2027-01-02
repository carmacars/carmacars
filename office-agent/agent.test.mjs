import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fetchRetry, parseAnswers, parseResult, system } from './agent.mjs';
import { cronJobs } from '../scripts/cron-jobs.mjs';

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
  const never = ['record_payment', 'etransfer_check', 'stripe_record_paid', 'helcim_record_paid', 'airwallex_record_paid', 'airwallex_import_payouts', 'book_offer_now', 'set_setting',
    'hire_applicant', 'set_staff_functions', 'rename_staff', 'set_staff_phone', 'end_staff_access', 'restore_staff_access', 'verify_staff_pay_details', 'approve_onboarding', 'reject_onboarding', 'issue_owner_invoice',
    'void_owner_invoice', 'change_owner_terms', 'cancel_booking', 'waive_deposit', 'waive_deposit_decide', 'set_car_rates', 'set_car_fee', 'set_car_supply', 'townhall_set_call_url', 'company_document_upload'];
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  for (const [r, v] of Object.entries(roles)) for (const t of never) assert.ok(!v.write.includes(t), `${r} must not have ${t}`);
  // REQ-1539: a pay link is made by the two agents that ask for what is owed, and by no other
  assert.deepEqual(Object.keys(roles).filter((k) => roles[k].write.includes('airwallex_payment_link')), ['cs', 'finance']);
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
  for (const re of [/Credit card: deposit 1x/, /Debit, cash and e-Transfer: deposit 2x/, /no fee on a debit deposit/, /never cancelled over its card type/, /bankrollz/, /Signing never waits on the ID/, /Protection Plan booking never asks for insurer details/,
    /tax-included/, /invoice option/, /no dollar amounts/, /pay-only portal/, /only the CarmaCars number/, /REQ-613/, /Team WhatsApp group and What's new/]) assert.match(rules, re);
  assert.match(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /'common\.md', 'rules\.md', 'recent\.md'/);
  assert.doesNotMatch(readFileSync(new URL('./briefs/common.md', import.meta.url), 'utf8'), /Cards are off/);
});
test('the digest keeps recent rules only', async () => {
  const { digest } = await import('../scripts/agent-rules-digest.mjs');
  const md = '### REQ-1 Old\n- Asked: Nov 1 2026 (x)\n- Rule: old rule.\n### REQ-2 New\n- Asked: Dec 12 2026 (x)\n- Rule: new   rule\n  here.\n### REQ-3 No rule\n- Asked: Dec 12 2026\n';
  const out = digest(md.replace('new   rule', 'new   rule for agents'), new Date(Date.UTC(2026, 11, 12, 20)), 2);
  assert.match(out, /REQ-2 New: new rule/);
  assert.doesNotMatch(out, /REQ-1|REQ-3/);
  // REQ-1524: one copy of a rule, and none that is not for the agents
  const left = [], day = '\n- Asked: Dec 12 2026 (x)\n- Rule: ';
  const some = digest(`### REQ-4 A${day}an agent asks once.\n### REQ-5 B${day}an agent waits.\n### REQ-6 C${day}the map is blue.\n### REQ-7 D${day}no red cars.\n- Agents: yes\n### REQ-8 E${day}agents restart.\n- Agents: no\n`, new Date(Date.UTC(2026, 11, 12, 20)), 2, 'Ask once (REQ-4).', left);
  assert.deepEqual([...some.matchAll(/^- (REQ-\d+)/gm)].map((m) => m[1]), ['REQ-5', 'REQ-7']);
  assert.deepEqual(left, ['REQ-6']);
});

// REQ-1564: five agents. What the two that went could do, another one can.
test('REQ-1564: the work of the field agent and the General Admin agent has an agent, and the amounts of an invoice reach the message check', async () => {
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(roles), ['cs', 'sales', 'fleet', 'finance', 'growth']);
  for (const t of ['assign_field_job', 'schedule_detail', 'complete_todo', 'update_booking', 'match_toll']) assert.ok(roles.fleet.write.includes(t), `fleet: ${t}`);
  for (const t of ['update_booking', 'update_request', 'update_renter', 'complete_todo']) assert.ok(roles.cs.write.includes(t), `cs: ${t}`);
  const src = readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), relay = readFileSync(new URL('./mcp-relay.mjs', import.meta.url), 'utf8');
  assert.match(src, /CARMA_AMOUNTS: amounts/); assert.match(src, /n\.item\.amounts/); assert.match(relay, /process\.env\.CARMA_AMOUNTS/);
});
test('REQ-1174: only the Sales agent has add_rental, and it reads the renter and the calendar first', async () => {
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(roles).filter((r) => roles[r].write.includes('add_rental')), ['sales']);
  assert.deepEqual(Object.keys(roles).filter((r) => roles[r].write.includes('record_past_trip')), []);
  const g = (await import('./guardrails.mjs')).runGuard('sales');
  assert.match(g('mcp__carmacars__add_rental', {}) ?? '', /list_bookings.*car_calendar/);
  g('mcp__carmacars__list_bookings', {}); g('mcp__carmacars__car_calendar', {});
  assert.equal(g('mcp__carmacars__add_rental', {}), null);
});
test('the runner passes the guard to the SDK as a PreToolUse hook', () => {
  assert.match(readFileSync(new URL('./sdk-runner.mjs', import.meta.url), 'utf8'), /PreToolUse[\s\S]*permissionDecision: 'deny'/);
  assert.match(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /guard: runGuard\(role\)/);
});
test('REQ-1277: no date, price or payment step on a renter\'s word: the booking and our own records are read first', async () => {
  const { runGuard } = await import('./guardrails.mjs');
  const g = runGuard('sales');
  assert.match(g('mcp__carmacars__revise_offer', { offer: 'x' }) ?? '', /REQ-1277/);
  assert.match(g('mcp__carmacars__reply_message', { body: 'Your return is Dec 25 at 4 pm, $1,520 total' }) ?? '', /REQ-1277/);
  assert.equal(g('mcp__carmacars__reply_message', { body: 'Thanks, our team has been alerted.' }), null, 'a message with no date or price is fine');
  for (const body of ['Return is Dec 25th', 'Your return is the 25th', '25 Dec works', 'December 3rd at 17:00', 'The total is 150$', 'It is 45 per day', 'Your payment was received'])
    assert.match(g('mcp__carmacars__reply_message', { body }) ?? '', /REQ-1277/, body);
  g('mcp__carmacars__get_booking', {});
  assert.match(g('mcp__carmacars__revise_offer', {}) ?? '', /message_thread/, 'the booking alone is not enough');
  g('mcp__carmacars__message_thread', {});
  assert.equal(g('mcp__carmacars__revise_offer', {}), null);
  assert.equal(g('mcp__carmacars__reply_message', { body: 'Your return is Dec 24 at 4:30 pm.' }), null);
  // REQ-1391: a lead's prize code has no booking; the code's own record is what our records show
  const w = runGuard('sales');
  w('mcp__carmacars__find_promo_code', {}); w('mcp__carmacars__message_thread', {});
  assert.equal(w('mcp__carmacars__reply_message', { body: 'Your code takes 5% off the rental charge, up to $75, until Dec 31.' }), null);
  assert.match(w('mcp__carmacars__send_offer', {}) ?? '', /booking or request/, 'an offer still needs the booking or request');
  // Jan 1: a quiet lead has no booking; a follow-up that offered a free car at its own price was refused twice and given up
  const l = runGuard('sales'), offer = { convo: 'l:0', body: 'Our Outlander is free from 8 pm today at $89 a day.' };
  l('mcp__carmacars__message_thread', {});
  assert.match(l('mcp__carmacars__reply_message', offer) ?? '', /get_car/, 'the refusal says which record to read');
  l('mcp__carmacars__get_car', {});
  assert.equal(l('mcp__carmacars__reply_message', offer), null);
  assert.match(l('mcp__carmacars__reply_message', { ...offer, convo: 'r:0' }) ?? '', /get_booking/, 'a renter still needs the booking');
  assert.match(l('mcp__carmacars__send_offer', {}) ?? '', /booking or request/);
  // REQ-1374: an owner's next step rests on the owner's own record, no booking
  const o = runGuard('cs');
  o('mcp__carmacars__message_thread', {}); o('mcp__carmacars__owner_next_step', {});
  assert.equal(o('mcp__carmacars__reply_message', { body: 'Your next step is to sign the agreement; the payment method comes after it.' }), null);
  const f = runGuard('finance');
  f('mcp__carmacars__get_booking', {});
  assert.match(f('mcp__carmacars__prepare_money_action', {}) ?? '', /payments/);
  f('mcp__carmacars__etransfer_receipts', {});
  assert.equal(f('mcp__carmacars__prepare_money_action', {}), null);
});
test('REQ-1464: the agents that answer customers never wait for a round of the others', async () => {
  const { lanes, runMs } = await import('./agent.mjs');
  assert.deepEqual(lanes(['cs', 'fleet', 'sales', 'finance', 'growth']), [['cs', 'sales'], ['fleet', 'finance', 'growth']]);
  assert.deepEqual(lanes(['finance']), [['finance']]);
  assert.deepEqual([runMs('cs') / 60_000, runMs('sales') / 60_000, runMs('finance') / 60_000], [8, 8, 20]);
});
test('REQ-1464: two lines of agents hold the limits of the day and the month together, and the money kept for customers stays theirs', async () => {
  const { planned, runBudget, dayStep } = await import('./agent.mjs');
  const day = (today, more = {}) => ({ spent: 50, dailyCap: 6, today, left: 6 - today, dayNear: today >= 4.5, dayOver: today >= 5.9, paused: false, roles: {}, ...more });
  const cents = (...a) => Math.round(runBudget(...a) * 100);
  // $3.60 used and a Finance run that may take $0.90 more: as if $4.50 were used
  const p = planned(day(3.6), { finance: 0.9 });
  assert.deepEqual([p.today, p.dayNear, p.dayOver, p.roles.finance.usd], [4.5, true, false, 0.9]);
  assert.equal(dayStep('fleet', p), null, 'nothing else starts on the money of the run under way');
  assert.deepEqual([dayStep('cs', p), cents('cs', p)], [{ max_priority: 2 }, 25], 'who waits is answered');
  // no run but a customer's takes the last $1.50; the other roles leave Finance its dollar
  assert.deepEqual([cents('finance', day(3.6)), cents('finance', day(4.45)), cents('fleet', day(3.3)), cents('fleet', day(3.45)), cents('fleet', day(3.45, { roles: { finance: { usd: 1 } } }))], [90, 0, 20, 0, 25]);
  // never under the minimum of ten cents; the daily reading of old talks is no answer
  assert.deepEqual([cents('cs', day(5.8)), cents('cs', day(5.95)), cents('cs', day(4.6), 0.4, false), cents('cs', planned(day(5.5), { sales: 0.45 }))], [20, 0, 0, 0]);
  // the month: $199.80 of $200 used
  assert.deepEqual([cents('cs', day(1, { left: 0.2 })), cents('finance', day(1, { left: 0.2 }))], [20, 0]);
  // whatever the two lines start, the sum stays under the day
  let used = 0;
  for (const role of ['finance', 'cs', 'fleet', 'finance', 'growth', 'cs', 'finance', 'sales', 'fleet', 'finance', ...Array(40).fill('cs')]) { const st = planned(day(used), {}); if (dayStep(role, st)) used += runBudget(role, st); }
  assert.ok(used <= 6.0001 && used > 5.8, String(used));
});
test('REQ-1276: over the daily cap nothing starts; near it only customer roles, urgent items only', async () => {
  const { dayStep, runLimits, dayCaps } = await import('./agent.mjs');
  assert.deepEqual(dayStep('finance', { dayOver: false, dayNear: true, roles: {} }), { max_priority: 3 }, 'the deposit check sweep is not starved');
  assert.equal(dayStep('finance', { dayOver: false, dayNear: true, roles: { finance: { usd: 1 } } }), null);
  assert.deepEqual([runLimits('finance'), runLimits('cs')], [{ budget: 1, turns: 40 }, { budget: 0.25, turns: 20 }]);
  assert.equal(dayStep('cs', { dayOver: true, dayNear: true }), null);
  assert.deepEqual(dayStep('cs', { dayOver: false, dayNear: true }), { max_priority: 3 }, 'renters waiting (priority 3) still get an answer');
  // REQ-1399, REQ-1443: the last $1.50 is kept for customers waiting now and the "keeping the car?" questions
  const last = { dayOver: false, dayNear: true, dailyCap: 6, today: 4.6, roles: {} };
  assert.deepEqual([dayStep('cs', last), dayStep('sales', last), dayStep('finance', last), dayStep('finance', { ...last, roles: { finance: { usd: 1 } } }), dayStep('fleet', last)], [{ max_priority: 2 }, { max_priority: 2 }, null, null, null], 'the last $1.50 is for the customers alone (REQ-1464)');
  assert.deepEqual(dayStep('cs', { ...last, today: 4.4 }), { max_priority: 3 });
  // Dec 26: with $15 for the day and $9.78 used, requests and To dos (priority 3 and 4) had not run since the first $1.50
  assert.deepEqual([dayStep('sales', { ...last, dayNear: false, dailyCap: 15, today: 9.78 }), dayStep('fleet', { ...last, dayNear: false, dailyCap: 15, today: 9.78 }), dayStep('sales', { ...last, dailyCap: 15, today: 13.6 })], [{}, {}, { max_priority: 2 }]);
  assert.deepEqual([dayCaps('2026-12-25:6.5'), dayCaps('6.5'), dayCaps(undefined)], [{ '2026-12-25': 6.5 }, {}, {}]);
  assert.equal(dayStep('fleet', { dayOver: false, dayNear: true }), null);
  assert.deepEqual(dayStep('fleet', { dayOver: false, dayNear: false }), {});
  assert.doesNotMatch(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /const hb = await site\(role, 'handbook'\)/, 'the handbook is not sent with every run');
});

// REQ-1148 (Dec 13): the agents run on the server. Their site keys are made there: only hashes reach the database, nothing secret is
// printed, the secrets land in a root-only file, and the Anthropic key never goes on a command line.
test('server keys: hashes to the database, secrets only in a mode 600 file, nothing secret printed', async () => {
  const { mkdtempSync, writeFileSync, readFileSync: rd, statSync, chmodSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'mk-'));
  const psql = join(dir, 'psql');
  writeFileSync(psql, `#!/bin/bash\nin=$(cat)\necho "$*" >> ${dir}/args\ncase "$in" in *coalesce*) echo 11111111-2222-3333-4444-555555555555;; esac\n`); chmodSync(psql, 0o755);
  writeFileSync(join(dir, 'agents.env'), 'CARMA_ANTHROPIC_KEY=keep\nCARMA_KEY_CS=old\n');
  const out = execFileSync(new URL('../infra/vps/agents/make-keys.sh', import.meta.url).pathname, { env: { ...process.env, APP: dir, ROLES: 'cs sales', PSQL: psql }, encoding: 'utf8' });
  assert.doesNotMatch(out, /cc_live_/);
  const env = rd(join(dir, 'agents.env'), 'utf8');
  assert.equal(statSync(join(dir, 'agents.env')).mode & 0o777, 0o600);
  assert.match(env, /^CARMA_ANTHROPIC_KEY=keep$/m);
  assert.doesNotMatch(env, /CARMA_KEY_CS=old/);
  const args = rd(join(dir, 'args'), 'utf8');
  for (const role of ['CS', 'SALES']) {
    const secret = env.match(new RegExp(`^CARMA_KEY_${role}=(cc_live_[A-Za-z0-9_-]{43})$`, 'm'))[1];
    assert.ok(!args.includes(secret), 'the secret never reaches the database');
    assert.ok(args.includes(createHash('sha256').update(secret).digest('hex')), 'its hash does');
  }
  const deploy = rd(new URL('../scripts/deploy/agents.sh', import.meta.url), 'utf8');
  assert.doesNotMatch(deploy, /vps_ssh "[^"]*\$CARMA_ANTHROPIC_KEY/, 'the Anthropic key goes over stdin, never on a command line');
  assert.match(rd(new URL('./agent.mjs', import.meta.url), 'utf8'), /CARMA_STATE_DIR \|\| HERE, 'spend\.json'/, 'the ledger lives in the server state folder');
});

test('REQ-1217: a dropped call to the site is tried again, then the error is raised', async () => {
  let n = 0;
  const flaky = async () => { n += 1; if (n < 3) throw new TypeError('fetch failed'); return { ok: true }; };
  assert.deepEqual(await fetchRetry('https://x.test', {}, [0, 0], flaky), { ok: true });
  assert.equal(n, 3);
  n = -10;
  await assert.rejects(fetchRetry('https://x.test', {}, [0, 0], flaky), /fetch failed/);
});
test('REQ-1558: each of the five agents can answer by text, chat and email, and knows its name', () => {
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  for (const r of ['cs', 'sales', 'fleet', 'finance', 'growth']) assert.ok(roles[r].write.includes('reply_message') && roles[r].write.includes('send_text'), `${r} answers with reply_message and send_text`);
  const text = system('cs', 'Layla, Customer service', '', '', [], 'Layla');
  assert.match(text, /^YOUR NAME is Layla\. You are the Customer service agent of CarmaCars/);
  assert.match(text, /Never say or hint that you are a person/);
  assert.match(system('growth', 'x', '', ''), /^(?!YOUR NAME)/, 'an older site that sends no name');
});

test('REQ-1217: the connector relay answers the handshake itself and forwards tools/list and tools/call with the agent key', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const seen = [];
  const f = async (url, init) => { seen.push([url, init.headers.authorization, JSON.parse(init.body).method]); return { text: async () => 'event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"tools":[{"name":"whoami"}]}}\n' }; };
  const r = await handle({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, { site: 'https://x.test', key: 'k1', f, waits: [] });
  assert.deepEqual(r.result.tools, [{ name: 'whoami' }]);
  assert.deepEqual(seen, [['https://x.test/api/mcp', 'Bearer k1', 'tools/list']]);
  const down = await handle({ jsonrpc: '2.0', id: 8, method: 'tools/call' }, { site: 'https://x.test', key: 'k1', f: async () => { throw new Error('fetch failed'); }, waits: [] });
  assert.match(down.error.message, /did not answer/);
});

/** What the site answers when the relay reads the record before a message: the customer wrote last, and no booking is open. */
const RECORD = { message_thread: { items: [{ at: '2026-12-26T18:00:00Z', dir: 'in', body: 'Hi', channel: 'sms' }], context: { bookings: [] } }, get_settings: { site: { street_address: '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8' } } };
const reads = (name) => RECORD[name] && { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(RECORD[name]) }] } }) };
test('REQ-1409, REQ-1443: after a stopped promise the customer still gets an answer, and never the promise in other words', async () => {
  const { handle, HOLDING } = await import('./mcp-relay.mjs');
  const calls = [];
  const f = async (url, init) => { const m = JSON.parse(init.body); calls.push(m.params.name);
    return reads(m.params.name) ?? { text: async () => JSON.stringify(m.params.arguments.body === 'comp day' ? { jsonrpc: '2.0', id: 1, error: { code: -32001, message: 'REQ-1409: this message was not sent. It promises' } } : { jsonrpc: '2.0', id: 1, result: {} }) }; };
  const opts = { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } };
  const call = (name, body) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { convo: 'CC-1', booking: 'CC-1', body } } }, opts);
  assert.ok((await call('reply_message', 'hello')).result);
  assert.match((await call('reply_message', 'comp day')).error.message, /not sent/);
  assert.match((await call('send_offer', '')).error.message, /Make no offer/);
  assert.ok((await call('get_booking', '')).result, 'reading still works');
  // the promise in other words is stopped here, the plain answer goes out
  assert.match((await call('reply_message', 'You will not have to pay for Sunday.')).error.message, /because of the words/);
  opts.run.seen = new Set([113000, 30000]);
  assert.ok((await call('reply_message', 'The total of your offer is $1,130.00 with tax, and the $300 deposit is a refundable hold on your credit card.')).result);
  assert.ok((await call('reply_message', 'The deductible is not refundable.')).result, 'the words the refusal asks for');
  // when the tries are used, the holding words still go, and only those
  for (const body of ['We waive it.', 'The day is on us.']) await call('send_text', body);
  assert.match((await call('reply_message', 'Your pickup is at 7 pm.')).error.message, /Send exactly these words/);
  assert.ok((await call('reply_message', HOLDING)).result);
  // a booking note keeps the renter with a person
  for (const note of ['Only a person writes to this renter (Dec 25).', 'DO NOT REPLY TO THIS RENTER: an Admin decides', 'Key on the tire']) {
    const run = { held: 0 };
    const g = async (url, init) => reads(JSON.parse(init.body).params.name) ?? ({ text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ notes: note }) }] } }) });
    const ask = (name) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: name === 'get_booking' ? {} : { convo: 'CC-1', body: 'Hi' } } }, { ...opts, f: g, run });
    await ask('get_booking');
    assert.equal(Boolean((await ask('reply_message')).error), note !== 'Key on the tire', note);
  }
});

test('REQ-1449: a slip in how a call is written is put right, never what it says or who it goes to', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const R = 'r:11111111-1111-4111-8111-111111111111';
  const sent = [];
  const answer = (name, a) => {
    if (name === 'list_todos') return { items: [], next_cursor: '2026-12-17 11:12:00+00|abc' };
    if (name === 'reply_message' && a.convo === 'l:11111111-1111-4111-8111-111111111111' && a.by !== 'email') return { error: 'No phone number to text in this conversation: reply in the portal' };
    if (name === 'reply_message' && a.convo === R && a.by !== 'sms') return { error: 'This renter has no booking to write about: reply by text' };
    return a.confirm ? { done: true } : { preview_id: 'p1' };
  };
  const f = async (url, init) => { const { name, arguments: a } = JSON.parse(init.body).params; if (name !== 'reply_message' && reads(name) && a.convo !== 'CC-10482') return reads(name); if (name === 'message_thread' && sent.length) return reads(name); sent.push(a); const out = answer(name, a);
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }], isError: Boolean(out.error) } }) }; };
  const opts = { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } };
  const call = async (name, a) => { sent.length = 0; const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }, opts); return [r, sent.at(-1)]; };
  // no booking: the preview goes by text, and so does its confirm, with the words of the call
  assert.equal((await call('reply_message', { convo: R, body: 'Hi', by: 'email' }))[1].by, 'sms');
  assert.deepEqual((await call('reply_message', { convo: R, body: 'Hi', by: 'email', confirm: true, preview_id: 'p1' }))[1], { convo: R, body: 'Hi', by: 'sms', confirm: true, preview_id: 'p1' });
  const B = 'r:22222222-2222-4222-8222-222222222222';
  assert.equal((await call('reply_message', { convo: B, body: 'Hi', confirm: true, preview_id: 'p1' }))[1].convo, B, 'a confirm never changes who it goes to: the site refuses it');
  assert.equal((await call('reply_message', { convo: 'l:11111111-1111-4111-8111-111111111111', body: 'Hi' }))[1].by, 'email');
  assert.deepEqual((await call('message_thread', { booking: 'booking CC-10482' }))[1], { convo: 'CC-10482' });
  assert.deepEqual((await call('list_comms', { convo: R }))[1], { renter: R.slice(2) });
  // the To do closes with the note that was previewed; another To do never does
  await call('complete_todo', { id: 't1', note: 'one' });
  assert.equal((await call('complete_todo', { id: 't1', note: 'two', confirm: true, preview_id: 'p1' }))[1].note, 'one');
  assert.equal((await call('complete_todo', { id: 't2', note: 'two', confirm: true, preview_id: 'p1' }))[1].note, 'two');
  await call('list_todos', { queue: 'fleet' });
  assert.equal((await call('list_todos', { queue: 'fleet', cursor: '2026-12-17 11:12|ab' }))[1].cursor, '2026-12-17 11:12:00+00|abc');
});

test('REQ-1455: a long conversation reaches the agent with its newest lines, and a message is held to the booking as it is now', async () => {
  const { handle, FITS } = await import('./mcp-relay.mjs');
  const convo = 'r:11111111-1111-4111-8111-111111111111';
  let car = '2021 Hyundai Sonata N Line', total = 103937;
  const footer = `\n----------------------------------------\n\nHelp: reply to this email. ${'x'.repeat(900)}`;
  const items = [...Array(60)].map((_, i) => ({ at: `2026-12-26T0${Math.floor(i / 10)}:${10 + (i % 10)}`, dir: i === 59 ? 'in' : 'out', by: null, channel: 'email', body: `${i} Mercedes GLA250, $1,178.71 ${'y'.repeat(900)}${footer}` }));
  const sent = [];
  const f = async (url, init) => { const { name, arguments: a } = JSON.parse(init.body).params;
    if (name === 'reply_message') sent.push(a);
    const out = name === 'message_thread' ? { convo, items, context: { bookings: [{ number: 'CC-1', status: 'pending_payment' }, { number: 'CC-2', status: 'expired' }] } }
      : name === 'get_booking' ? { booking_number: a.booking_number, car, status: 'pending_payment', total_due_cents: total, owed_cents: total, paid_cents: 0, deposit_cents: 50000, price_lines: [] }
        : name === 'list_todos' ? { items: [...Array(200)].map(() => ({ detail: 'z'.repeat(900) })), next_cursor: 'c' } : name === 'get_settings' ? RECORD.get_settings : name === 'etransfer_receipts' ? { items: [{ amount_cents: 22000 }] } : a.confirm ? { done: true } : { preview_id: `p${sent.length}` };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const opts = { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } };
  const call = (name, a) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }, opts);
  const text = (r) => r.result.content[0].text;
  const th = text(await call('message_thread', { convo }));
  assert.ok(th.length <= FITS && JSON.parse(th).items.at(-1).body.startsWith('59 ') && !/Help: reply/.test(th));
  assert.match(JSON.parse(th).left_out, /oldest items are not shown/);
  const todos = text(await call('list_todos', { limit: 200 }));
  assert.ok(todos.length <= FITS && JSON.parse(todos).items.length > 1 && JSON.parse(todos).next_cursor === null || JSON.parse(todos).items.length === 200);
  // the old price is stopped, with the record; the right one goes, and its preview shows the record
  assert.match((await call('reply_message', { convo, body: 'Your GLA250 offer is $1,178.71.' })).error.message, /\$1,178\.71 is not on their booking now[\s\S]*Sonata N Line[\s\S]*\$1,039\.37/);
  assert.equal(sent.length, 0);
  const good = { convo, body: 'Your Sonata offer is $1,039.37, and by e-Transfer you send $2,039.37 with the deposit.' };
  const p = JSON.parse(text(await call('reply_message', good)));
  assert.match(p.check_before_you_confirm, /CC-1: 2021 Hyundai Sonata N Line/);
  assert.doesNotMatch(p.check_before_you_confirm, /CC-2/, 'an expired offer is not the record');
  // the car is changed between the preview and the send: nothing goes out
  car = '2023 Mitsubishi Outlander';
  assert.match((await call('reply_message', { ...good, confirm: true, preview_id: p.preview_id })).error.message, /changed after your preview[\s\S]*Outlander/);
  car = '2021 Hyundai Sonata N Line';
  assert.ok((await call('reply_message', { ...good, confirm: true, preview_id: p.preview_id })).result);
  // an amount that is something else goes only after the agent read it in a record
  assert.match((await call('reply_message', { convo, body: 'We received your $220.00.' })).error.message, /\$220 is not on/);
  await call('etransfer_receipts', {});
  assert.ok((await call('reply_message', { convo, body: 'We received your $220.00.' })).result);
});

test('REQ-1539: what somebody owes may be named, and the part they offer; never more, and nothing to one we do not chase', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const convo = 'r:11111111-1111-4111-8111-111111111111';
  let owes = [{ booking: 'CC-9', car: '2021 Kia Forte', pickup_at: '2026-11-16T15:00:00Z', return_at: '2026-11-17T15:00:00Z', status: 'closed', later_cents: 130000, one_link_at_most_cents: 130000, later_for: 'Fuel' }];
  const f = async (url, init) => { const { name, arguments: a } = JSON.parse(init.body).params;
    const out = name === 'message_thread' ? { convo, owes, items: [{ at: '2026-12-26T01:00', dir: 'in', by: null, channel: 'sms', body: 'I can send $600 now' }], context: { bookings: [] } }
      : name === 'get_settings' ? RECORD.get_settings : a.confirm ? { done: true } : { preview_id: 'p' };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const say = async (body) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo, body } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } })).error?.message ?? 'sent';
  const part = 'Yes, please pay $600.00 of your Kia Forte rental today: https://carmacars.ca/pay/abc. The other $700.00 can follow as soon as you can.';
  assert.equal(await say(part), 'sent');
  assert.match(await say('Your Kia Forte rental still has $1,400.00 owing. You can pay here: https://carmacars.ca/pay/abc'), /\$1,400/);
  // REQ-1401: what the sum is made of, from the record; another amount stays refused
  const made = 'Your Kia Forte rental: $1,500.00 in all, $200.00 paid, $1,300.00 open. You can pay here: https://carmacars.ca/pay/abc';
  assert.match(await say(made), /\$1,500/);
  owes = [{ ...owes[0], later_made_of: 'Fuel $1,500.00; Paid already -$200.00; Still open $1,300.00' }];
  assert.equal(await say(made), 'sent');
  assert.equal(await say(made.replace('in all', 'incl. HST')), 'sent');
  assert.match(await say(made.replace('$200.00', '$250.00')), /\$250/);
  assert.match(await say('Your Kia Forte rental still has $1,500.00 owing. You can pay here: https://carmacars.ca/pay/abc'), /\$1,500/);
  for (const bad of ['You owe $1,500.00 for your Kia Forte rental, and $1,300.00 is open.', 'Your Kia Forte rental still has $1,500.00 owing. $1,300.00 is open.', 'Please pay $1,500.00 for your Kia Forte rental, of which $1,300.00 is open.',
    'Please pay us the full amount of $1,500.00 for your Kia Forte rental, $1,300.00 is open.', 'For your Kia Forte rental $1,500.00 must be paid; $1,300.00 is open.', 'Your balance for the Kia Forte rental comes to $1,500.00, and $1,300.00 is open.']) assert.match(await say(`${bad} You can pay here: https://carmacars.ca/pay/abc`), /\$1,500/, bad);
  owes = [{ booking: 'CC-9', do_not_ask: 'a note says: do not chase' }];
  assert.match(await say('Your Kia Forte rental still has an amount owing. You can pay here: https://carmacars.ca/pay/abc'), /nobody asks this person/);
});

test('REQ-1230: the browser is the installed Chromium, and a downloaded 407 file reaches read_toll_notice as bytes, never a path', async () => {
  const { browserCommand } = await import('./agent.mjs');
  const fin = browserCommand('finance', '/s', '/pw.js', () => true);
  assert.match(fin, /--browser chromium .*--user-data-dir \/s\/browser --output-dir \/s\/downloads --secrets \/s\/browser-secrets.env$/);
  // REQ-1231: with no sign-in (or an empty one) Finance is told to leave the 407 account alone
  const { signin407 } = await import('./agent.mjs');
  assert.match(signin407('finance', '/s', () => "CARMA_407_USER='u1'\nCARMA_407_PASSWORD='p1'\n"), /is set up/);
  for (const f of [() => { throw new Error('ENOENT'); }, () => "CARMA_407_USER='u1'\nCARMA_407_PASSWORD=''\n"]) assert.match(signin407('finance', '/s', f), /NOT set up/);
  assert.equal(signin407('growth', '/s', () => ''), '');
  const growth = browserCommand('growth', '/s', '/pw.js', () => true);
  assert.doesNotMatch(growth, /secrets/, 'REQ-1232: only Finance gets the 407 sign-in and the card names');
  assert.match(growth, /--user-data-dir \/s\/browser-growth --output-dir \/s\/downloads-growth/);
  const { withDownload } = await import('./mcp-relay.mjs');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(`${tmpdir()}/dl-`);
  writeFileSync(`${dir}/statement.pdf`, '%PDF-1.4 test');
  const m = withDownload({ method: 'tools/call', params: { name: 'read_toll_notice', arguments: { file: 'statement.pdf' } } }, dir);
  assert.equal(Buffer.from(m.params.arguments.file_base64, 'base64').toString(), '%PDF-1.4 test');
  assert.equal(m.params.arguments.file_name, 'statement.pdf');
  assert.equal(m.params.arguments.file, undefined);
  assert.throws(() => withDownload({ method: 'tools/call', params: { name: 'read_toll_notice', arguments: { file: '../agents.env' } } }, dir), /only the name/);
  const other = { method: 'tools/call', params: { name: 'whoami', arguments: { file: 'x' } } };
  assert.equal(withDownload(other, dir), other);
});

test('REQ-1276: the log names no customer (it is read in a public CI run), and old lines are cut to their number', () => {
  const src = readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8');
  for (const line of src.split('\n').filter((l) => /\blog\(/.test(l))) assert.doesNotMatch(line.split('//')[0], /item\.(title|detail)|\.summary|\bwhy\b/, line.trim());
  const sh = readFileSync(new URL('../scripts/deploy/agents.sh', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('sk-ant-(hidden)'));
  assert.ok(sh.length > 0 && sh.every((l) => l.includes('takes')));
});

test('REQ-1330: a key made for one role leaves the keys of the other roles as they are, and prints none', async () => {
  const { mkdtempSync, writeFileSync, chmodSync, rmSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'keys-'));
  try {
    // stands in for psql: answers the Admin's id, and keeps what it was asked
    writeFileSync(join(dir, 'psql'), `#!/bin/sh\necho "$@" >> ${dir}/asked\ncat > /dev/null\necho 00000000-0000-4000-8000-000000000001\n`);
    chmodSync(join(dir, 'psql'), 0o755);
    writeFileSync(join(dir, 'agents.env'), 'CARMA_SITE=https://x.test\nCARMA_KEY_CS=old-cs\nCARMA_KEY_FLEET=old-fleet\nCARMA_KEY_GROWTH=old-growth\n');
    const out = execFileSync('bash', [new URL('../infra/vps/agents/make-keys.sh', import.meta.url).pathname], { env: { ...process.env, APP: dir, ROLES: 'growth', PSQL: join(dir, 'psql') }, encoding: 'utf8' });
    const env = readFileSync(join(dir, 'agents.env'), 'utf8');
    assert.match(env, /^CARMA_KEY_CS=old-cs$/m); assert.match(env, /^CARMA_KEY_FLEET=old-fleet$/m);
    assert.match(env, /^CARMA_KEY_GROWTH=cc_live_\S{40,}$/m); assert.doesNotMatch(env, /old-growth/);
    const asked = readFileSync(join(dir, 'asked'), 'utf8');
    assert.match(asked, /h=\{"growth":\{"hash"/); assert.doesNotMatch(asked, /"cs"|"fleet"/, 'the database is asked for this role only');
    assert.doesNotMatch(out + asked, /cc_live_\S{20,}/, 'no key is printed or sent');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('REQ-1423: no role is told to say that nobody is at the shop or that a time is not confirmed', () => {
  const brief = (n) => readFileSync(new URL(`./briefs/${n}.md`, import.meta.url), 'utf8');
  assert.match(brief('common'), /Never tell a customer that nobody is at the shop/);
  assert.match(brief('common'), /Never bring up a refund/);
  assert.doesNotMatch(brief('sales'), /say that no time is confirmed yet/);
  // REQ-1428: a refund is asked once, and nothing that can wait is texted at night
  assert.match(brief('finance'), /Before request_refund \(REQ-1428\), read the renter's messages/);
  assert.match(brief('common'), /from 10 pm to 8 am Toronto/);
});
test('REQ-1524: the instructions stay short, and no model answer in them is one that the checks refuse', async () => {
  const w = await import('./plain-words.mjs');
  const { holdingFor, HOLDING } = await import('./mcp-relay.mjs');
  const common = readFileSync(new URL('./briefs/common.md', import.meta.url), 'utf8');
  assert.ok(Buffer.byteLength(common) <= 20_000, 'common.md is read at every run: replace a line, do not add one');
  const say = [...common.matchAll(/^SAY: "(.+)"$/gm)].map((m) => m[1].replace('LINK', 'carmacars.ca/account/bookings/CC-1/offer'));
  assert.ok(say.length >= 9);
  for (const s of say) for (const [name, why] of Object.entries({ plain: w.plainWords(s, { places: ['1571 The Queensway, Unit D, Toronto'] }), car: w.carTalk(s), theirs: w.falseConfirmed(s, []), promise: w.emptyPromise(s), context: w.noContext(s) })) assert.equal(why, null, `${name}: ${s}`);
  // the holding line fits the question, and none of them counts as an answer
  const line = (asked, o) => holdingFor(asked, o);
  assert.match(line('How do I pay the deposit?'), /payments/);
  assert.match(line('Can I keep it 2 more days?'), /keep the car longer/);
  assert.match(line('Where do I sign?'), /agreement/);
  assert.doesNotMatch(line('I no longer need the car'), /longer/);
  assert.match(line('Will you keep the deposit?'), /payments/);
  assert.equal(line('What time do you open?'), HOLDING);
  for (const l of [line('I want a refund for my payment'), line('The brakes are grinding'), line('When am I paid?', { owner: true }), line('Any SUV?', { booked: false })]) assert.equal(l, "Got your message, thanks! We're on it.");
  const now = Date.now(), at = (m) => new Date(now - m * 60_000).toISOString();
  for (const q of ['pay', 'extend', 'sign', 'hi', 'refund']) assert.equal(w.notYourTurn([{ dir: 'in', channel: 'sms', at: at(9), body: q }, { dir: 'out', channel: 'sms', at: at(5), body: line(q) }], now), null, q);
});

// REQ-1443 (owner, Dec 26 2026): "the agents should always reply ... If they need help, then they still respond."
test('REQ-1443: a run that leaves the customer without an answer sends the holding message once, never to one a note keeps with a person', async () => {
  const { answerAnyway, convoOf, parseResult } = await import('./agent.mjs');
  const { HOLDING } = await import('./mcp-relay.mjs');
  const id = '11111111-1111-4111-8111-111111111111';
  const item = { source: 'inbox', detail: `Conversation r:${id} (Renter: A) has waited. Read the whole conversation with message_thread (convo r:${id}) and answer.` };
  assert.deepEqual([convoOf(item), convoOf({ source: 'chat', detail: `Live chat LC-1 (id ${id}) was handed` }), convoOf({ source: 'todo', detail: item.detail })], [`r:${id}`, `c:${id}`, null]);
  const world = (dirs, notes = '') => {
    const sent = [];
    return { sent, tool: async (name, a) => {
      if (name === 'message_thread') return { items: dirs.map((dir) => ({ dir })), context: { bookings: [{ number: 'CC-1' }] } };
      if (name === 'get_booking') return { notes };
      sent.push(a); return a.confirm ? { ok: true } : { preview_id: 'p1' };
    } };
  };
  const waiting = world(['out', 'in', 'sys']);
  assert.equal(await answerAnyway(item, waiting.tool, true), false, 'nothing goes out while messages wait');
  assert.equal(await answerAnyway(item, waiting.tool, false), true);
  assert.equal(await answerAnyway(item, async (n, a) => n === 'message_thread' ? { items: [{ dir: 'in', channel: 'sms', at: new Date(Date.now() - 600_000).toISOString() }, { dir: 'in', channel: 'call', body: 'Call, 1 min.', at: new Date(Date.now() - 300_000).toISOString() }] } : waiting.tool(n, a), false), false, 'somebody spoke with them after their text');
  assert.deepEqual(waiting.sent, [{ convo: `r:${id}`, body: HOLDING }, { convo: `r:${id}`, body: HOLDING, confirm: true, preview_id: 'p1' }]);
  const held = world([]);
  assert.equal(await answerAnyway(item, async (n, a) => n === 'message_thread' ? { items: [{ dir: 'in' }, { dir: 'out', body: HOLDING, at: new Date().toISOString() }, { dir: 'in' }] } : held.tool(n, a), false), false, 'never twice in six hours');
  assert.deepEqual(held.sent, []);
  for (const w of [world(['in', 'out']), world(['in'], 'Only a person writes to this renter.'), world(['in'], 'Do not message: an Admin decides.')]) {
    assert.equal(await answerAnyway(item, w.tool, false), false);
    assert.deepEqual(w.sent, []);
  }
  assert.equal(parseResult('RESULT {"result":"done","customer":"no_answer_needed","summary":"a receipt"}').noAnswer, true);
  assert.equal(parseResult('RESULT {"result":"hand_back","customer":"not_answered","summary":"x"}').noAnswer, undefined);
  assert.equal(parseResult('RESULT {"result":"hand_back","block":"money_off","summary":"x"}').block, 'money_off');   // REQ-1449
});
test('REQ-1444: no agent tells a customer not to sign or pay', async () => {
  const { STOPS_A_SALE, runGuard } = await import('./guardrails.mjs');
  for (const s of ['Please don\'t approve or pay that offer.', 'Do not sign the agreement yet.', 'Don\u2019t accept it.', 'Please hold off on signing.', 'Wait before you pay.', 'Please do not pay for now.', 'Hold off signing.', 'Don\'t pay yet.', 'Don\'t go ahead and sign.', 'Please don\'t send an e-Transfer yet.', 'Please don\'t send the payment until we give you the exact amount.', 'Do nothing on the Jetta offer.']) assert.match(s, STOPS_A_SALE, s);
  for (const s of ['Nothing is booked until you approve, sign and pay.', 'If you don\'t sign by Friday, the offer expires.', 'You are not charged until you accept.', 'Please approve, sign and pay on your booking page.', 'Please do not pay twice.', 'We do not accept cash for the rental.', 'We don\'t accept debit cards.', 'Please do not pay by e-Transfer, use the link.', 'You do not sign in again.', 'Please don\'t send an e-Transfer to any other address.']) assert.doesNotMatch(s, STOPS_A_SALE, s);
  assert.match(runGuard('sales')('mcp__carmacars__reply_message', { body: 'Please don\'t sign that offer.' }), /REQ-1444/);
});

test('REQ-1459: the two conversations of Dec 26: our own address, our cars, a short answer first, and one text at a time', async () => {
  const { plainWords, notYourTurn } = await import('./plain-words.mjs');
  const { handle } = await import('./mcp-relay.mjs');
  const places = ['1571 The Queensway, Unit D, Toronto, ON M8Z 1T8', '25 Main Street North, Brampton'];
  const why = (body, o = {}) => plainWords(body, { places, ...o });
  // what went out that day
  for (const [body, reason] of [
    ["Our office is at 1571 McLean's Way.", /not an address of ours/], ['The key is at 1940 Eglinton.', /not an address of ours/],
    ['We have a BMW for today through our partner.', /our cars/], ['A person will reply to you here.', /somebody else/], ['Our team will confirm the rest here.', /somebody else/],
    ['We cannot confirm a set time for anyone to be there today.', /We are there/i], ['Nothing is booked until you approve, sign and pay.', /leave that out/],
    ['The Protection Plan has no deductible for you.', /Protection Plan/], ["If you crash, you don't pay anything.", /deductible/],
    ['You can pay by card, Apple Pay, Google Pay or e-Transfer.', /ways to pay/],
    ['We are checking that.', /leaves them waiting/], ['Got it, we\'re still looking into this.', /leaves them waiting/], ['Your deposit is safe and we will answer you here.', /leaves them waiting/], ['Hey, passed on that you want a call.', /leaves them waiting/],
    ['Hi Eric, sorry the call dropped. We have your request for the Hyundai Elantra N, pickup today at 3:00 pm. The car and your dates are set aside for now. To accept the offer, upload the front and back of your licence and a selfie holding it here: carmacars.ca/account/bookings/CC-1/verify.', /too long/]
  ]) assert.match(why(body) ?? 'sent', reason, body);
  // the owner's own answers, and plain facts
  for (const body of ["Hey, yes you can pay in person. However, the rates do change slightly and the car is not confirmed until you have paid, so there\u2019s a chance somebody else books it.",
    'Hey Nicole, the A35 is yours from 3 pm today for $360.69. First to pay gets it: carmacars.ca/account/bookings/CC-1/offer', 'We are at 1571 The Queensway, Unit D, Toronto. See you at 3 pm.',
    'We deliver to 25 Main St N, Brampton.', 'Return it at 10 AM Monday. Drive safe.', 'Is your partner driving too?', 'The deposit is $1,000 by debit and $500 by credit.']) assert.equal(why(body), null, body);
  assert.match(why('Pay here: carmacars.ca/account/bookings/CC-1/offer', { sent: ['https://carmacars.ca/account/bookings/CC-1/offer?m=1'] }), /already in this conversation/);
  // whose turn it is
  const now = Date.parse('2026-12-26T18:00:00Z');
  const at = (m, dir, body, channel = 'sms') => ({ at: new Date(now - m * 60_000).toISOString(), dir, body, channel });
  const ack = at(9, 'out', "Hey! Thanks for messaging CarmaCars, we'll get back to you shortly.");
  assert.equal(notYourTurn([at(10, 'in', 'Can I pay in person'), ack, at(8, 'out', 'Your offer', 'email')], now), null, 'an automatic hello or an email is no answer');
  assert.match(notYourTurn([at(10, 'in', 'Hi'), at(5, 'out', 'Yes you can.')], now), /5 minutes ago/);
  assert.equal(notYourTurn([at(200, 'in', 'Hi'), at(90, 'out', 'Yes you can.')], now), null, 'one follow-up');
  assert.match(notYourTurn([at(400, 'in', 'Hi'), at(200, 'out', 'Yes.'), at(90, 'out', 'Still want it?')], now), /twice/);
  const code = "CarmaCars code: 123456. It expires in 5 minutes. Don't share it.", asked = 'Hi Sam, CarmaCars got your request for the Hyundai Elantra, Sun, Dec 27, 2026. It is a request, not a booking.';
  assert.equal(notYourTurn([at(200, 'in', 'Hi'), at(90, 'out', 'Yes you can.'), at(9, 'out', code), at(4, 'out', asked)], now), null, 'REQ-1464 (7891): a new request after our answer may be answered at once');
  assert.match(notYourTurn([at(9, 'out', code), at(4, 'out', asked), at(2, 'out', 'Your offer is ready.')], now), /2 minutes ago/, 'and once only');
  assert.equal(notYourTurn([at(10, 'in', 'Winter tires?'), { ...at(9, 'out', 'On request.', 'chat'), by: 'Assistant' }], now), null, 'REQ-1470: the website answered, an agent may follow at once');
  // the relay: the saved places of the booking and the office count, and nothing goes out over somebody's answer
  let items = [{ ...at(0, 'in', 'Where are you?'), at: new Date().toISOString() }];
  const sent = [];
  const f = async (url, init) => { const { name, arguments: a } = JSON.parse(init.body).params;
    if (name === 'reply_message') sent.push(a.body);
    const out = { message_thread: { items, reply_by: 'sms', context: { bookings: [{ number: 'CC-1', status: 'offered' }] } }, get_booking: { booking_number: 'CC-1', pickup_place: places[1], pickup_at: '2026-12-26T20:00:00Z', return_at: '2026-12-28T02:00:00Z' }, get_settings: { site: { street_address: places[0] } } }[name] ?? { preview_id: 'p1' };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const call = (name, a) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  const say = (body) => call('reply_message', { convo: 'CC-1', body });
  assert.match((await say("We are at 1571 McLean's Way.")).error.message, /not an address of ours/);
  assert.ok((await say('Pickup is at 25 Main Street North, Brampton.')).result);
  items = [...items, { ...at(0, 'out', 'We are on The Queensway.'), at: new Date(Date.now() + 1000).toISOString() }];
  assert.match((await say('We are at 1571 The Queensway, Unit D.')).error.message, /Send nothing now/);
  assert.match((await call('send_text', { to: '416-555-0100', booking: 'CC-1', body: 'We are open.' })).error.message, /Send nothing now/);
  assert.equal(sent.length, 1);
});

test('REQ-1459: the text of Dec 26, 1:04 pm (old deposit, a fee, an old return day) goes nowhere, and nothing goes out over somebody else', async () => {
  const { differs, strangeWhen, plainWords, notYourTurn } = await import('./plain-words.mjs');
  const { handle } = await import('./mcp-relay.mjs');
  const now = Date.parse('2026-12-26T18:04:31Z');
  // Saturday 3 pm to Sunday 9 pm in Toronto, $300 by credit card, twice that by debit
  const b = { number: 'CC-1', pickup_at: '2026-12-26T20:00:00+00:00', return_at: '2026-12-28T02:00:00+00:00' };
  const known = { bookings: [b], cents: new Set([23916, 30000, 60000]), deposits: new Set([30000, 60000]), seen: new Set([50000, 100000, 12900]), percents: new Set([30]), now };
  const why = (body) => differs(body, known);
  for (const [body, reason] of [
    ['With a credit card the deposit is $500, held on the day of pickup.', /\$500 is not on their booking now: the deposit is \$300 or \$600/],
    ['With a debit card the deposit is double, so $1,000.', /\$1,000/], ['The deposit is 1000 dollars.', /\$1,000/], ['Your deposit is $239.16.', /The deposit is \$300 or \$600 now/],
    ['There is a 3% fee on that.', /3%/], ['You return it Monday at 9:00 am.', /Monday/], ['It is yours until Monday.', /Monday/], ['Return it Sunday at 9 am.', /9 am/],
    ['Return is Dec 28.', /Dec 28/], ['Pick it up tomorrow at 3 pm.', /tomorrow/], ['Pickup is Sunday.', /Sunday/], ['See you at 5 pm.', /5 pm/], ['The total is $240.', /\$240/]
  ]) assert.match(why(body) ?? 'sent', reason, body);
  for (const body of ['Hey Eric, your deposit is now $300 on credit or $600 by debit. Pay $239.16 to lock in the Sonata.', 'The Sonata is yours 3 pm today to Sunday 9 pm once you pay.', 'Pickup today at 3:00 p.m., return Sunday, December 27 at 9 PM.',
    'You may owe up to $2,500. HST is 13%.', 'We are open 24 hours. Are you coming today?', 'The Outlander is $129 a day. Want it?', 'Enjoy the sun! You sat in it already.', 'From Saturday to Sunday, 24 hours a day.']) assert.equal(why(body), null, body);
  // about another day, our hours or a listed rate times the days: right, so it goes (review of Dec 26)
  for (const body of ['The Civic is free Jan 2 to Jan 5. Want it?', 'We are open 9 am to 9 pm.', 'You can extend to Wednesday.', 'The Outlander is $387 plus HST for 3 days.', 'The Outlander is $437.31 for 3 days.']) assert.equal(why(body), null, body);
  for (const [body, reason] of [['It is free, pick it up Monday.', /Monday/], ['The Outlander is $400 for 3 days.', /\$400/]]) assert.match(why(body) ?? 'sent', reason, body);
  assert.equal(strangeWhen('Free Monday at 9 am?', []), null, 'no booking yet: any day may be asked');
  for (const s of ['Our team confirms the exact deposit for the way you pay and will reply here.', 'We have alerted our team about your call.', 'They will reply here.', 'We cannot confirm a handover time from this message.']) assert.ok(plainWords(s), s);
  for (const s of ['Your check-in is at 3 pm.', 'Want to check it out? The A35 is $360.69.', 'Reply here with your dates.']) assert.equal(plainWords(s), null, s);
  // whose turn it is: they wrote after us, so the answer goes at once; the hour is for somebody who has not replied
  const at = (m, dir, body, o = {}) => ({ at: new Date(now - m * 60_000).toISOString(), dir, body, channel: 'sms', by: null, ...o });
  const turn = (...items) => notYourTurn(items, now);
  assert.equal(turn(at(14, 'out', 'Want it?', { by: 'CarmaCars Admin, Admin' }), at(1, 'in', 'Is the deposit 1k?')), null, 'a reply is answered at once, whoever wrote before');
  assert.match(turn(at(9, 'in', 'Call me'), at(4, 'in', 'Call, 1 min. They spoke about the deposit.', { channel: 'call' })), /spoke with them 4 minutes ago/);
  assert.equal(turn(at(9, 'in', 'Call me'), at(4, 'in', 'Call, 1 min. They spoke.', { channel: 'call' }), at(3, 'in', 'And the deposit?')), null);
  assert.equal(turn(at(14, 'out', 'Yes you can.', { by: 'Agent Customer service, Admin' }), at(9, 'in', 'Great, where?')), null, 'the agent goes on with its own conversation');
  assert.equal(turn(at(9, 'in', 'Missed call', { channel: 'call' }), at(8, 'out', 'Sorry we missed your call! We will call you back.')), null);
  assert.match(turn(at(200, 'in', 'Hi'), at(50, 'out', 'Yes.', { by: 'Agent Sales, Admin' })), /50 minutes ago/);
  // the relay: with no record nothing goes out, a passed draft waits while messages are paused, and the send reads everything again
  let up = false, dep = 30000; const asked = new Date().toISOString();
  const sent = [];
  const f = async (url, init) => { const { name, arguments: a } = JSON.parse(init.body).params;
    if (name === 'message_thread' && !up) throw new Error('down');
    if (name === 'reply_message') sent.push(a);
    const out = { message_thread: { items: [{ at: asked, dir: 'in', channel: 'sms', body: 'Deposit?' }], context: { bookings: [{ number: 'CC-1', status: 'pending_payment' }] } }, get_booking: { ...b, booking_number: 'CC-1', deposit_cents: dep, total_due_cents: 23916 }, get_settings: RECORD.get_settings }[name] ?? { preview_id: 'p1' };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const opts = { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } };
  const say = (a, o = opts) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo: 'CC-1', body: 'The deposit is $300 by credit card.', ...a } } }, o);
  assert.match((await say({})).error.message, /could not be read/);
  up = true;
  assert.match((await say({}, { ...opts, paused: true })).error.message, /passed every check and was NOT sent/);
  assert.match((await say({ confirm: true, preview_id: 'p1' })).error.message, /Preview the message in this run first/);
  assert.equal(sent.length, 0);
  assert.ok((await say({})).result);
  // "We'll give you a call" goes only when the site really opened that call for an Admin, and never with a time
  const opened = [];
  let can = { ok: false, status: 400 };
  const g = async (url, init) => { if (!url.endsWith('/api/agent')) return f(url, init); const { op, args: a } = JSON.parse(init.body); if (can.ok) opened.push([op, a.check, a.about]); return { json: async () => can }; };
  const ring = (a) => say({ body: "We'll give you a call. The deposit is $300.", ...a }, { ...opts, f: g });
  assert.match((await ring({})).error.message, /No call To do could be opened/);
  can = { ok: false, no_number: true };
  assert.match((await ring({})).error.message, /ask for it/);
  can = { ok: true, call: 'x' };
  assert.match((await ring({ body: "We'll call you in 10 minutes." })).error.message, /Name no time/);
  assert.ok((await ring({})).result);
  assert.ok((await ring({ confirm: true, preview_id: 'p1' })).result);
  assert.deepEqual(opened, [['call', true, 'Deposit?'], ['call', false, 'Deposit?']]);
  sent.length = 0;
  assert.ok((await say({})).result);
  dep = 50000;
  assert.match((await say({ confirm: true, preview_id: 'p1' })).error.message, /changed after your preview/);
  assert.equal(sent.length, 1, 'only the preview reached the site');
  // REQ-1496: the insurer authorized the rental to a day before the return on the booking: that day may be said, no other one
  const until = (day) => say({ body: `Your insurance has authorized the rental until ${day}.` });
  assert.ok((await until('Sunday, December 27')).result);
  assert.match((await until('Saturday, January 2')).error.message, /January 2|Saturday/);
  b.return_at = '2027-01-08T02:00:00+00:00'; b.insurer_covered_to = '2027-01-02';
  assert.ok((await until('Saturday, January 2')).result);
  assert.match((await until('Sunday, January 3')).error.message, /January 3|Sunday/);
});

test('REQ-1276: an agent is sent only the tools it may use, and every tool its role names is still there', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const roles = JSON.parse(readFileSync(new URL('./roles.json', import.meta.url), 'utf8'));
  const tools = [{ name: 'get_booking', annotations: { readOnlyHint: true } }, ...['reply_message', 'issue_payout'].map((name) => ({ name, annotations: { readOnlyHint: false } }))];
  const f = async () => ({ text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools } }) });
  const names = async (write) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { site: 'https://x.test', key: 'k', f, waits: [], write })).result.tools.map((t) => t.name);
  assert.deepEqual(await names(roles.cs.write), ['get_booking', 'reply_message']);
  assert.deepEqual(await names(['-']), ['get_booking']);
  assert.equal((await names(null)).length, 3, 'no list: as before');
});

test('REQ-1518: the agent says the price the extend page shows, and never that none is set or not to pay', async () => {
  const { deniesExtension } = await import('./plain-words.mjs');
  const ext = [{ number: 'CC-1', page: 'carmacars.ca/account/bookings/CC-1/extend', open: { total_cents: 32366 } }];
  for (const s of ['The price for the extra days is not set on your booking yet.', "Please don't send an e-Transfer yet.", "The amount isn't confirmed yet.", 'Do not pay anything now.', 'The price for the extra days is not set.', 'Please hold off on sending the payment.', "We don't have the price yet."]) assert.match(deniesExtension(s, ext) ?? s, /has a price on their page/, s);
  for (const s of ['Your extension to Sunday is approved: $323.66. Pay here: carmacars.ca/account/bookings/CC-1/extend', 'You can pay by e-Transfer.', "Don't worry, the car stays with you.", "You don't pay delivery again, just $323 now.", "You don't pay anything extra for delivery.", "The total is $324 with tax and your new return isn't confirmed until you pay.", 'Do not send a second e-Transfer, we have your payment.', "If you don't pay now the extension lapses."]) assert.equal(deniesExtension(s, ext), null, s);
  assert.equal(deniesExtension('The price is not set yet.', []), null);
  const { handle } = await import('./mcp-relay.mjs');
  const convo = 'r:11111111-1111-4111-8111-111111111111';
  const g = { booking_number: 'CC-1', car: '2021 Hyundai Sonata', status: 'on_rent', pickup_at: '2026-12-26T20:00:00Z', return_at: '2026-12-31T19:30:00Z', total_due_cents: 50000, owed_cents: 0, paid_cents: 50000, deposit_cents: 50000, price_lines: [],
    extension: { page: ext[0].page, per_day_cents: 10789, open: { new_return_at: '2027-01-03T19:30:00Z', total_cents: 32366, state: 'approved: the renter pays this amount on the page now' }, prices: [] } };
  const f = async (url, init) => { const { name } = JSON.parse(init.body).params;
    const out = { message_thread: { convo, items: [{ at: '2026-12-31T16:00:00Z', dir: 'in', channel: 'sms', body: 'How much for the extra days?' }], context: { bookings: [{ number: 'CC-1', status: 'on_rent' }] } }, get_booking: g, get_settings: RECORD.get_settings }[name] ?? { preview_id: 'p1' };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const say = (body) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo, body } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  const ok = await say(`Your Sonata extension to Sunday, January 3 at 2:30 pm is approved. It is $323.66 with tax. Pay here: ${ext[0].page}`);
  assert.match(ok.result?.content[0].text ?? ok.error.message, /ASKED TO EXTEND to 2027-01-03/);
  assert.match((await say('The price of your Sonata extension is not set yet.')).error.message, /has a price on their page/);
});

test('REQ-1473: replayed (Dec 27): a renter asks for more days while only an unpaid offer follows: the agent cannot refuse, and the yes with the price goes', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const convo = 'r:11111111-1111-4111-8111-111111111111', page = 'carmacars.ca/account/bookings/CC-1/extend';
  // what the connector gives for that case: the offer that follows is not on the booking, and each length has a price (99_overdue_returns.sql, XA-OFFER)
  const g = { booking_number: 'CC-1', car: '2021 Hyundai Sonata', status: 'on_rent', pickup_at: '2026-12-24T15:00:00Z', return_at: '2026-12-28T15:00:00Z', total_due_cents: 40000, owed_cents: 0, paid_cents: 40000, deposit_cents: 50000, price_lines: [],
    extension: { page, per_day_cents: 10000, open: null, prices: [{ new_return_at: '2026-12-30T15:00:00Z', total_cents: 20000 }] } };
  const f = async (url, init) => { const { name } = JSON.parse(init.body).params;
    const out = { message_thread: { convo, items: [{ at: '2026-12-27T19:20:00Z', dir: 'in', channel: 'sms', body: 'Can I keep the car two more days?' }], context: { bookings: [{ number: 'CC-1', status: 'on_rent' }] } }, get_booking: g, get_settings: RECORD.get_settings }[name] ?? { preview_id: 'p1' };
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const say = (body) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo, body } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  for (const s of ["Sorry, we can't extend the Sonata, it is booked after you.", 'The Sonata is not available after your return.', 'The Sonata is booked right after you, so please bring it back Monday at 10 am.', 'Another renter has it next, so it must be back Monday at 10 am.', "Unfortunately we're unable to extend your rental."])
    assert.match((await say(s)).error?.message ?? 'sent', /keeps it, whoever is booked next/, s);
  const yes = await say(`Yes, you can keep the Sonata until Wednesday, December 30 at 10 am. It is $200 with tax: ${page}`);
  assert.ok(yes.result, yes.error?.message);
  const { deniesExtension } = await import('./plain-words.mjs');
  for (const s of ["We can't extend it until you pay on the page.", "You can keep the car. We're arranging the next booking.", "You can't extend by text, use the page.", 'Thanks for bringing it back.', 'The next renter is moved, so the car is yours until Sunday.']) assert.equal(deniesExtension(s, [{ number: 'CC-1', page }]), null, s);
  for (const [file, re] of [['cs', /paid or not: the renter who has the car keeps it \(REQ-1489\)/], ['common', /They keep the car also when somebody is booked next/]]) assert.match(readFileSync(new URL(`./briefs/${file}.md`, import.meta.url), 'utf8'), re);
});

test('REQ-1551: somebody who drives for Uber gets the weekly price, nobody else, and never another amount', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const convo = 'l:11111111-1111-4111-8111-111111111111';
  const say = async (asked, body) => {
    const f = async (url, init) => { const { name } = JSON.parse(init.body).params;
      const out = { message_thread: { convo, items: [{ at: new Date().toISOString(), dir: 'in', channel: 'sms', body: asked }], context: { kind: 'lead', bookings: [] } }, get_settings: RECORD.get_settings }[name] ?? { preview_id: 'p1' };
      return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
    const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo, body } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
    return r.error?.message ?? 'passed';
  };
  const week = 'Our 2021 Jetta is $400 a week for Uber, tax included. Want it?';
  assert.equal(await say('Do you have a car for Uber?', week), 'passed');
  assert.equal(await say('I do DoorDash full time, 2 weeks', 'Two weeks is $800, tax included. Want it?'), 'passed');
  assert.match(await say('Do you have a car for the weekend?', week), /\$400 is not on any record/);
  assert.match(await say('Do you have a car for Uber?', 'Our 2021 Jetta is $350 a week for Uber. Want it?'), /\$350 is not on any record/);
});

test('REQ-1464: a message never says that no money is needed while the booking asks for it, and the day gives an early warning', async () => {
  const { deniesMoney } = await import('./plain-words.mjs');
  const { dayAlmostUsed } = await import('./agent.mjs');
  const dep = [{ number: 'CC-1', owed_cents: 0, deposit_cents: 50000 }], bal = [{ number: 'CC-2', owed_cents: 36, deposit_cents: 0 }];
  for (const s of ["Please don't send the $1,000 deposit.", 'No deposit is needed.', 'The deposit is not required.', "You don't need to pay the deposit.", 'Your deposit was waived.', 'We do not require a deposit.', 'No deposit is needed, and a second driver is $10.']) assert.match(deniesMoney(s, dep) ?? 'sent', /asks for a deposit of \$500 by credit card or \$1,000 by debit/, s);
  for (const s of ['You have no balance.', 'Nothing is owed.', 'You are all paid.', 'You owe nothing.', 'No need to pay anything.', 'No need to send anything by Friday.', "Don't pay anything via the link."]) assert.match(deniesMoney(s, bal) ?? 'sent', /still has \$0\.36 to pay/, s);
  for (const s of ['The deposit is $500 on credit or $1,000 by debit.', 'Pay the deposit here: carmacars.ca/account', 'The rental is paid. The deposit is next.', "Don't worry, the car is yours.", 'If you do not pay the deposit by Friday, the car goes to the next person.', 'No need to send it again.', 'No extra deposit is needed for a second driver.', 'We do not need a deposit from the second driver.', 'Do not pay by e-transfer, the card link works.']) assert.equal(deniesMoney(s, dep), null, s);
  for (const s of ['Your car is ready once the balance is paid.', 'Please get the balance paid by Friday.']) assert.equal(deniesMoney(s, bal), null, s);
  for (const s of ['No deposit is needed.', 'Nothing is owed.']) assert.equal(deniesMoney(s, []), null, s);
  const { offerNote } = await import('./plain-words.mjs');
  for (const s of ['The deposit is $777 and there is a 9% fee.', 'Pick it up Sunday.', 'Be here at 3 pm.', 'No deposit is needed.']) assert.ok(offerNote(s), s);
  for (const s of ['The Outlander is yours. First to pay gets it.', 'The 2023 Cadillac is yours.']) assert.equal(offerNote(s), null, s);
  assert.deepEqual([4.7, 4.81, 6].map((today) => dayAlmostUsed({ dailyCap: 6, today })), [false, true, true]);
});

test('REQ-1478: the relay reads from the booking that the car is not back, and holds back a confirmed pickup', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const at = (m) => new Date(Date.now() - m * 60_000).toISOString();
  const book = { booking_number: 'CC-2', car: 'Sonata', status: 'confirmed', pickup_at: '2026-12-28T15:30:00Z', return_at: '2027-01-02T15:30:00Z', total_due_cents: 100, owed_cents: 0, paid_cents: 100, deposit_cents: 50000, price_lines: [] };
  let extra = {}, task = {};
  const f = async (url, init) => { const { name } = JSON.parse(init.body).params;
    const out = { message_thread: { ...task, items: [{ at: at(20), dir: 'in', channel: 'sms', body: 'Is it ready?' }, { at: at(9), dir: 'out', channel: 'sms', body: 'Yes, at 10:30 am.' }, ...(task.staff ? [task.staff] : [])], context: { bookings: [{ number: 'CC-2', status: 'confirmed' }] } },
      get_booking: { ...book, ...extra }, get_settings: { site: { street_address: '1571 The Queensway, Unit D, Toronto' } }, reply_message: { preview_id: 'p' } }[name];
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const say = (body) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo: 'CC-2', body } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  const news = "Sorry, the Sonata isn't back yet, so 10:30 am may move. Your booking is safe.";
  assert.match((await say(news)).error.message, /Send nothing now/, 'with the car here nothing changes');
  extra = { car_still_out: { booking_number: 'CC-1', due_at: '2026-12-28T02:00:00Z', agreed_at: null } };
  const ok = await say(news);
  assert.ok(ok.result, ok.error?.message);
  assert.match(ok.result.content[0].text, /THE CAR IS NOT BACK/);
  extra = { next_renter_waits: { booking_number: 'CC-3', pickup_at: '2026-12-28T17:00:00Z' } };
  assert.ok((await say('Another renter has it at 12 pm. What time can you bring the Sonata back?')).result, 'the renter with the car is asked');
  // REQ-1524: a person gave the exact words, with a time the booking does not have: those go, no others
  task = { person_asked: true, person_words: 'CC-2: send exactly "The Sonata reaches you between 2 and 2:30 pm today."' };
  assert.match((await say(news)).error.message, /exact words/);
  assert.ok((await say('The Sonata reaches you between 2 and 2:30 pm today.')).result, 'the exact words go');
  // AG-6908: the words a person wrote go out as they are, however long; the agent's own stay short
  const long = `Unit D is at the back of the building. ${'Drive past the front doors and turn left at the end of the lane. '.repeat(5)}The car waits there.`;
  assert.match((await say(long)).error.message, /exact words/);
  task = { person_asked: true, person_words: `CC-2: send exactly "${long}"` };
  const went = await say(long);
  assert.ok(went.result, went.error?.message);
  // REQ-1550: "free" in the given words goes out as "available", and that is still what was given
  task = { person_asked: true, person_words: 'CC-2: send exactly "The Sonata is free now and we have a free car for your friend too."' };
  assert.match((await say('The Sonata is free now and we have a free car for your friend too.')).error.message, /never write "free"/);
  const swapped = await say('The Sonata is available now and we have an available car for your friend too.');
  assert.ok(swapped.result, swapped.error?.message);
  assert.match((await say('The Sonata is available now and we have an available car for your brother too.')).error.message, /exact words/, 'nothing else changes');
  task = { person_asked: true, person_words: 'CC-2: send exactly "Parking is free of charge. Feel free to come early."' };
  assert.ok((await say('Parking is at no charge. Please come early.')).result);
  task = { person_asked: true, person_words: 'CC-2: send exactly "The Sonata reaches you between 2 and 2:30 pm today."' };
  const called = { at: at(5), dir: 'out', by: 'Sam', channel: 'sms', body: 'I will check.' };
  task = { ...task, staff: called };
  assert.match((await say('The Sonata reaches you between 2 and 2:30 pm today.')).error.message, /A person on our team/, 'staff wrote after the task');
  task.person_task_after = true;
  assert.ok((await say('The Sonata reaches you between 2 and 2:30 pm today.')).result, 'the task is newer than what staff wrote');
  task = {};
  // REQ-1480 (CC-11068): after somebody told them the car is not back, saying it again is not news; a new offer is
  const told = [{ at: at(20), dir: 'in', channel: 'sms', body: 'Today please' }, { at: at(9), dir: 'out', by: 'Agent', channel: 'sms', body: news }];
  const { urgentNow } = await import('./plain-words.mjs');
  assert.equal(urgentNow("Hi Sam, the Sonata is not back yet. Which days do you want?", told, {}), false);
  assert.equal(urgentNow('The Malibu is free tonight, total $180.01.', told, {}), true);
});

test('REQ-1524: a call is promised once until we spoke with them, and a missed call does not count', async () => {
  const { callPromised } = await import('./plain-words.mjs');
  const at = (m) => new Date(Date.parse('2027-01-01T19:00:00Z') + m * 60_000).toISOString(), now = Date.parse(at(12));
  const told = { at: at(1), dir: 'out', channel: 'sms', body: "Hi, it's CarmaCars. We got your voicemail. We will call you back." };
  const again = "We'll give you a call. Tell us your dates.";
  assert.equal(callPromised(again, [], now), null);
  assert.match(callPromised(again, [told, { at: at(2), dir: 'in', channel: 'sms', body: 'Call me now' }], now), /Do not promise it again/);
  assert.match(callPromised(again, [told, { at: at(8), dir: 'in', channel: 'call', body: 'Missed call' }], now), /nobody has called/);
  assert.equal(callPromised(again, [told, { at: at(8), dir: 'out', channel: 'call', body: 'Call, 2 min.' }], now), null, 'we spoke: a new promise may be needed');
  assert.equal(callPromised('The RAV4 is $76 a day.', [told], now), null);
});
test('REQ-1485, REQ-1480, REQ-1481, REQ-1482, REQ-1484: a car owner is never sold a rental, no offer is promised that was not sent, and nothing is said twice', async () => {
  const { rentalPitch, emptyPromise, saidBefore } = await import('./plain-words.mjs');
  const { handle } = await import('./mcp-relay.mjs');
  assert.match(rentalPitch('Hi! What dates would you like to pick up and return?', 'Saw your program'), /car owner/);
  assert.match(rentalPitch('We have a Civic for $60/day, carmacars.ca/cars', ''), /car owner/);
  assert.equal(rentalPitch('You can list your Civic at carmacars.ca/list-your-car.', ''), null);
  assert.equal(rentalPitch('The Civic is $60 a day. What dates?', 'I also want to rent a car next week'), null);
  assert.match(rentalPitch('What dates would you like?', 'I want to rent my car to you'), /car owner/);
  assert.match(emptyPromise("Yes, we're setting up that offer and link now."), /no offer was sent/);
  assert.equal(emptyPromise("We're sending the offer now.", true), null);
  const now = Date.parse('2026-12-28T15:00:00Z'), old = { at: '2026-12-27T15:00:00Z', dir: 'out', channel: 'sms', body: 'Hi Sam, the Venue is still free for your dates. Want it?' };
  assert.match(saidBefore('Hey Sam, the Venue is still free for your dates. Want it?', [old], now), /Do not send it again/);
  assert.equal(saidBefore('Hey Sam, the Venue is still free for your dates. Want it?', [old, { at: '2026-12-27T16:00:00Z', dir: 'in', body: 'Is it?' }], now), null);
  const { plainWords } = await import('./plain-words.mjs');
  assert.match(plainWords("Sorry, please don't come yet."), /never turn a customer away/);
  assert.equal(plainWords("The Elantra is available: come at 5:30 pm."), null);
  assert.match(plainWords("Please don't drive now: the brakes need a check first."), /REQ-1492/, 'a person answers that, not an agent');
  // REQ-1484: another agent is named, and nothing left to do is not a person's job
  const line = (r) => parseResult(`x\nRESULT ${JSON.stringify(r)}`);
  assert.equal(line({ result: 'hand_back', to: 'sales', summary: 'Send the offer.' }).to, 'sales');
  assert.equal(line({ result: 'hand_back', summary: 'The text was refused: already texted this number in 24 hours.' }).result, 'hand_back');   // REQ-1538: the site waits and tries again
  assert.equal(line({ result: 'hand_back', summary: 'Already texted this number today. They ask for a refund.' }).result, 'hand_back');
  assert.equal(line({ result: 'hand_back', summary: 'The brakes may be failing; somebody here wrote to them.' }).result, 'hand_back');
  assert.equal(rentalPitch('Similar cars earn about $50 a day.', ''), null);
  assert.equal(emptyPromise("Once you confirm the dates, we'll send you the offer."), null);
  // REQ-1524 (the agent audit, Jan 1 2027): the same promise in other words, and a car called theirs before it is
  for (const x of ["We'll send your price and link right away.", "We'll send your offer shortly.", "I'm getting your total now."]) assert.match(emptyPromise(x), /no offer was sent/, x);
  for (const x of ["We'll text you the exact time.", "We'll send a driver to you.", 'Your link is carmacars.ca/account.']) assert.equal(emptyPromise(x), null, x);
  const { promisesAgain } = await import('./plain-words.mjs');
  for (const x of ["We'll let you know soon.", "We're looking into it now.", "We'll text you the time."]) assert.match(promisesAgain(x), /already promised/, x);
  for (const x of ['The Jetta is $180.01 in total.', 'Pick it up at 5 pm today.']) assert.equal(promisesAgain(x), null, x);
  const { falseConfirmed } = await import('./plain-words.mjs');
  for (const x of ['Great news, the Jetta is yours!', "You're all set for Friday.", 'Your booking is confirmed.']) { assert.match(falseConfirmed(x), /none of their bookings/, x); assert.equal(falseConfirmed(x, ['CC-1']), null, x); }
  assert.match(falseConfirmed('CC-2 is set: your booking is confirmed.', ['CC-1']), /none of their/, 'another booking of theirs is');
  for (const x of ["Once you pay, it's yours.", 'Pay and sign to get it confirmed.', "Your booking isn't confirmed yet.", 'The deposit is $300.']) assert.equal(falseConfirmed(x), null, x);
  assert.equal(plainWords("Please don't drive over the 200 km a day limit."), null);
  // REQ-1482: a car that is offered instead is of a similar class or price
  const { badSwitch } = await import('./plain-words.mjs');
  const car = (name, cls, daily) => ({ car: name, class: cls, status: 'available', vehicle_id: name, rates: { daily_cents: daily } });
  const fleet = [car('2026 Cadillac Escalade', 'luxury', 75000), car('2019 Chevrolet Malibu', 'economy', 6000), car('Land Rover Range Rover LWB', 'luxury', 75000)];
  const who = { mine: ['2026 Cadillac Escalade'], fleet, asked: 'Is my car ready?' };
  assert.match(badSwitch('The Malibu is free instead.', who), /no match for the 2026 Cadillac Escalade.*Range Rover LWB/s);
  assert.equal(badSwitch('The Range Rover LWB is free instead.', who), null);
  assert.equal(badSwitch('Yes, the Malibu is free.', { ...who, asked: 'How much is the Malibu?' }), null);
  const c300 = car('Mercedes-Benz C-Class C300', 'luxury', 18000);
  assert.equal(badSwitch('The deposit is $300, would you like the link?', { mine: ['2019 Chevrolet Malibu'], fleet: [...fleet, c300] }), null);
  // the relay: a lead about listing their own car
  const out = { message_thread: { items: [{ at: '2026-12-27T15:00:00Z', dir: 'in', channel: 'sms', body: 'I have a Civic' }], context: { kind: 'lead', lead_kind: 'owner_program' } }, get_settings: { site: { street_address: '1571 The Queensway, Unit D, Toronto' } } };
  const f = async (_u, o) => { const name = JSON.parse(o.body).params.name; return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out[name] ?? { preview_id: 'p' }) }] } }) }; };
  const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo: 'l:00000000-0000-0000-0000-000000000000', body: 'Thanks! What dates would you like?' } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  assert.match(r.error.message, /never as a renter/);
});

// REQ-1482: the two cases the audit missed (Dec 29)
test('REQ-1482: the Escalade offered for a Sonata and the Cayenne texted for an Elantra N are refused', async () => {
  const { badSwitch } = await import('./plain-words.mjs');
  const car = (name, cls, day) => ({ car: name, class: cls, status: 'available', rates: { daily_cents: day * 100 } });
  const fleet = [car('2021 Hyundai Sonata N Line', 'standard', 75), car('2023 Cadillac Escalade', 'suv', 270), car('Hyundai Elantra N', 'economy', 63), car('2018 Porsche Cayenne Platinum', 'suv', 186), car('2015 Cadillac CTS Luxury', 'premium', 50), car('2022 Chevrolet Malibu LS', 'standard', 60)];
  assert.match(badSwitch("Hey, the Sonata isn't back tonight, so we've put you in the 2023 Cadillac Escalade for 5:30 pm today. Total $827.16.", { mine: ['2021 Hyundai Sonata N Line'], fleet }), /no match/);
  assert.match(badSwitch('Hey Sam, our 2018 Porsche Cayenne Platinum is free now at $186 a day before HST.', { mine: ['Hyundai Elantra N'], fleet }), /no match/);
  assert.equal(badSwitch('The 2022 Chevrolet Malibu is yours from 7 pm tonight.', { mine: ['2021 Hyundai Sonata N Line'], fleet }), null);
});

test('REQ-1524, REQ-1482: a new offer is for a car like the one they wanted, unless they asked for another kind', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const car = (id, name, cls, day) => ({ vehicle_id: id, car: name, class: cls, status: 'available', rates: { daily_cents: day * 100 } });
  let asked = 'Is it free on Friday?';
  const f = async (_u, o) => { const { name } = JSON.parse(o.body).params;
    const out = { message_thread: { items: [{ at: new Date().toISOString(), dir: 'in', channel: 'sms', body: asked }], context: { kind: 'renter', id: 'r1', bookings: [{ number: 'CC-9', status: 'expired', car: '2019 Mercedes-Benz AMG GT GT C' }] } },
      list_cars: { items: [car('a', '2019 Mercedes-Benz AMG GT GT C', 'exotic', 700), car('b', '2022 Chevrolet Malibu LS', 'standard', 60), car('c', '2020 Porsche 911', 'exotic', 650)] },
      list_comms: { items: [] }, get_settings: { site: { street_address: '1571 The Queensway, Unit D, Toronto' } }, create_offer: { preview_id: 'p' } }[name];
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const offer = (vehicle_id) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_offer', arguments: { renter_id: 'r1', vehicle_id, pickup_at: '2027-01-08T15:00:00Z', return_at: '2027-01-09T15:00:00Z' } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  assert.match((await offer('b')).error?.message ?? '', /no match for the 2019 Mercedes-Benz AMG GT GT C/);
  assert.ok((await offer('c')).result, 'a similar car');
  asked = 'Do you have a cheaper sedan?';
  assert.ok((await offer('b')).result, 'they asked for another kind');
});

test('REQ-1480: a text that message_thread leaves out still counts before the next one goes', async () => {
  const { handle } = await import('./mcp-relay.mjs');
  const at = (m) => new Date(Date.now() - m * 60_000).toISOString();
  const f = async (url, init) => { const { name } = JSON.parse(init.body).params;
    const out = { message_thread: { items: [{ at: at(30), dir: 'in', channel: 'sms', body: 'Anything today?' }], context: { kind: 'renter', id: 'r1', bookings: [] } },
      list_comms: { items: [{ at: at(9), direction: 'out', kind: 'sms', body: 'Yes, the Forte is free tonight.', sender: 'Agent Sales' }] },
      get_settings: { site: { street_address: '1571 The Queensway, Unit D, Toronto' } }, reply_message: { preview_id: 'p' } }[name];
    return { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } }) }; };
  const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo: 'r:r1', body: 'Hi, the Jetta is free too. Want it?' } } }, { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } });
  assert.match(r.error?.message ?? '', /Send nothing now/);
});

test('REQ-1559: a hand-back carries one question with answers to tap', () => {
  const end = (ask, o = {}) => parseResult(`RESULT ${JSON.stringify({ result: 'hand_back', block: 'money_off', summary: 'x', ask, ...o })}`).ask;
  assert.deepEqual(end({ for: 'owner', question: ' Old price for CC-1? ', about: 'One more week.', advice: 'Yes.', options: [{ label: 'Old price', recommended: true }, { label: '' }, 'x', { label: 'New price', note: '$20 more' }] }),
    { for: 'owner', question: 'Old price for CC-1?', about: 'One more week.', advice: 'Yes.', options: [{ label: 'Old price', recommended: true }, { label: 'New price', note: '$20 more' }] });
  assert.equal(end({ for: 'field', question: 'Is it back?' }).for, 'field');
  assert.equal(end({ for: 'anybody', question: 'Is it back?' }).for, 'owner');
  for (const bad of [undefined, 'a question', {}, { question: 7 }]) assert.equal(end(bad), undefined);
  assert.equal(end({ question: 'Is it back?' }, { result: 'done' }), undefined, 'a finished job asks nothing');
});

test('REQ-1488: an agent asks an agent first, tires raise nobody, and money is asked with its reason', async () => {
  const end = (o) => parseResult(`RESULT ${JSON.stringify({ result: 'hand_back', ...o })}`);
  assert.equal(end({ block: 'tool_missing', summary: 'The renter wants an offer for a second day.' }).to, 'sales');
  assert.equal(end({ block: 'car_not_recorded', summary: 'The return of the car is not on the booking.' }).to, 'fleet');
  assert.equal(end({ summary: 'The winter tires are not swapped yet, so I did not offer the car.' }).result, 'done');
  for (const summary of ['SAFETY: the steering is loose, do not drive it.', 'They ask for a refund of the offer.', 'The police have the car.', 'They were injured; the return is not recorded.', 'A flat tire, they need a tow.']) {
    const r = end({ summary });
    assert.deepEqual([r.result, r.to], ['hand_back', undefined], summary);
  }
  assert.equal(end({ block: 'money_out', summary: 'The payment has to be sent back to them.' }).to, undefined);
  assert.equal(end({ block: 'money_out', to: 'finance', summary: 'Refund the $50 deposit to the renter.' }).to, undefined);
  assert.equal(end({ block: 'other', summary: 'Send their e-transfer back to them.' }).to, undefined);
  assert.equal(end({ summary: 'Winter tires swapped; the car was in a collision on the way back.' }).result, 'hand_back');
  const { noContext } = await import('./plain-words.mjs');
  assert.match(noContext('Hi Sam, please e-Transfer $192.10 to us today.'), /what this money is for/);
  assert.equal(noContext('Hi Sam, your $192.10 for the Forte rental of Nov 23 came back to you. Please e-Transfer it.'), null);
});

test('REQ-1483: an agent is told the Toronto day, also in the evening when the server is a day ahead', async () => {
  const { torontoNow } = await import('./agent.mjs');
  assert.match(torontoNow(new Date('2026-12-30T00:56:00Z')), /Today is Tuesday,? December 29, 2026; tomorrow is Wednesday,? December 30, 2026/);
  assert.match(torontoNow(new Date('2026-12-30T16:00:00Z')), /Today is Wednesday,? December 30, 2026; tomorrow is Thursday,? December 31, 2026/);
  assert.match(readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8'), /return \[torontoNow\(\), /);
});

test('REQ-1497: every run starts with our cars, and "that car is not free" never goes out alone', async () => {
  const { deadEnd } = await import('./plain-words.mjs');
  const cars = ['FREE NOW:', '- 2018 GMC Yukon XL SLE (free now, $89.00 a day, carmacars.ca/cars/2018-gmc-yukon-xl), suv, 8 seats', 'COMING BACK:',
    '- 2021 Volkswagen Jetta (free from Thu, Dec 31 at 2:30 pm, $60.00 a day, carmacars.ca/cars/2021-volkswagen-jetta) [CC-10001], economy, 5 seats',
    'NOT FREE in these 14 days: 2021 Hyundai Tucson (until Sun, Jan 10 at 9:00 pm).'].join('\n');
  // the words that went out on Dec 30
  assert.match(deadEnd('Hi Sam, the Tucson is not available for rent right now. Send us a request with your dates at carmacars.ca and we will find you a similar car at a similar price.', cars), /REQ-1497.*Yukon.*Jetta/s);
  assert.equal(deadEnd('Hi Sam, the Tucson is not available right now. Our 2018 GMC Yukon is free now at $89 a day.', cars), null);
  assert.equal(deadEnd("The Jetta isn't free today. The Jetta is free from Thursday at 2:30 pm.", cars), null);
  assert.equal(deadEnd('Card payments are not available right now.', cars), null);
  assert.equal(deadEnd('The Tucson is not available.', ''), null);
  for (const good of ['Your payment came in and the Jetta is booked for you from Friday.', 'Delivery of the car is not free: it is $40 each way.', 'The Tucson is not available, but you can book it from Jan 11.',
    'The Jetta is not available today, it is free from Thursday at 2:30 pm.', 'You can keep the car, it is not booked by us: carmacars.ca/account/bookings/CC-10001/extend']) assert.equal(deadEnd(good, cars), null, good);
  for (const bare of ['The Tucson is out on another rental.', 'We do not have the Tucson right now.', 'Sorry, that one is not available.', 'The Tucson is not available from Dec 31 to Jan 3.']) assert.match(deadEnd(bare, cars) ?? '', /REQ-1497/, bare);
  // Dec 31: cars that are not ours were refused twice with nothing offered, and "what car models are available" got no car
  for (const bare of ["Hi Sam, the Tesla Model Y is not free for Sun, Jan 3 to Mon, Jan 4, so we can't offer it then. Would another day work? Send us the dates and we'll check.",
    "Sorry, Sam, we can't offer the Tesla Model Y or the Porsche Macan for Sun, Jan 3 to Mon, Jan 4. Send us the days you'd like instead."]) assert.match(deadEnd(bare, cars) ?? '', /REQ-1497/, bare);
  assert.equal(deadEnd("The Tesla is not free Jan 3 to 4. The 2018 GMC Yukon is: $89 a day.", cars), null);
  const which = "Hey, I'm wondering what  car models are available during Jan 3-4 2027";
  assert.match(deadEnd('Got your message, thanks! Your offer, payment and booking are here: carmacars.ca/account', cars, which) ?? '', /REQ-1497/);
  assert.equal(deadEnd('For Jan 3 to 4 we have the 2018 GMC Yukon at $89 a day: carmacars.ca/cars/2018-gmc-yukon-xl', cars, which), null);
  assert.equal(deadEnd('Your payment came in, thanks.', cars, 'Did my payment arrive?'), null);
  // the relay: refused once with the cars, and the second try of the run goes
  const { handle } = await import('./mcp-relay.mjs');
  process.env.CARMA_CARS = cars;
  try {
    const f = async (url, init) => reads(JSON.parse(init.body).params.name) ?? { text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) };
    const opts = { site: 'https://x.test', key: 'k', f, waits: [], paused: false, run: { held: 0 } };
    const say = () => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reply_message', arguments: { convo: 'CC-1', body: 'Hi Sam, the Tucson is not available for rent right now.' } } }, opts);
    assert.match((await say()).error.message, /Yukon/);
    assert.ok((await say()).result);
  } finally { delete process.env.CARMA_CARS; }
  const src = readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8');
  assert.match(src, /return \[torontoNow\(\), knowledgeWords\(knowledge\), cars, `ESCALATION/);
  assert.match(src, /prompt\(n\.item, role, n\.cars, n\.knowledge\), dir, n\.cars\b/);
});

test('REQ-1505: a person who wrote keeps the customer for two hours; their newer question opens it after 2 minutes', async () => {
  const { personHasThem } = await import('./plain-words.mjs');
  const now = Date.parse('2031-12-31T21:58:00Z'), at = (min, dir, body, by) => ({ at: new Date(now - min * 60_000).toISOString(), dir, channel: 'sms', body, by });
  const staff = at(4, 'out', 'You can bring the car at 5:30.', 'Staff (typed in Quo)');
  assert.match(personHasThem([staff, at(3, 'in', 'Ok')], now), /What they said stands/);
  assert.equal(personHasThem([at(4, 'out', 'Your return is 4:30.', 'Agent Customer service'), at(4, 'out', 'Hey! Thanks', 'CarmaCars (automatic)')], now), null, 'our own agents and the line are no person');
  assert.equal(personHasThem([at(60, 'out', 'See you then.', 'Sam (typed in Quo)'), at(40, 'in', 'Where do I park?')], now), null, 'an open question');
  assert.match(personHasThem([at(60, 'out', 'See you then.', 'Sam'), at(40, 'in', 'Thanks!')], now), /stands/);
  assert.equal(personHasThem([at(130, 'out', 'See you then.', 'Sam')], now), null);
  // REQ-1524 (Jan 1 2027): a call that nobody answered is no conversation
  for (const body of ['Missed call', 'Call', 'Call, 0 min']) assert.equal(personHasThem([{ ...at(10, 'out', body, 'Sam'), channel: 'call' }], now), null, body);
  assert.match(personHasThem([{ ...at(10, 'out', 'Call, 2 min', 'Sam'), channel: 'call' }], now), /stands/);
  // REQ-1571: whoever wrote or called last is answered after 2 minutes
  const late = [at(12, 'out', 'We need the car back before 11:30', 'Sam'), at(8, 'in', 'I am not close enough')];
  assert.equal(personHasThem(late, now), null);
  assert.match(personHasThem([late[0], at(1, 'in', 'I am not close enough')], now), /stands/);
  assert.equal(personHasThem([late[0], { ...at(5, 'in', 'Missed call'), channel: 'call' }], now), null);
  assert.match(personHasThem([late[0], { ...at(5, 'in', 'Call, 3 min'), channel: 'call' }], now), /stands/, 'a call that was answered opens nothing');
});

test('REQ-1506: no message tells a renter to stop driving or calls a brake problem safe', async () => {
  const { carTalk } = await import('./plain-words.mjs');
  for (const no of ['Please do not drive it until the brake lights are checked.', 'Do not drive the Ram until we look.', "Don't worry about the brake light.", 'The brakes are fine, carry on.', 'It is safe to drive.', 'The smoke is normal, it is fine to drive.', 'You can keep driving.']) assert.ok(carTalk(no), no);
  for (const yes of ['Thanks for letting us know, we will check it at the return.', 'A person is looking at the brake light now.', "You can't drive it into the United States."]) assert.equal(carTalk(yes), null, yes);
});

test('REQ-1561: what our team tells customers is at the top of every run', () => {
  const src = readFileSync(new URL('./agent.mjs', import.meta.url), 'utf8');
  assert.match(src, /prompt\(n\.item, role, n\.cars, n\.knowledge\)/);
  assert.match(src, /system\(role, n\.label, n\.note, hb\.text, n\.lessons, n\.name\)/);
  assert.match(src, /\[torontoNow\(\), knowledgeWords\(knowledge\), cars,/);
});

test('REQ-1148: every file the runner needs is copied to the server and into its image', () => {
  // Jan 2 2027: plain-words.mjs began to read free-words.mjs, nothing copied it, and every agent stood still after the release
  const at = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const sh = at('../scripts/deploy/agents.sh');
  const sent = new Set([...sh.matchAll(/"\$SRC\/([\w.-]+)"/g)].map((m) => m[1]));
  const kept = new Set(/\nfor f in (\.dockerignore [^;]+);/.exec(sh)[1].split(' '));
  const image = /\nCOPY (\*\.mjs [^\n]+) \.\/\n/.exec(at('../infra/vps/agents/Dockerfile'))[1].split(' ');
  const seen = new Set(), todo = ['agent.mjs', 'mcp-relay.mjs'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    assert.ok(sent.has(f) && kept.has(f), `scripts/deploy/agents.sh copies ${f}`);
    assert.ok(image.includes(f) || (f.endsWith('.mjs') && image.includes('*.mjs')), `the image holds ${f}`);
    if (!f.endsWith('.mjs')) continue;
    for (const m of at(`./${f}`).matchAll(/(?:from |import\()'\.\/([\w.-]+)'|new URL\('\.\/([\w.-]+)'|join\(HERE, '([\w-]+\.[\w.-]+)'\)/g)) todo.push(m[1] ?? m[2] ?? m[3]);
  }
  assert.ok(seen.has('plain-words.mjs') && seen.has('roles.json') && seen.has('review.mjs'), 'the list is really read');
  assert.match(sh, /does NOT stay up/, 'the deploy says so when the runner stops again');
});
// REQ-1538 (8038): the count of the day and its Tech To do once ran only when the WhatsApp poster asked, so never while WhatsApp was not linked
test('the evening count of the agents has its own schedule', () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const jobs = cronJobs(readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));
  assert.match([...jobs.values()].map((j) => j.command).join('\n'), /app\.agent_wa_digest\(\)/);
});
