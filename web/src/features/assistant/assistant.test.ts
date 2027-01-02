import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkArgs, jsonSchemas, shortDate, summary, toolsFor, TOOLS, type ToolName, type Who } from './tools.ts';
import { ask, systemPrompt, tidyArgs, type AssistantModel, type Deps, type Step } from './agent.ts';
import { fakeStep } from './models.ts';
import { bookingIn, daysIn, route } from './route.ts';
import { grounded } from './agent.ts';
import { beforeTax, hstOf } from '../sales/taxIncluded.ts';
import { PAUSE, pauseMessage, paidCost, capProblem, usedUpTitle } from '../usage/model.ts';

// The staff assistant and the usage guard (migration 0080): the tools each portal sees, argument checks, the card text
// of each change, the read-then-answer flow with one model call, the paused states and their words.

function stub(step: Step | ((text: string) => Step), service: 'local' = 'local'): AssistantModel & { calls: number; prompts: string[] } {
  const m = {
    name: 'fake' as const, service, calls: 0, prompts: [] as string[],
    async step(system: string, turns: Array<{ role: string; text: string }>) {
      m.calls++; m.prompts.push(system);
      const last = turns[turns.length - 1]!.text;
      return { ok: true as const, step: typeof step === 'function' ? step(last) : step, usage: { units: 12, unit: 'neurons' as const }, model: 'stub' };
    }
  };
  return m;
}
const ROWS: Record<string, Array<Record<string, unknown>>> = {
  invoice: [{ id: 'i1', invoice_number: 'INV-1053', owner: 'Jordan Price', status: 'issued', balance_cents: 90000, total_cents: 90000 }],
  car: [{ id: 'v1', name: '2023 Toyota Corolla LE', plate: 'CBXT123', status: 'available' }, { id: 'v2', name: '2022 Toyota Corolla SE', plate: 'CDEF456', status: 'available' }],
  booking: [{ id: 'b1', booking_number: 'R-000123', renter: 'Maya Chen', status: 'offered' }],
  toll: [{ id: 't1', notice_number: 'N12345', plate: 'CBXT123', booking_number: 'R-000123', matched_to: 'renter' }],
  car_now: [{ car: '2023 Tesla Model 3', plate: 'TES123', booking_number: 'R-000200', renter: 'Ali', due_back: '2026-10-25T14:00:00Z', car_status: 'on_rent' }],
  owner_balance: [{ owner_id: 'o1', owner: 'Jordan Price', balance_cents: 90000, open_invoices: [{ invoice_number: 'INV-1053', balance_cents: 90000, status: 'issued' }] }]
};
function deps(model: AssistantModel, o: Partial<Deps> = {}) {
  const proposed: Array<Record<string, unknown>> = [];
  const recorded: Array<Record<string, unknown>> = [];
  const d: Deps = {
    who: { portal: 'admin' }, today: '2026-10-21', model,
    gate: async () => ({ ok: true }),
    record: async (u) => { recorded.push(u as unknown as Record<string, unknown>); },
    todo: async () => [{ type: 'results', title: '2 things need you', rows: [{ title: '2 · New requests', href: '/admin/requests' }] }],
    find: async (kind, q) => (ROWS[kind] ?? []).filter((r) => kind !== 'car' || JSON.stringify(r).toLowerCase().includes(q.toLowerCase().split(' ')[0]!)),
    available: async () => [{ vehicle_year: 2023, make: 'Toyota', model: 'Corolla', slug: 'toyota-corolla', total_cents: 13334, daily_rate_cents: 5900 }],
    propose: async (p) => { proposed.push(p as unknown as Record<string, unknown>); return { id: 'act-1', summary: p.summary }; },
    now: () => Date.parse('2026-10-21T15:00:00Z'),
    ...o
  };
  return { d, proposed, recorded };
}

describe('tools per portal', () => {
  it('an Admin sees every tool (their own shifts apart); field staff only those of their work, no money and no people search', () => {
    assert.equal(toolsFor({ portal: 'admin' }).length, Object.keys(TOOLS).length - 1);
    const f = toolsFor({ portal: 'field' });
    for (const no of ['find', 'who_owes', 'leads', 'waiting', 'team', 'month_money', 'booking_balance', 'record_payment', 'open_questions'] as ToolName[]) assert.ok(!f.includes(no), no);
    assert.ok(f.includes('schedule') && f.includes('my_shifts') && f.includes('how_to'));
  });
  it('an assistant sees their function\'s tools: Finance records payments and tolls, Fleet sets rates and publishes', () => {
    const fin = toolsFor({ portal: 'va', fn: 'finance' }), fleet = toolsFor({ portal: 'va', fn: 'fleet' }), sales = toolsFor({ portal: 'va', fn: 'sales' });
    assert.ok(fin.includes('record_payment') && fin.includes('confirm_toll') && !fin.includes('set_rates'));
    assert.ok(fleet.includes('set_rates') && fleet.includes('publish_car') && !fleet.includes('record_payment'));
    assert.ok(!sales.includes('confirm_toll') && !sales.includes('owner_balance'));
  });
  it('the system prompt lists only the person\'s tools (small requests save neurons)', () => {
    const p = systemPrompt({ portal: 'field' }, '2026-10-21', toolsFor({ portal: 'field' }));
    assert.ok(p.includes('- who_has_car:') && !p.includes('- record_payment:') && !p.includes('- set_rates:'));
    assert.ok(p.length < 4000, `prompt ${p.length} characters`);
  });
  it('every tool has a JSON schema for native tool calling (Claude)', () => {
    const s = jsonSchemas(Object.keys(TOOLS) as ToolName[]);
    assert.equal(s.length, Object.keys(TOOLS).length);
    for (const x of s) assert.equal((x.input_schema as { type?: string }).type, 'object', x.name);
    assert.ok(JSON.stringify(s.find((x) => x.name === 'record_payment')).includes('e_transfer'));
  });
});

describe('argument checks', () => {
  it('a payment needs the invoice or the booking, a method, a date, and the reference of an e-Transfer', () => {
    assert.equal(checkArgs('record_payment', { invoice: 'INV-1053', method: 'e_transfer', received_on: '2026-10-15', amount: 900, reference: 'CA1234' }).ok, true);
    const r = checkArgs('record_payment', { invoice: 'INV-1053', method: 'e_transfer', received_on: '2026-10-15' });
    assert.equal(r.ok, false); assert.match((r as { problem: string }).problem, /reference/);
    const both = checkArgs('record_payment', { invoice: 'INV-1', booking: 'R-1', method: 'cash', received_on: '2026-10-15' });
    assert.match((both as { problem: string }).problem, /one of them/);
    assert.match((checkArgs('record_payment', { invoice: 'INV-1053', method: 'wire', received_on: '2026-10-15' }) as { problem: string }).problem, /method/);
  });
  it('dates and times have one format; unknown fields are refused', () => {
    assert.equal(checkArgs('availability', { pickup_date: 'Nov 2', return_date: '2026-11-04' }).ok, false);
    assert.match((checkArgs('publish_car', { car: 'Corolla', price: 5 }) as { problem: string }).problem, /remove price/);
    assert.equal(checkArgs('add_rental', { car: 'Corolla', pickup_at: '2026-10-22 10:00', return_at: '2026-10-25 10:00', renter_name: 'Maya Chen', renter_email: 'maya@example.test', renter_mobile: '4165550100' }).ok, true);
  });
  it('amounts typed as text become numbers', () => {
    assert.deepEqual(tidyArgs({ amount: '$1,250.50', note: '' }), { amount: '1250.50' });
    assert.equal(checkArgs('set_rates', tidyArgs({ car: 'Corolla', daily: '$89' })).ok, true);
  });
});

