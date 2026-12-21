import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, type AgentDeps, type ChatFacts, type Turn } from './agent.ts';
import { datesIn, nameIn, planStep, rangeIn } from './rules.ts';

// REQ-835: the live chat runs on plain code, no model. Price, dates, booking request and hand-over are the critical flow.
const FACTS: ChatFacts = {
  today: '2026-10-19', weekday: 'Monday',
  site: { brand: 'CarmaCars', city: 'Toronto', hours: 'Open 24 hours', reply: 'within 2 hours' },
  rules: { standard_min_age: 21, hst_bps: 1300 },
  fleet: [{ slug: 'toyota-corolla', name: '2023 Toyota Corolla LE', class: 'economy', seats: 5, transmission: 'Automatic', fuel: 'gasoline', daily_rate_cents: 5900, deposit_cents: 50000, vehicle_id: 'v1' },
          { slug: 'tesla-model-3', name: '2023 Tesla Model 3', class: 'premium', seats: 5, transmission: 'Automatic', fuel: 'electric', daily_rate_cents: 9900, deposit_cents: 100000, vehicle_id: 'v2' }],
  never_say: []
};
const QUOTE = { available: true, billable_days: 2, lines: [{ label: 'Rental charge', amount_cents: 11800 }], hst_cents: 1534, total_cents: 13334, deposit_cents: 50000 };
const calls: string[] = [];
const deps = (): AgentDeps => ({
  facts: FACTS, plan: planStep,
  quote: async (v, a, b) => { calls.push(`quote ${v} ${a} ${b}`); return QUOTE; },
  search: async () => { calls.push('search'); return [{ slug: 'toyota-corolla', make: 'Toyota', model: 'Corolla', vehicle_year: 2023, seats: 5, vehicle_class: 'economy', billable_days: 2, total_cents: 13334, deposit_cents: 50000, daily_rate_cents: 5900 }]; },
  lead: async (a) => { calls.push(`lead ${a.name} ${a.email} ${a.phone} ${a.car} ${a.pickup} ${a.return}`); return { ok: true, reference: 'LC-1' }; },
  instant: (d, t) => `${d}T${t}:00-04:00`
});

describe('dates', () => {
  it('reads ranges and relative days', () => {
    assert.deepEqual(rangeIn('dec 10 to 14', '2026-10-19'), { from: '2026-12-10', to: '2026-12-14' });
    assert.deepEqual(rangeIn('from 2026-11-02 until 2026-11-04', '2026-10-19'), { from: '2026-11-02', to: '2026-11-04' });
    assert.deepEqual(rangeIn('tomorrow for 3 days', '2026-10-19'), { from: '2026-10-20', to: '2026-10-23' });
    assert.deepEqual(datesIn('next friday', '2026-10-19'), ['2026-10-23']);
    assert.deepEqual(rangeIn('jan 3 to jan 5', '2026-12-20'), { from: '2027-01-03', to: '2027-01-05' });
  });
});

