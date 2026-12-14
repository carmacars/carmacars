import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aiAnswer, runAgent, type AgentDeps, type ChatFacts, type Turn } from './agent.ts';
import { policyReply } from './policy.ts';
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
    'Send location and address numbers', 'I am waiting for confirmation',
    'my South Korean card keeps getting declined', 'Extra insurance for 19 yo'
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
  it('flags under-21 drivers for the rules but not ordinary words', async () => {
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

// REQ-1095 (was policy.test.ts)
// REQ-1095: the questions real visitors asked on Dec 5 to 12 that went to a person with no answer.
const PF: ChatFacts = {
  today: '2026-12-12', weekday: 'Saturday', site: { brand: 'CarmaCars', city: 'Toronto', hours: 'Open 24 hours' },
  rules: { min_age: 18, standard_min_age: 21, licences: ['G'], notice_minutes: 120, offer_hours: 24, hst_bps: 1300, cancellation: {} }, fleet: [], never_say: []
};
const POLICY_ASKED: Array<[string, string]> = [
  ['Can I use the car I booked for Uber Eats deliveries?', 'rideshare'], ['Need car for uber', 'rideshare'],
  ['What if I have a licence from Calgary', 'licence_elsewhere'], ['I have German Nummer', 'licence_elsewhere'], ['i’m flying into toronto from the US. can i rent a car in toronto?', 'licence_elsewhere'],
  ['Hi I’m 18 I have g2 licence can I rent car?', 'young_licence'], ['Can I return the vehicle if the office is closed?', 'after_hours'],
  ['Could you please tell me how to cancel my request?', 'withdraw_request'], ['can I drive it to Montreal?', 'ontario_only']
];

describe('REQ-1095 code answers for questions that went to a person', () => {
  for (const [q, topic] of POLICY_ASKED) it(q, () => {
    const r = policyReply(PF, q);
    assert.ok(r, 'answered');
    assert.ok(r.topic.split('+').includes(topic), r.topic);
    assert.ok(!/\binsurance|coverage\b/i.test(r.reply));
  });
  it('a plain price question is not a policy question', () => { assert.equal(policyReply(PF, 'How much is a Corolla for 3 days?'), null); });
  it('"fine" and "im 20 minutes away" are not topics', () => { assert.equal(policyReply(PF, 'that is fine, im 20 minutes away'), null); });
  it('the agent answers it with no model and no hand-over', async () => {
    const deps = { facts: PF, plan: planStep, quote: async () => ({ available: false }), search: async () => [], lead: async () => ({ ok: false }), instant: (d: string, t: string) => `${d}T${t}` } as unknown as AgentDeps;
    const r = await runAgent(deps, { history: [], text: 'Can I use the car I booked for Uber Eats deliveries?' });
    assert.equal(r.ok, true); assert.equal(r.handoff, undefined); assert.equal(r.model, 'policy'); assert.match(r.reply ?? '', /Rideshare and delivery/);
  });
});

describe('ai fallback', () => {
  const aiDeps = (ai: (s: string, u: string) => Promise<string | null>) => ({ facts: PF, plan: planStep, ai, quote: async () => ({ available: false }), search: async () => [], lead: async () => ({ ok: true }), instant: (d: string, t: string) => `${d}T${t}` });
  const askAi = (ai: (s: string, u: string) => Promise<string | null>, text = 'Do you sell winter tyres?') => runAgent(aiDeps(ai) as never, { history: [], text });
  it('sends a confident answer', async () => {
    const r = await askAi(async () => JSON.stringify({ confident: true, answer: 'Yes, our cars are fitted for the season.' }));
    assert.equal(r.model, 'ai-fallback'); assert.equal(r.handoff, undefined);
  });
  it('hands over when not confident, too slow, broken, or quoting an amount it was not given', async () => {
    for (const ai of [async () => JSON.stringify({ confident: false, answer: 'Maybe.' }), async () => null, async () => 'not json', async () => { throw new Error('x'); },
      async () => JSON.stringify({ confident: true, answer: 'Winter tyres cost $487.' })]) {
      const r = await askAi(ai); assert.ok(r.handoff, 'hand-over'); assert.equal(r.reply, undefined);
    }
  });
  it('never calls the model for a complaint or a payment', async () => {
    let called = false;
    const r = await askAi(async () => { called = true; return null; }, 'I want a refund, this is a scam');
    assert.equal(called, false); assert.ok(r.handoff);
  });
  it('is skipped without a model', async () => assert.equal(await aiAnswer({ facts: PF } as never, { history: [], text: 'x' }), null));
});

describe('REQ-1145: a make or class asked for narrows the list', () => {
  const rows = [{ slug: 'toyota-corolla', make: 'Toyota', model: 'Corolla', vehicle_year: 2023, seats: 5, vehicle_class: 'economy', billable_days: 2, total_cents: 13334, deposit_cents: 50000, daily_rate_cents: 5900 },
    { slug: 'tesla-model-3', make: 'Tesla', model: 'Model 3', vehicle_year: 2023, seats: 5, vehicle_class: 'premium', billable_days: 2, total_cents: 23334, deposit_cents: 100000, daily_rate_cents: 9900 }];
  const after = (text: string) => planStep(FACTS, { history: [], text }, { rows: { rows, from: '2026-11-02', to: '2026-11-04' } });
  it('lists only the make named', () => {
    const r = after('Tesla');
    assert.match(r.reply ?? '', /Tesla Model 3/); assert.doesNotMatch(r.reply ?? '', /Corolla/);
  });
  it('says plainly when no car of that make is free, then the nearest', () => {
    const f = { ...FACTS, fleet: [...FACTS.fleet, { ...FACTS.fleet[0]!, slug: 'bmw-x5', name: '2022 BMW X5', vehicle_id: 'v3' }] };
    const r = planStep(f, { history: [], text: 'Bmw' }, { rows: { rows, from: '2026-11-02', to: '2026-11-04' } });
    assert.match(r.reply ?? '', /^No BMW is free from 2026-11-02 to 2026-11-04/);
  });
  it('lists only the class named', () => assert.doesNotMatch(after('premium?').reply ?? '', /Corolla/));
});

describe('REQ-1153: answer the question asked, never repeat the pitch', () => {
  const history: Turn[] = [
    { sender: 'visitor', body: 'Tell me about the Tesla Model 3' },
    { sender: 'ai', body: 'Good pick. 2023 Tesla Model 3 (5 seats, premium) from $99.00 a day, Deposit $1,000.00. What are your pickup and return dates?', meta: { car: 'tesla-model-3' } }
  ];
  it('"can you call" is a callback, not the car pitch', async () => {
    const r = await runAgent(deps(), { history, text: 'Can you call' });
    assert.equal(r.reply, undefined);
    assert.equal(r.handoff?.escalation, 'callback');
  });
  it('callback wordings', async () => {
    for (const t of ['call me please', 'Can someone call me?', 'can I call you', 'what is your phone number', 'give me a call', 'can you phone me back']) {
      const r = await runAgent(deps(), { history: [], text: t });
      assert.equal(r.handoff?.escalation, 'callback', t);
    }
    for (const t of ['how much is the corolla', 'what is the deposit']) {
      const r = await runAgent(deps(), { history: [], text: t });
      assert.notEqual(r.handoff?.escalation, 'callback', t);
    }
  });
  it('an unrelated message does not repeat the car pitch', () => {
    const s = planStep(FACTS, { history, text: 'hmm ok' });
    assert.notEqual(s.action === 'reply' && /from \$99\.00 a day/.test(s.reply ?? ''), true);
  });
  it('the same reply twice in a row is replaced', () => {
    const h: Turn[] = [{ sender: 'ai', body: 'Hello! I can give you a price, check which cars are free on your dates, or start a booking request. Which car and dates?' }];
    const s = planStep(FACTS, { history: h, text: 'hi' });
    assert.equal(s.action, 'reply');
    assert.match(s.reply ?? '', /repeat myself/);
  });
});