describe('the card text of a change', () => {
  it('a payment reads as the owner asked: amount, method, invoice, owner, date', () => {
    assert.equal(summary('record_payment', { invoice: 'INV-1053', amount: 900, method: 'e_transfer', received_on: '2026-10-15' }, { owner: 'Jordan Price' }),
      'Record a $900 e-Transfer on INV-1053 for Jordan Price, dated Oct 15?');
  });
  it('rates, a task, a payment link and dates', () => {
    assert.equal(summary('set_rates', { car: 'x', daily: 89, weekly: 500 }, { car: '2023 Toyota Corolla LE' }), 'Set the rates of the 2023 Toyota Corolla LE: $89 a day, $500 a week?');
    assert.equal(summary('create_task', { title: 'Call Maya back', queue: 'cs', priority: 'high' }), 'Add the task "Call Maya back" to the cs queue, high priority?');
    assert.match(summary('send_payment_link', { booking: 'R-000123' }, { renter: 'Maya Chen' }), /R-000123 \(Maya Chen\).*sign and pay/);
    assert.equal(shortDate('2026-10-22 14:30'), 'Oct 22, 2:30 pm');
  });
});

describe('the flow', () => {
  it('a read runs at once and its result is the answer: one model call, recorded', async () => {
    const m = stub({ action: 'tool', tool: 'today', args: {} });
    const { d, recorded } = deps(m);
    const r = await ask(d, { text: 'What needs doing today?' });
    assert.equal(m.calls, 1);
    assert.equal(r.out[0]!.type, 'results');
    assert.equal(recorded.length, 1); assert.equal(recorded[0]!.units, 12);
  });
  it('a change becomes a card with the names the database found; nothing runs before Confirm', async () => {
    const m = stub({ action: 'tool', tool: 'record_payment', args: { invoice: 'inv-1053', amount: '$900', method: 'e_transfer', reference: 'CA1234', received_on: '2026-10-15' } });
    const { d, proposed } = deps(m);
    const r = await ask(d, { text: 'Record a $900 e-transfer on INV-1053 for Karan, dated Oct 15' });
    assert.deepEqual(r.out, [{ type: 'proposal', id: 'act-1', summary: 'Record a $900 e-Transfer on INV-1053 for Jordan Price, dated Oct 15, reference CA1234?' }]);
    assert.equal(proposed.length, 1);
    assert.equal(proposed[0]!.name, 'manual_payment_record');
    assert.deepEqual((proposed[0]!.args as Record<string, unknown>).amount_cents, 90000);
  });
  it('two cars match: it asks, listing the candidates, and proposes nothing', async () => {
    const m = stub({ action: 'tool', tool: 'publish_car', args: { car: 'Toyota' } });
    const { d, proposed } = deps(m);
    const r = await ask(d, { text: 'publish the toyota' });
    assert.equal(r.out[0]!.type, 'question');
    assert.deepEqual((r.out[0] as { options: string[] }).options, ['2023 Toyota Corolla LE (CBXT123)', '2022 Toyota Corolla SE (CDEF456)']);
    assert.equal(proposed.length, 0);
  });
  it('a plate that matches one car exactly is enough', async () => {
    const m = stub({ action: 'tool', tool: 'set_rates', args: { car: 'cbxt 123', daily: 89 } });
    const { d, proposed } = deps(m, { find: async (k) => (k === 'car' ? ROWS.car! : []) });
    const r = await ask(d, { text: 'set the daily rate of CBXT 123 to $89' });
    assert.equal(r.out[0]!.type, 'proposal');
    assert.deepEqual(proposed[0]!.args, { vehicle: 'v1', daily: '8900', weekend: '', weekly: '', monthly: '', km_mode: 'default' });
  });
  it('Mark a car insured: a car code finds the car; the card goes through the same door as Insurer confirmed (release 2)', async () => {
    const m = stub({ action: 'tool', tool: 'mark_insured', args: { car: 'cc-7f3a', on: '2026-10-20', reference: 'Fleet policy additions' } });
    const rows = [{ ...ROWS.car![0]!, car_code: 'CC-7F3A' }, { ...ROWS.car![1]!, car_code: 'CC-9B2C' }];
    const { d, proposed } = deps(m, { find: async (k) => (k === 'car' ? rows : []) });
    const r = await ask(d, { text: 'the insurer confirmed cc-7f3a on Oct 20' });
    assert.equal(r.out[0]!.type, 'proposal');
    assert.equal(proposed[0]!.name, 'insurer_confirm');
    assert.deepEqual(proposed[0]!.args, { vehicle_id: 'v1', on: '2026-10-20', note: 'Fleet policy additions' });
    assert.match((r.out[0] as { summary: string }).summary, /insured: the insurer confirmed in writing on Oct 20/);
    assert.ok(toolsFor({ portal: 'va', fn: 'fleet' }).includes('mark_insured') && !toolsFor({ portal: 'field' }).includes('mark_insured'));
  });
  it('missing details: it asks for them in words', async () => {
    const m = stub({ action: 'tool', tool: 'record_payment', args: { invoice: 'INV-1053', method: 'e_transfer', received_on: '2026-10-15' } });
    const r = await ask(deps(m).d, { text: 'record the e-transfer on INV-1053' });
    assert.equal(r.out[0]!.type, 'question');
    assert.match((r.out[0] as { text: string }).text, /reference/);
  });
  it('a tool outside the person\'s portal is not run (a field staff member cannot record a payment)', async () => {
    const m = stub({ action: 'tool', tool: 'record_payment', args: { invoice: 'INV-1053', method: 'cash', received_on: '2026-10-15' } });
    const { d, proposed } = deps(m, { who: { portal: 'field' } });
    const r = await ask(d, { text: 'record cash on INV-1053' });
    assert.equal(r.out[0]!.type, 'text'); assert.equal(proposed.length, 0);
  });
  it('a booking with no offer has no payment link to send', async () => {
    const m = stub({ action: 'tool', tool: 'send_payment_link', args: { booking: 'R-000123' } });
    const { d } = deps(m, { find: async () => [{ id: 'b1', booking_number: 'R-000123', status: 'confirmed' }] });
    const r = await ask(d, { text: 'send the payment link for R-000123' });
    assert.match((r.out[0] as { text: string }).text, /no offer to pay/);
  });
  it('a rental already underway says so on its card and is sent with instants', async () => {
    const m = stub({ action: 'tool', tool: 'add_rental', args: { car: 'CBXT123', pickup_at: '2026-10-20 10:00', return_at: '2026-10-27 10:00', renter_name: 'Maya Chen', renter_email: 'maya@example.test', renter_mobile: '416 555 0100' } });
    const { d, proposed } = deps(m, { find: async (k) => (k === 'car' ? [ROWS.car![0]!] : []) });
    const r = await ask(d, { text: 'add a rental' });
    assert.match((r.out[0] as { summary: string }).summary, /already underway/);
    assert.equal((proposed[0]!.args as Record<string, string>).pickup_at, '2026-10-20T10:00:00-04:00');
  });
});