describe('chat in plain code', () => {
  it('quotes a named car on dates through the pricing tool, then asks for the details', async () => {
    calls.length = 0;
    const r = await runAgent(deps(), { history: [], text: 'How much is the Corolla from 2026-11-02 to 2026-11-04?' });
    assert.deepEqual(calls, ['quote v1 2026-11-02T10:00:00-04:00 2026-11-04T10:00:00-04:00']);
    assert.match(r.reply ?? '', /\$133\.34/);
    assert.match(r.reply ?? '', /estimate/);
    assert.equal(r.neurons, 0);
  });
  it('searches when no car is named, asks for dates when there are none', async () => {
    calls.length = 0;
    const a = await runAgent(deps(), { history: [], text: 'What do you have free dec 10 to 12?' });
    assert.deepEqual(calls, ['search']);
    assert.match(a.reply ?? '', /Corolla/);
    const b = await runAgent(deps(), { history: [], text: 'how much is the tesla' });
    assert.match(b.reply ?? '', /\$99\.00 a day/);
    assert.match(b.reply ?? '', /pickup and return dates/);
  });
  it('collects name, email and phone over turns, then starts the request', async () => {
    calls.length = 0;
    const h: Turn[] = [
      { sender: 'visitor', body: 'Tesla from 2026-11-02 to 2026-11-04' },
      { sender: 'ai', body: 'The 2023 Tesla Model 3 ... Want me to start a booking request (it is not a booking)? I need your full name, email and phone.', meta: { car: 'tesla-model-3' } }
    ];
    const a = await runAgent(deps(), { history: h, text: 'yes, I am Maya Chen, maya@example.test' });
    assert.ok(!calls.some((c) => c.startsWith('lead')));
    assert.match(a.reply ?? '', /phone number/);
    const h2: Turn[] = [...h, { sender: 'visitor', body: 'yes, I am Maya Chen, maya@example.test' }, { sender: 'ai', body: a.reply ?? '' }];
    const b = await runAgent(deps(), { history: h2, text: '416 555 0142' });
    assert.deepEqual(calls, ['lead Maya Chen maya@example.test 4165550142 tesla-model-3 2026-11-02 2026-11-04']);
    assert.match(b.reply ?? '', /not a booking/);
  });
  it('hands a question it does not understand to a person, and a complaint at once', async () => {
    const a = await runAgent(deps(), { history: [], text: 'can I bring my dog on a boat' });
    assert.equal(a.reply, undefined);
    assert.equal(a.handoff?.retry, true);
    const b = await runAgent(deps(), { history: [], text: 'this is a scam, I want my refund' });
    assert.ok(b.handoff?.escalation);
  });
});

describe('real visitor questions (Nov 14 to Dec 6) the assistant must hand to a person, never half-answer', () => {
  const toStaff = [
    'I have German Nummer', 'i’m flying into toronto from the US. can i rent a car in toronto?',
    'is unlimited mileage included and can I take it to Montreal, Quebec? what is the total price?',
    'I want to rent a car in Ottawa and drop it off in Toronto.', 'Send location and address numbers', 'I am waiting for confirmation',
    'my South Korean card keeps getting declined', 'How much is a deposit and can I rent a car if I’m 17 with a valid g2', 'Extra insurance for 19 yo'
  ];
  for (const t of toStaff) it(`hands over: ${t.slice(0, 50)}`, async () => {
    const r = await runAgent(deps(), { history: [], text: t });
    assert.equal(r.reply, undefined);
  });
});

describe('review fixes (names, young drivers, ordinary words)', () => {
  it('never invents a name from I\'m or it\'s unless a name was asked', () => {
    for (const t of ["I'm looking for a minivan", "it's for next week", "I'm good thanks", 'I am interested in the corolla']) assert.equal(nameIn(t, false), undefined);
    assert.equal(nameIn("I'm looking for a minivan", true), undefined);
    assert.equal(nameIn('my name is Maya Chen', false), 'Maya Chen');
    assert.equal(nameIn("I'm Maya Chen", true), 'Maya Chen');
  });
  it('sends under-21 drivers to a person but not ordinary words', async () => {
    const { needsPerson } = await import('./guardrails.ts');
    assert.equal(needsPerson("I'm 19, need an SUV"), true);
    assert.equal(needsPerson('under 21 can I rent'), true);
    assert.equal(needsPerson("that's fine thanks"), false);
  });
});

describe('a type the fleet does not have', () => {
  it('says so and offers the closest cars', async () => {
    const r = await runAgent(deps(), { history: [], text: "I'm looking for a minivan" });
    assert.match(r.reply ?? '', /no minivan available right now\. The closest we have: /);
    assert.match(r.reply ?? '', /Corolla|Model 3/);
    const s7 = await runAgent(deps(), { history: [], text: 'I need a 7 seater' });
    assert.match(s7.reply ?? '', /no 7-seat available/);
  });
});