describe('paused states (the usage guard)', () => {
  it('the gate closed: the assistant says it rests until tomorrow, and the model is not called', async () => {
    const m = stub({ action: 'reply', reply: 'hi' });
    const r = await ask(deps(m, { gate: async () => ({ ok: false, paused: true }) }).d, { text: 'What needs doing today?' });
    assert.deepEqual(r.out, [{ type: 'paused', text: PAUSE.assistant }]);
    assert.equal(m.calls, 0);
  });
  it('a model answering quota reads the same, never an error', async () => {
    const m: AssistantModel = { name: 'api', service: 'local', step: async () => ({ ok: false, reason: 'quota', message: '4006' }) };
    const r = await ask(deps(m).d, { text: 'hello' });
    assert.deepEqual(r.out, [{ type: 'paused', text: PAUSE.assistant }]);
  });
  it('Claude without an allowed budget says where to allow it', () => {
    assert.equal(pauseMessage('assistant', { ok: false, service: 'claude' }), PAUSE.assistantClaude);
    assert.match(PAUSE.assistantClaude, /Settings > Usage/);
  });
  it('the words of every paused feature', () => {
    assert.equal(PAUSE.chat, 'Leave your phone number or email so we can reach you if you close the chat.');
    assert.equal(PAUSE.assistant, 'Today\'s free AI allowance is used up. The assistant is back at midnight, Toronto time. Everything still works from the screens and pop-ups.');
    for (const v of Object.values(PAUSE)) { assert.doesNotMatch(v, /error|failed|—|–/i); assert.doesNotMatch(v, /Carmacars|Carma Cars/); }
    assert.equal(pauseMessage('chat', { ok: true }), null);
  });
  it('what continuing costs, and what cannot be paid', () => {
    const ai = paidCost({ service: 'workers_ai', unit: 'neurons', usd_per_unit: 0.000011, included: 10000, period: 'day', pause_mode: 'pause', upgrade_text: null, overage_usd: 0 });
    // Workers AI is a hard stop at the free allowance (0133): never paid
    assert.equal(ai.rate, 'Free allowance only: never paid.'); assert.match(ai.example, /midnight, Toronto time/); assert.equal(ai.canPay, false);
    assert.equal(paidCost({ service: 'images', unit: 'transformations', usd_per_unit: 0.0005, included: 5000, period: 'month', pause_mode: 'pause', upgrade_text: null, overage_usd: 0 }).canPay, true);
    const mail = paidCost({ service: 'resend_day', unit: 'emails', usd_per_unit: null, included: 100, period: 'day', pause_mode: 'hold', upgrade_text: 'Resend Pro', overage_usd: 0 });
    assert.equal(mail.canPay, false);
    assert.equal(usedUpTitle({ label: 'Workers AI (assistant, live chat)', period: 'day' }), 'Included Workers AI used up for today');
    assert.equal(capProblem('5'), null); assert.match(capProblem('0')!, /US\$0\.01/); assert.match(capProblem('abc')!, /in US dollars/);
  });
});

describe('the models', () => {
  it('the stub picks the tool a sentence asks for', () => {
    const all = Object.keys(TOOLS) as ToolName[];
    assert.equal(fakeStep('What needs doing today?', all).tool, 'today');
    const p = fakeStep('Record a $900 e-transfer on INV-1053 dated 2026-10-15 ref CA12345', all);
    assert.deepEqual([p.tool, p.args?.amount, p.args?.invoice, p.args?.reference], ['record_payment', 900, 'INV-1053', 'CA12345']);
    assert.equal(fakeStep('Is the Corolla free from 2026-11-02 to 2026-11-04?', all).args?.car, 'Corolla');
    assert.equal(fakeStep('who has the Tesla?', all).tool, 'who_has_car');
  });
});

// ---------------------------------------------------------------- 0133: the budget's words, offers, rentals, balances
const PREVIEW = { ok: true, available: true, booking: { billable_days: 2, deposit_cents: 50000, hst_at_booking_cents: 2600, total_due_at_booking_cents: 22600, renter_due_at_booking_cents: 22600,
  lines: [{ charge_type: 'rental_charge', description: 'Rental, 2 days', amount_cents: 18000, stage: 'booking', charged_to_renter: true },
          { charge_type: 'cleaning', description: null, amount_cents: 2000, stage: 'booking', charged_to_renter: true },
          { charge_type: 'damage', description: 'Later charge', amount_cents: 9900, stage: 'post_rental', charged_to_renter: true }] } };
function staffDeps(m: AssistantModel, over: Partial<Record<'offer_preview' | 'offer_form' | 'find_customers' | 'booking_money' | 'booking_edit_preview', unknown>> = {}, who: Deps['who'] = { portal: 'admin' }) {
  const calls: Array<{ what: string; p: Record<string, unknown> }> = [];
  const base = deps(m, { who, find: async (k, q) => (k === 'car' ? ROWS.car!.filter((r) => String(r.plate).toLowerCase() === q.toLowerCase().replace(/\s/g, '') || q.toLowerCase() === 'corolla le' && r.id === 'v1') : k === 'booking' ? ROWS.booking! : []) });
  base.d.staff = async (what, p) => {
    calls.push({ what, p });
    const o = over[what];
    const v = typeof o === 'function' ? (o as (x: Record<string, unknown>) => unknown)(p) : o ?? (what === 'offer_preview' ? PREVIEW : what === 'find_customers' ? [] : what === 'offer_form' ? { cars: [] } : {});
    if (v instanceof Error) throw v;
    return v as Record<string, unknown>;
  };
  return { ...base, calls };
}

describe('the budget\'s words (0133)', () => {
  it('a closed gate shows the database\'s message: how much is used and when the assistant is back', async () => {
    const msg = 'Today\'s free AI allowance is used up (10,412 of 10,000 neurons). The assistant is back at midnight, Toronto time. Everything still works from the screens and pop-ups.';
    const m = stub({ action: 'reply', reply: 'x' });
    const r = await ask(deps(m, { gate: async () => ({ ok: false, message: msg }) }).d, { text: 'hello' });
    assert.deepEqual(r.out, [{ type: 'paused', text: msg }]);
    assert.equal(m.calls, 0);
  });
  it('Claude\'s closed gate keeps its own words (no new spend without an Admin)', () => {
    assert.equal(pauseMessage('assistant', { ok: false, service: 'claude', message: 'other' }), PAUSE.assistantClaude);
  });
});

describe('offers and rentals through the assistant (0133)', () => {
  it('who sees the offer tools: Admin, customer service and sales; never Fleet or field staff', () => {
    assert.ok(toolsFor({ portal: 'admin' }).includes('create_offer'));
    assert.ok(toolsFor({ portal: 'va', fn: 'cs' }).includes('create_offer') && toolsFor({ portal: 'va', fn: 'sales' }).includes('create_offer'));
    assert.ok(!toolsFor({ portal: 'va', fn: 'fleet' }).includes('create_offer') && !toolsFor({ portal: 'field' }).includes('create_offer'));
    assert.ok(toolsFor({ portal: 'va', fn: 'finance' }).includes('booking_balance'));
  });
  it('the customer is needed: one on file, or a new one\'s name, email and mobile', () => {
    const c = checkArgs('create_offer', { car: 'Corolla', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00' });
    assert.equal(c.ok, false); assert.match(!c.ok ? c.problem : '', /the customer/);
    assert.equal(checkArgs('create_offer', { car: 'Corolla', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com' }).ok, true);
    const typed = checkArgs('create_offer', { car: 'Corolla', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'Maya', rental_total: 150 });
    assert.match(!typed.ok ? typed.problem : '', /why the rental price differs/);
  });
  it('create an offer: the card has the customer on file, the car, the dates, the price lines, the deposit and how it is paid and sent; nothing runs', async () => {
    const m = stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com', deposit_pay: 'cash', notify: 'both' } });
    const { d, proposed, calls } = staffDeps(m, { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'maya@example.com', mobile: '4165550100', date_of_birth: '1990-01-01', is_blocked: false }] });
    const r = await ask(d, { text: 'send an offer' });
    const card = r.out[0] as { type: string; summary: string; details: Array<{ title: string; rows: Array<{ label: string; value: string }> }> };
    assert.equal(card.type, 'proposal');
    assert.equal(card.summary, 'Send an offer for the 2023 Toyota Corolla LE to Maya Chen, Nov 2, 10:00 am to Nov 4, 10:00 am: $226.00 due at booking, by email and text?');
    const rows = Object.fromEntries(card.details.flatMap((x) => x.rows.map((y) => [y.label, y.value])));
    assert.equal(rows.Customer, 'Maya Chen · maya@example.com · 4165550100 (on file)');
    assert.equal(rows['Rental, 2 days'], '$180.00'); assert.equal(rows.Cleaning, '$20.00'); assert.equal(rows.HST, '$26.00');
    assert.equal(rows['Due at booking'], '$226.00'); assert.equal(rows['Deposit (refundable)'], '$500.00');
    assert.equal(rows.Deposit, '$500.00 by cash at pickup'); assert.equal(rows['Later charge'], undefined);
    assert.equal(proposed.length, 1);
    assert.equal(proposed[0]!.name, 'offer_create');
    const a = proposed[0]!.args as Record<string, unknown>;
    assert.deepEqual([a.renter_id, a.vehicle_id, a.deposit_pay_method, a.notify, a.channels], ['r1', 'v1', 'cash', true, { email: true, text: true }]);
    assert.ok((proposed[0]!.details as unknown[]).length >= 3);
    // the same payload was previewed (rolled back) before the card
    assert.deepEqual(calls.map((c) => c.what), ['find_customers', 'offer_preview']);
    assert.deepEqual(calls[1]!.p, a);
  });
  it('Book it now (0810): create_offer with book_now adds the flag to the stored action and a card section; an Admin books at once, staff wait for an Admin', async () => {
    const args = { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com', book_now: true, book_now_reason: 'Agreed by phone' };
    const cust = { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'maya@example.com', mobile: '4165550100', date_of_birth: '1990-01-01', is_blocked: false }] };
    const admin = staffDeps(stub({ action: 'tool', tool: 'create_offer', args }), cust);
    const r = await ask(admin.d, { text: 'send an offer and book it now' });
    const card = r.out[0] as { summary: string; details: Array<{ title: string; rows: Array<{ label: string; value: string }> }> };
    assert.match(card.summary, /booked now without the customer's approval\?$/);
    const a = admin.proposed[0]!.args as Record<string, unknown>;
    assert.deepEqual([admin.proposed[0]!.name, a.book_now, a.book_now_reason], ['offer_create', true, 'Agreed by phone']);
    const section = card.details.find((x) => x.title === 'Book it now')!;
    assert.match(section.rows.map((x) => x.value).join(' '), /waits for the customer to sign and pay/);
    // the price preview never carries the flag (the database previews the price, not the booking)
    assert.equal(admin.calls.find((c) => c.what === 'offer_preview')!.p.book_now, undefined);
    const staff = staffDeps(stub({ action: 'tool', tool: 'create_offer', args }), cust, { portal: 'va', fn: 'cs' });
    const r2 = await ask(staff.d, { text: 'send an offer and book it now' });
    const rows2 = (r2.out[0] as { details: Array<{ title: string; rows: Array<{ value: string }> }> }).details.find((x) => x.title === 'Book it now')!.rows.map((x) => x.value).join(' ');
    assert.match(rows2, /An Admin approves in one tap first/);
  });
  it('without book_now the offer is as before: no flag, no section', async () => {
    const { d, proposed } = staffDeps(stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com' } }),
      { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'maya@example.com', mobile: '4165550100', date_of_birth: '1990-01-01' }] });
    const r = await ask(d, { text: 'offer' });
    assert.equal('book_now' in (proposed[0]!.args as object), false);
    assert.ok(!(r.out[0] as { details: Array<{ title: string }> }).details.some((x) => x.title === 'Book it now'));
  });
  it('book_offer_now: a card for an offer that is out; the booking must be offered; Admin, customer service and Sales have the tool', async () => {
    assert.ok(toolsFor({ portal: 'admin' }).includes('book_offer_now') && toolsFor({ portal: 'va', fn: 'cs' }).includes('book_offer_now') && toolsFor({ portal: 'va', fn: 'sales' }).includes('book_offer_now'));
    assert.ok(!toolsFor({ portal: 'va', fn: 'fleet' }).includes('book_offer_now') && !toolsFor({ portal: 'va', fn: 'finance' }).includes('book_offer_now') && !toolsFor({ portal: 'field' }).includes('book_offer_now'));
    assert.equal(checkArgs('book_offer_now', { booking: 'R-000123', reason: 'Agreed by phone' }).ok, true);
    assert.equal(checkArgs('book_offer_now', {}).ok, false);
    const { d, proposed } = staffDeps(stub({ action: 'tool', tool: 'book_offer_now', args: { booking: 'R-000123', reason: 'Agreed by phone' } }));
    const r = await ask(d, { text: 'book R-000123 now' });
    assert.equal((r.out[0] as { type: string }).type, 'proposal');
    assert.match((r.out[0] as { summary: string }).summary, /^Book the offer of R-000123 \(Maya Chen\) now, without the customer's approval\?$/);
    assert.deepEqual([proposed[0]!.name, proposed[0]!.args], ['offer_book_now', { booking: 'R-000123', reason: 'Agreed by phone' }]);
    // a booking that is not offered gets no card
    const other = staffDeps(stub({ action: 'tool', tool: 'book_offer_now', args: { booking: 'R-000123' } }));
    const was = ROWS.booking![0]!.status;
    ROWS.booking![0]!.status = 'confirmed';
    try {
      const r2 = await ask(other.d, { text: 'book it now' });
      assert.match((r2.out[0] as { text: string }).text, /is confirmed: there is no open offer to book/);
      assert.equal(other.proposed.length, 0);
    } finally { ROWS.booking![0]!.status = was; }
  });
  it('a refused preview (the car not bookable, a blocked customer) is said, and no card is made', async () => {
    const m = stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', renter_name: 'New Person', renter_email: 'np@example.com', renter_mobile: '4165550199', renter_date_of_birth: '1995-05-05' } });
    const { d, proposed } = staffDeps(m, { offer_preview: { ok: false, error: 'ERROR:  The car is not available for those dates' } });
    const r = await ask(d, { text: 'offer' });
    assert.deepEqual(r.out, [{ type: 'text', text: 'The offer cannot be made: The car is not available for those dates. Nothing was sent.' }]);
    assert.equal(proposed.length, 0);
  });
  it('a new customer without a date of birth is asked for it before an offer', async () => {
    const m = stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', renter_name: 'New Person', renter_email: 'np@example.com', renter_mobile: '4165550199' } });
    const { d, proposed } = staffDeps(m);
    const r = await ask(d, { text: 'offer' });
    assert.equal(r.out[0]!.type, 'question'); assert.match((r.out[0] as { text: string }).text, /date of birth/);
    assert.equal(proposed.length, 0);
  });
  it('two customers match: it asks which one', async () => {
    const m = stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'Chen' } });
    const { d, proposed } = staffDeps(m, { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'm@example.com' }, { id: 'r2', legal_name: 'Leo Chen', email: 'l@example.com' }] });
    const r = await ask(d, { text: 'offer' });
    assert.deepEqual(r.out[0], { type: 'question', text: 'More than one customer matches "Chen". Which one?', options: ['Maya Chen, m@example.com', 'Leo Chen, l@example.com'] });
    assert.equal(proposed.length, 0);
  });
  it('add a rental: the same card with price lines and the payments (paid by e-Transfer, deposit in cash, sent to sign online)', async () => {
    const m = stub({ action: 'tool', tool: 'add_rental', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com', payment: 'other_way', method: 'e_transfer', reference: 'CA99', amount: 226, deposit_method: 'cash', agreement: 'send' } });
    const { d, proposed } = staffDeps(m, { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'maya@example.com', mobile: '4165550100', date_of_birth: '1990-01-01' }] });
    const r = await ask(d, { text: 'add a rental' });
    const card = r.out[0] as { summary: string; details: Array<{ rows: Array<{ label: string; value: string }> }> };
    const rows = Object.fromEntries(card.details.flatMap((x) => x.rows.map((y) => [y.label, y.value])));
    assert.match(card.summary, /^Add a rental of the 2023 Toyota Corolla LE for Maya Chen, Nov 2, 10:00 am to Nov 4, 10:00 am, paid by e-Transfer \(\$226\)/);
    assert.equal(rows.Rental, 'Paid by e-Transfer ($226), reference CA99');
    assert.equal(rows.Deposit, 'By cash ($500.00)'); assert.match(rows.Agreement!, /Signing link emailed/);
    assert.equal(proposed[0]!.name, 'manual_rental_create');
    const a = proposed[0]!.args as Record<string, unknown>;
    assert.deepEqual([a.renter_id, a.deposit, a.agreement, (a.payment as Record<string, unknown>).amount_cents], ['r1', { method: 'cash' }, 'send', 22600]);
  });
  it('field staff (no offer screen): the rental card says the price is worked out when added', async () => {
    const m = stub({ action: 'tool', tool: 'add_rental', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', renter_name: 'New Person', renter_email: 'np@example.com', renter_mobile: '4165550199' } });
    const { d, proposed } = staffDeps(m, { offer_preview: new Error('ERROR:  An Admin, customer service or sales sends an offer') }, { portal: 'field' });
    const r = await ask(d, { text: 'add' });
    const card = r.out[0] as { details: Array<{ title: string; rows: Array<{ value: string }> }> };
    assert.match(card.details.find((x) => x.title === 'Price')!.rows[0]!.value, /when it is added/);
    assert.equal(proposed.length, 1);
  });
  it('a payment on a booking is recorded by part, through the screen\'s function', async () => {
    const m = stub({ action: 'tool', tool: 'record_payment', args: { booking: 'R-000123', covers: 'fees', amount: 20, method: 'cash', received_on: '2026-10-21' } });
    const { d, proposed } = staffDeps(m);
    const r = await ask(d, { text: 'record' });
    assert.equal((r.out[0] as { summary: string }).summary, 'Record a $20 cash on booking R-000123 for Maya Chen (fees), dated Oct 21?');
    assert.deepEqual([proposed[0]!.name, (proposed[0]!.args as Record<string, unknown>).covers, (proposed[0]!.args as Record<string, unknown>).amount_cents], ['record_booking_payment', 'fees', 2000]);
  });
  it('what does a renter owe: each open booking\'s parts and the deposit', async () => {
    const m = stub({ action: 'tool', tool: 'booking_balance', args: { customer: 'Maya' } });
    const { d } = staffDeps(m, { booking_money: { booking_number: 'R-000123', status: 'offered', parts: [{ covers: 'rental', open_cents: 20600 }, { covers: 'fees', open_cents: 2000 }, { covers: 'later', open_cents: 0 }], deposit_cents: 50000, deposit_pay_method: 'card', deposit: null } });
    const r = await ask(d, { text: 'what does Maya owe' });
    const res = r.out[0] as { title: string; rows: Array<{ title: string; sub: string; href: string }> };
    assert.equal(res.title, 'What "Maya" owes');
    assert.deepEqual(res.rows[0], { title: 'R-000123: $226.00 owing', sub: 'offered · rental $206.00 · fees $20.00 · later $0.00 · deposit $500.00 not taken yet (card)', href: '/admin/bookings/R-000123?tab=money' });
  });
  it('which car is free: every bookable car from the offer screen, with its rates; the public search when that is not allowed', async () => {
    const m = stub({ action: 'tool', tool: 'availability', args: { pickup_date: '2026-11-02', return_date: '2026-11-04' } });
    const { d, calls } = staffDeps(m, { offer_form: { cars: [{ id: 'v1', name: '2023 Toyota Corolla LE', plate: 'CBXT123', free: true, daily_rate_cents: 9000 }, { id: 'v2', name: '2022 Toyota Corolla SE', plate: 'CDEF456', free: false }] } });
    const r = await ask(d, { text: 'free?' });
    assert.deepEqual(r.out[0], { type: 'results', title: 'Available from Nov 2 to Nov 4', empty: 'No car is available on those dates.', rows: [{ title: '2023 Toyota Corolla LE (CBXT123)', sub: '$90.00 a day', href: '/admin/vehicles/v1' }] });
    assert.equal(calls[0]!.what, 'offer_form');
    const f = staffDeps(stub({ action: 'tool', tool: 'availability', args: { pickup_date: '2026-11-02', return_date: '2026-11-04', car: 'Corolla' } }), { offer_form: new Error('ERROR:  An Admin, customer service or sales sends an offer') }, { portal: 'field' });
    const r2 = await ask(f.d, { text: 'free?' });
    assert.match((r2.out[0] as { text: string }).text, /^Yes: the 2023 Toyota Corolla is available/);
  });
});

// 2026-10-27: a preview that prices like the database: the rental charge (the rates' $180.00, or typed plus tax, or typed tax
// included: before tax backed out, the HST what is left), a $20.00 cleaning fee, the Protection Plan set by hand; HST 13%.
function pricing(p: Record<string, unknown>) {
  const bps = 1300;
  const w = p.rental_charge_cents as number | undefined;
  const rental = w === undefined ? { amount_cents: 18000, hst_cents: hstOf(18000, bps) } : p.price_tax === 'included' ? { amount_cents: beforeTax(w, bps), hst_cents: w - beforeTax(w, bps) } : { amount_cents: w, hst_cents: hstOf(w, bps) };
  const plan = (p.line_overrides as Record<string, number> | undefined)?.coverage_sold;
  const lines = [{ charge_type: 'rental_charge', description: 'Rental, 2 days', ...rental, stage: 'booking', charged_to_renter: true },
    { charge_type: 'cleaning', description: null, amount_cents: 2000, hst_cents: 260, stage: 'booking', charged_to_renter: true },
    ...(plan !== undefined ? [{ charge_type: 'coverage_sold', description: 'Protection Plan', amount_cents: plan, hst_cents: hstOf(plan, bps), stage: 'booking', charged_to_renter: true }] : [])];
  const sub = lines.reduce((x, l) => x + l.amount_cents, 0); const hst = lines.reduce((x, l) => x + l.hst_cents, 0);
  return { ok: true, available: true, booking: { billable_days: 2, hst_bps: bps, deposit_cents: 50000, hst_at_booking_cents: hst, total_due_at_booking_cents: sub + hst, renter_due_at_booking_cents: sub + hst, lines } };
}

describe('amounts said after tax (2026-10-27)', () => {
  const customer = { find_customers: [{ id: 'r1', legal_name: 'Maya Chen', email: 'maya@example.com', mobile: '4165550100', date_of_birth: '1990-01-01', is_blocked: false }], offer_preview: pricing };
  it('the arguments: tax included, the total after tax and the plan price are taken (amounts as text too); not a rental price and a total both', () => {
    assert.deepEqual(tidyArgs({ total_after_tax: '$320', plan_price: '$50.00', rental_total: '1,270' }), { total_after_tax: '320', plan_price: '50.00', rental_total: '1270' });
    assert.equal(checkArgs('create_offer', { car: 'Corolla', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'Maya', total_after_tax: 320, plan_price: 50, tax_included: true }).ok, true);
    const both = checkArgs('add_rental', { car: 'Corolla', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'Maya', rental_total: 270, total_after_tax: 320 });
    assert.match(!both.ok ? both.problem : '', /not both/);
    assert.match(systemPrompt({ portal: 'admin' }, '2026-10-27', ['create_offer']), /total_after_tax/);
  });
  it('"$270 after tax for the rental and $50 after tax for the Protection Plan": the plan goes before tax, the rental tax included, $340.60 with the cleaning fee', async () => {
    const m = stub({ action: 'tool', tool: 'create_offer', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com', rental_total: 270, plan_price: 50, tax_included: true, price_reason: 'Paid cash' } });
    const { d, proposed } = staffDeps(m, customer);
    await ask(d, { text: 'offer' });
    const a = proposed[0]!.args as Record<string, unknown>;
    assert.deepEqual([a.rental_charge_cents, a.price_tax, a.line_overrides, a.coverage_option], [27000, 'included', { coverage_sold: 4425 }, 3]);
    const rows = Object.fromEntries((proposed[0]!.details as Array<{ rows: Array<{ label: string; value: string }> }>).flatMap((x) => x.rows.map((y) => [y.label, y.value])));
    assert.equal(rows['Due at booking'], '$342.60');
    assert.match(rows['Amounts said']!, /After tax/);
  });
  it('"$320 total after tax": the rental charge is worked out so the total is exactly $320.00, the rounding on the rental line', async () => {
    const m = stub({ action: 'tool', tool: 'add_rental', args: { car: 'CBXT123', pickup_at: '2026-11-02 10:00', return_at: '2026-11-04 10:00', customer: 'maya@example.com', total_after_tax: 320, plan_price: 50, tax_included: true } });
    const { d, proposed } = staffDeps(m, customer);
    await ask(d, { text: 'add a rental, $320 total after tax' });
    const a = proposed[0]!.args as Record<string, unknown>;
    // 320.00 - plan 50.00 - cleaning 22.60 = rental 247.40 with HST (218.94 + 28.46)
    assert.deepEqual([a.rental_charge_cents, a.price_tax, a.line_overrides], [24740, 'included', { coverage_sold: 4425 }]);
    assert.equal(pricing(a).booking.total_due_at_booking_cents, 32000);
    const rows = Object.fromEntries((proposed[0]!.details as Array<{ rows: Array<{ label: string; value: string }> }>).flatMap((x) => x.rows.map((y) => [y.label, y.value])));
    assert.equal(rows['Due at booking'], '$320.00');
    assert.equal(rows.Check, undefined);
    assert.match(String(a.price_reason), /Total agreed with the customer: \$320\.00 with HST/);
  });
});

// REQ-1403 (the owner, Dec 25 2026): "The staff assistant tool is nowhere near good enough. Improve it." Of 20 everyday questions asked
// live that day, 2 were answered; these are the ones that failed and their like.
describe('everyday questions (REQ-1403)', () => {
  const T = '2026-12-25'; // a Friday
  const all = toolsFor({ portal: 'admin' });
  const to = (q: string, tools = all) => { const r = route(q, T, tools); return r && !r.denied ? `${r.tool} ${JSON.stringify(r.args)}` : r?.denied ? 'denied' : null; };
  it('are understood in plain code, with the right days', () => {
    assert.equal(to('who is picking up tomorrow'), 'schedule {"from":"2026-12-26","to":"2026-12-26","side":"pickup"}');
    assert.equal(to('Which cars are coming back this weekend?'), 'schedule {"from":"2026-12-26","to":"2026-12-27","side":"return"}');
    assert.equal(to('pickups and returns next week'), 'schedule {"from":"2026-12-28","to":"2027-01-03","side":"both"}');
    assert.equal(to('which cars are overdue'), 'cars_now {"show":"overdue"}');
    assert.equal(to('how many cars are rented right now?'), 'cars_now {"show":"out"}');
    assert.equal(to('which black suv is free this weekend'), 'availability {"pickup_date":"2026-12-26","return_date":"2026-12-28","car":"black suv"}');
    assert.equal(to('who owes us money'), 'who_owes {}');
    assert.equal(to('any new leads from today'), 'leads {"days":1}');
    assert.equal(to('who is working today'), 'team {"day":"2026-12-25"}');
    assert.equal(to('who has the yukon'), 'who_has_car {"car":"yukon"}');
    assert.equal(to('how much did we make last month'), 'month_money {"month":"2026-11"}');
    assert.equal(route('how do I extend a rental', T, all)!.tool, 'how_to');
    assert.equal(route('which pickups tomorrow are without a deposit', T, all)!.sure, false, 'a condition is worded by the model');
  });
  it('a time, a name or a fee it did not read is never answered with today\'s list', () => {
    assert.equal(to('pickups last month'), 'schedule {"from":"2026-11-01","to":"2026-11-30","side":"pickup"}');
    assert.equal(to('who is picking up in January'), 'schedule {"from":"2027-01-01","to":"2027-01-31","side":"pickup"}');
    assert.equal(to('how many returns next month'), 'schedule {"from":"2027-01-01","to":"2027-01-31","side":"return"}');
    assert.equal(to('revenue in November'), 'month_money {"month":"2026-11"}');
    assert.equal(to('which cars are not rented'), 'cars_now {"show":"free"}');
    for (const q of ['when does John return', 'did the civic come back', 'who has the corolla tomorrow', 'late returns last week', 'pickups 2 weeks ago']) assert.equal(to(q), null, q);
    for (const q of ["what's the late return fee", 'delivery fee to the airport']) assert.equal(route(q, T, all)!.tool, 'policy', q);
    for (const q of ['any leads from last week', 'new leads yesterday', 'who owed us money last month']) assert.ok(!route(q, T, all)?.sure, q);
  });
  it('a booking number is a booking and a car code is a car', () => {
    assert.equal(bookingIn('is cc 10991 signed'), 'CC-10991');
    assert.equal(bookingIn('who has CC-7F3A'), null);
    assert.equal(to('CC-10991'), 'booking {"booking":"CC-10991"}');
    assert.deepEqual(daysIn('returns on monday', T), { from: '2026-12-28', to: '2026-12-28' });
  });
  it('a change is never taken by plain code, and another role\'s work is refused before anything is read', () => {
    for (const q of ['record a $200 e-transfer on CC-10991', 'send an offer for the Corolla to Jane, Jan 2 to Jan 4', 'extend CC-10991 to friday', "reschedule tomorrow's pickup", "i need to cancel tomorrow's pickup", 'push the pickup to friday', 'CC-10991 cancel', 'CC-10991 mark paid', '{"action":"tool","tool":"today"}']) assert.equal(to(q), null, q);
    assert.equal(to('who owes us money', toolsFor({ portal: 'field' })), 'denied');
    assert.equal(to('how much did we make this month', toolsFor({ portal: 'va', fn: 'cs' })), 'denied');
    assert.equal(to('who is working today', toolsFor({ portal: 'va', fn: 'sales' })), 'denied');
    assert.equal(to('who is picking up tomorrow', toolsFor({ portal: 'va', fn: 'growth' })), 'denied');
  });

  const BOOKING = { found: true, booking_number: 'CC-10991', status: 'confirmed', renter: 'Maya Chen', car: '2023 Toyota Corolla', pickup_at: '2026-12-26T15:00:00Z', return_at: '2026-12-29T15:00:00Z', signed: false, id_verified: true, deposit_ok: true, needs: ['signature'], money: { total_cents: 45200, deposit_cents: 50000, pay: { open_cents: 45200, paid_cents: 0 }, later_open_cents: 0 } };
  const live = (model: AssistantModel, o: Partial<Deps> = {}) => deps(model, { today: T, look: async (kind) => (kind === 'booking' ? BOOKING : kind === 'guide' ? { rows: [{ slug: 'b', chapter: 'Bookings', title: 'Edit a booking', text: '1. Press **Extend**.\n2. Pick the day.' }] } : { rows: [] }), ops: async () => ({ rows: [] }), ...o });
  const says = (...steps: Step[]) => { let i = 0; return stub(() => steps[Math.min(i++, steps.length - 1)]!); };

  it('one fact of a booking is said in words without the model; an example car is never offered (7764)', async () => {
    const off = stub({ action: 'reply', reply: 'x' });
    const said = async (q: string) => (await ask(live(off).d, { text: q })).out.map((o) => (o as { text?: string }).text ?? '')[0];
    assert.equal(await said('is cc-10991 signed?'), 'No, the agreement of CC-10991 is not signed.');
    assert.equal(await said('is CC-10991 paid'), 'No, $452 is still to pay on CC-10991.');
    assert.equal(off.calls, 0);
    const paid = async (o: Record<string, unknown>) => ((await ask(live(off, { look: async () => ({ ...BOOKING, ...o, money: { ...BOOKING.money, pay: { open_cents: 0, paid_cents: 0 } } }) }).d, { text: 'is CC-10991 paid' })).out[0] as { text?: string }).text;
    assert.equal(await paid({ status: 'expired' }), undefined, 'an expired booking was never paid');
    assert.match(String(await paid({ bill_to: 'insurer' })), /insurer is billed/);
    assert.equal(await paid({ deposit_ok: false }), 'Yes, the rental of CC-10991 is paid. The deposit is not in yet.');
    for (const q of ['is the deposit paid on CC-10991', 'when was CC-10991 signed']) assert.equal(route(q, T, all)!.sure, false, q);
    const cars = [{ id: 'a', name: '2023 Toyota Corolla LE', plate: 'SMPL006', free: true }, { id: 'b', name: '2021 Kia Forte', free: true }];
    const d = live(off, { staff: async () => ({ cars }), find: async () => [{ vehicle_id: 'a', car: '2023 Toyota Corolla LE', car_status: 'available' }], look: async () => ({ rows: {}, not_ours: ['a'] }) }).d;
    assert.doesNotMatch(JSON.stringify([(await ask(d, { text: 'any corolla available from jan 3 to jan 6' })).out, (await ask(d, { text: 'who has the corolla' })).out]), /SMPL006|Corolla LE/);
    // a replacement car outside the fleet is found among the cars out
    const out = live(off, { find: async () => [], ops: async () => ({ out: [{ number: 'CC-10019', return_at: '2026-12-01T07:00:00Z', due: 'overdue', renter: { name: 'Maya Chen' }, car: { name: '2018 Mercedes-Benz C-Class C300' } }] }) }).d;
    assert.match(JSON.stringify((await ask(out, { text: 'who has the c300' })).out), /Maya Chen has it on CC-10019.*\(late\)/);
  });
  it('the answer is worded from what was read, over the facts; times are Toronto times', async () => {
    const m = says({ action: 'reply', reply: 'Not yet: Maya has not signed. $452 is still to pay.' });
    const r = await ask(live(m).d, { text: 'is CC-10991 ready to go out tomorrow' });
    assert.equal(m.calls, 1);
    assert.deepEqual(r.out.map((o) => o.type), ['text', 'results']);
    assert.match(JSON.stringify(r.out[1]), /Sat, Dec 26, 10:00 a\.m\..*not signed/);
    assert.deepEqual([r.tools, r.answered, r.by_code], [['booking'], true, true]);
  });
  it('an amount the database did not give is never shown', async () => {
    const r = await ask(live(says({ action: 'reply', reply: 'She owes $980.' })).d, { text: 'what does CC-10991 still owe us now' });
    assert.deepEqual(r.out.map((o) => o.type), ['results']);
    assert.equal(grounded('It is $1,250.50 for 3 days', '3 days, total $1,250.50'), true);
    assert.equal(grounded('It is $60', 'total $600'), false);
    for (const [r, k] of [['You have 7 pickups tomorrow', '3 pickups'], ['It is 45 dollars', '45 km'], ['It is $12', 'at 12:00 p.m.']] as const) assert.equal(grounded(r, k), false, r);
    assert.equal(grounded('1. Press Extend.\n2. Pick Dec 26.', 'Sat, Dec 26'), true);
  });
  it('the model that says it cannot is sent to the guide first; with the model away the guide\'s own steps show', async () => {
    const m = says({ action: 'reply', reply: "I can't do that." }, { action: 'reply', reply: 'Open the booking, press Extend and pick the day.' });
    const r = await ask(live(m).d, { text: 'renter wants two more days' });
    assert.equal((r.out[0] as { text: string }).text, 'Open the booking, press Extend and pick the day.');
    const off: AssistantModel = { name: 'fake', service: 'local', step: async () => ({ ok: false, reason: 'unavailable', message: 'down' }) };
    let looked = '';
    const base = live(off).d;
    const g = await ask({ ...base, look: async (kind, a) => { if (kind === 'guide') looked = String(a?.q); return base.look!(kind, a); } }, { text: 'how do I extend a rental' });
    assert.match(looked, /edit booking/, 'the guide part on editing a booking, not the weekly rentals');
    assert.equal((g.out[0] as { text: string }).text, '1. Press Extend.\n2. Pick the day.');
  });
  it('it looks up more than once, stops after four calls, and the same look-up twice ends it', async () => {
    let n = 0;
    const m = stub(() => ({ action: 'tool', tool: 'car', args: { car: `car ${n++}` } }));
    await ask(live(m).d, { text: 'compare all the cars for me' });
    assert.equal(m.calls, 4);
    const same = stub({ action: 'tool', tool: 'car', args: { car: 'tesla' } });
    await ask(live(same).d, { text: 'tell me about the tesla' });
    assert.equal(same.calls, 2);
    // a part the look-up does not have: the model corrects it, and staff never read "remove colour"
    let k = 0;
    const slip = stub(() => (k++ ? { action: 'tool', tool: 'car', args: { car: 'tesla' } } : { action: 'tool', tool: 'car', args: { car: 'tesla', colour: 'red' } }));
    assert.doesNotMatch(JSON.stringify((await ask(live(slip).d, { text: 'tell me about the tesla' })).out), /remove/);
  });
  it('the model reads no phone and no email, and a server that failed is not "nothing found"', async () => {
    let read = '';
    const m: AssistantModel = { name: 'fake', service: 'local', step: async (_s, turns) => { read = JSON.stringify(turns); return { ok: true, step: { action: 'reply', reply: 'Her number is on the card.' }, usage: { units: 1, unit: 'neurons' }, model: 'x' }; } };
    const r = await ask(live(m, { look: async () => ({ ...BOOKING, phone: '+1 416-555-0142', email: 'maya@example.com' }) }).d, { text: 'what is the phone number for CC-10991' });
    assert.doesNotMatch(read, /555|maya@/);
    assert.match(JSON.stringify(r.out), /416-555-0142/);
    const down = await ask(live(says({ action: 'tool', tool: 'car', args: { car: 'tesla' } }), { look: async () => { throw Object.assign(new Error('The server is busy (ref 1).'), { code: 'friendly' }); } }).d, { text: 'tell me about the tesla' });
    assert.deepEqual([down.out, down.answered], [[{ type: 'text', text: 'The server is busy (ref 1).' }], false]);
  });
  it('a refusal of the database reaches the answer, and nothing else is read in its place', async () => {
    const r = await ask(live(says({ action: 'reply', reply: 'x' }), { who: { portal: 'field' }, look: async () => { throw new Error('ERROR:  Field staff see the bookings of their own jobs'); } }).d, { text: 'CC-10991' });
    assert.deepEqual(r.out, [{ type: 'text', text: 'Field staff see the bookings of their own jobs' }]);
    assert.equal(r.answered, false);
  });
});

describe('everyday work, each a card first (REQ-1403, 7763)', () => {
  const RID = '11111111-1111-4111-8111-111111111111';
  const B = { found: true, booking_number: 'CC-10991', renter: 'Maya Chen', renter_id: RID, return_at: '2026-12-29T15:00:00Z', status: 'on_rent' };
  const edit = (after: number) => async () => ({ before: { billable_days: 3, total_cents: 45200 }, after: { billable_days: 5, total_cents: after }, result: { open_cents: 30000 } });
  const say = (tool: ToolName, args: Record<string, unknown>, o: Partial<Deps> = {}) => {
    const made: Array<{ name: string; args: Record<string, unknown>; summary: string }> = [];
    const d = deps(stub({ action: 'tool', tool, args }), { today: '2026-12-25', ops: async () => ({}), look: async (kind) => (kind === 'booking' ? B : kind === 'reply_to' ? { texts: true, last: { channel: 'sms' } } : kind === 'tasks' ? { rows: [{ id: 't1', title: 'Call Maya back', booking_number: 'CC-10991' }] } : {}),
      staff: edit(75200) as Deps['staff'], propose: async (p) => { made.push(p); return { id: 'a1', summary: p.summary }; }, ...o }).d;
    return ask(d, { text: 'please do it' }).then((r) => ({ out: r.out, made }));
  };
  it('a longer booking keeps its hour and shows the price before anything changes', async () => {
    const { out, made } = await say('change_return', { booking: 'CC-10991', return_at: '2026-12-31' });
    assert.deepEqual(made[0]!.args, { booking: 'CC-10991', changes: { return_at: '2026-12-31T10:00:00-05:00' }, was: B.return_at, total_cents: 75200, tell_renter: false });
    assert.match(made[0]!.summary, /^Extend booking CC-10991 for Maya Chen to .*Dec 31/);
    assert.match(JSON.stringify(out[0]), /\$752\.00.*\$300\.00/);
  });
  it('the renter is emailed about it only when the person asked for that', async () => {
    const { made } = await say('change_return', { booking: 'CC-10991', return_at: '2026-12-31', tell_renter: true });
    assert.equal(made[0]!.args.tell_renter, false);
    const with_ = async (text: string) => { const m: Array<Record<string, unknown>> = []; await ask(deps(stub({ action: 'tool', tool: 'change_return', args: { booking: 'CC-10991', return_at: '2026-12-31', tell_renter: true } }), { today: '2026-12-25', ops: async () => ({}), look: async (k) => (k === 'booking' ? B : { rows: [] }), staff: edit(75200) as Deps['staff'], propose: async (p) => { m.push(p.args); return { id: 'a1', summary: p.summary }; } }).d, { text }); return m[0]?.tell_renter; };
    assert.deepEqual([await with_('extend CC-10991 to dec 31 and email the renter'), await with_("extend CC-10991 to dec 31, don't email the renter")], [true, false]);
  });
  it('a booking that came back already is changed from its page', async () => {
    assert.equal((await say('change_return', { booking: 'CC-10991', return_at: '2026-12-31' }, { look: async () => ({ ...B, status: 'returned' }) })).made.length, 0);
  });
  it('more days for less money is never proposed', async () => {
    const { made } = await say('change_return', { booking: 'CC-10991', return_at: '2026-12-31' }, { staff: edit(0) as Deps['staff'] });
    assert.equal(made.length, 0);
  });
  it('a reply goes the way the renter last wrote, with its whole text on the card, and never with a phone number or an email', async () => {
    const { out, made } = await say('reply_renter', { booking: 'CC-10991', text: 'Your car is ready at 10.' });
    assert.deepEqual([made[0]!.name, made[0]!.args.by, made[0]!.args.renter_id], ['assistant_reply', 'sms', RID]);
    assert.match(JSON.stringify(out[0]), /Your car is ready at 10\./);
    for (const text of ['Call 416-555-0142', 'Write to a@b.ca']) assert.equal((await say('reply_renter', { booking: 'CC-10991', text })).made.length, 0, text);
  });
  it('a note and a finished task are cards; a task that is not finished, or two that fit, are not', async () => {
    assert.equal((await say('add_note', { booking: 'CC-10991', note: 'Wants a child seat' })).made[0]!.name, 'renter_note_add');
    assert.equal((await say('close_task', { task: 'call maya' })).made[0]!.name, 'task_complete');
    const look = (x: Record<string, unknown>): Partial<Deps> => ({ look: async (k) => (k === 'tasks' ? { rows: [{ id: 't1', title: 'Call Maya' }, ...((x.two ? [{ id: 't2', title: 'Call Mayank' }] : []))] } : x) });
    assert.equal((await say('close_task', { task: 'call' }, look({ problem: 'Record the payment first' }))).made.length, 0);
    assert.equal((await say('close_task', { task: 'call' }, look({ two: true }))).out[0]!.type, 'question');
    const twins: Partial<Deps> = { look: async (k, p) => (k === 'tasks' ? { rows: String(p.q).includes('(') ? [] : [{ id: 't1', title: 'Call back', booking_number: 'CC-10991' }, { id: 't2', title: 'Call back', booking_number: 'CC-10992' }] } : {}) };
    assert.equal((await say('close_task', { task: 'Call back (CC-10992)' }, twins)).made[0]!.args.id, 't2', 'the option chosen, not the first of the same title');
    assert.equal((await say('close_task', { task: 'Call back' }, twins)).out[0]!.type, 'question');
  });
  it('who may ask for them: field staff none, a reply and a new return only customer service, Sales and Admins', () => {
    const has = (w: Who, t: ToolName) => toolsFor(w).includes(t);
    for (const t of ['change_return', 'reply_renter', 'close_task', 'add_note'] as ToolName[]) { assert.ok(!has({ portal: 'field' }, t)); assert.ok(has({ portal: 'admin' }, t)); }
    for (const fn of ['fleet', 'finance', 'growth'] as const) assert.ok(!has({ portal: 'va', fn }, 'change_return') && !has({ portal: 'va', fn }, 'reply_renter'), fn);
  });
});
