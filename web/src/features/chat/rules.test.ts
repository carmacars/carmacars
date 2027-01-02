import { describe, it } from 'node:test';
import { escalationFor, isOwnBooking } from './guardrails.ts';
import assert from 'node:assert/strict';
import { aiAnswer, knownAnswer, ownAiAnswer, ownAiFits, runAgent, type AgentDeps, type ChatFacts, type Turn } from './agent.ts';
import { policyReply } from './policy.ts';
import { handoffFor } from './reply-path.ts';
import { datesIn, nameIn, planStep, rangeIn, readAsk, seatsIn, slotsOf } from './rules.ts';
import { datesAsk, typeAsk, typesOf, withoutCarLines } from './ui.ts';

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
    // REQ-1529: a birth date, a licence's dates and a day that just passed are no trip a year away; an end before its start is asked about
    assert.deepEqual(rangeIn('born dec 5 1998, i need a car jan 9 to 11', '2027-01-01'), { from: '2027-01-09', to: '2027-01-11' });
    assert.deepEqual(rangeIn('licence expires jan 20 2028. jan 5 to jan 7', '2027-01-01'), { from: '2027-01-05', to: '2027-01-07' });
    for (const yes of ['for my birthday jan 9 to 11', 'born 1990, jan 9 to 11', 'dob 1998-12-05 1/9 to 1/11', 'is insurance valid jan 9 to 11', 'my licence expires 2028 jan 9 to jan 11'])
      assert.deepEqual(rangeIn(yes, '2027-01-01'), { from: '2027-01-09', to: '2027-01-11' }, yes);
    for (const no of ['dec 5', 'dob 12/10/1998', '12/10 to 12/12']) assert.deepEqual(datesIn(no, '2026-12-31').filter((d) => d > '2027-06-01'), [], no);
    assert.equal(rangeIn('jan 31 till jan 2', '2026-12-31'), null);
    assert.deepEqual(rangeIn('return jan 5, pick up jan 2', '2026-12-31'), { from: '2027-01-02', to: '2027-01-05' });
  });
  it('reads dates written with slashes, and no fraction or 24/7 as a date (REQ-1145)', () => {
    assert.deepEqual(rangeIn('Pickup date 12/23/2026.  Return date 12/30/2026', '2026-12-22'), { from: '2026-12-23', to: '2026-12-30' });
    assert.deepEqual(rangeIn('23/12/2026 - 30/12/26', '2026-12-22'), { from: '2026-12-23', to: '2026-12-30' });
    assert.deepEqual(rangeIn('12/23 to 1/2', '2026-12-22'), { from: '2026-12-23', to: '2027-01-02' });
    assert.deepEqual(datesIn('is the tank 1/2 or 3/4 full', '2026-12-22'), []);
    assert.deepEqual(datesIn('from 23rd December 2026', '2026-12-22'), ['2026-12-23']);
    for (const no of ['are you open 24/7', 'call 416/555/1234', 'is it 1/2 price']) assert.deepEqual(datesIn(no, '2026-12-22'), [], no);
  });
});

describe('chat in plain code', () => {
  it('keeps the pickup day a visitor gave and asks only for the return, then quotes (REQ-1145, LC-1822)', async () => {
    const say = (body: string): Turn => ({ sender: 'visitor', body });
    const h = [say('Corolla, from 23rd December 2026')];
    const one = await runAgent(deps(), { history: [], text: h[0]!.body, email: 'a@b.ca' });
    assert.match(one.reply!, /Dec 23.*What day will you bring the car back/);
    calls.length = 0;
    const two = await runAgent(deps(), { history: [...h, { sender: 'ai', body: one.reply! }], text: 'Return date 12/30/2026', email: 'a@b.ca' });
    assert.deepEqual(calls, ['quote v1 2026-12-23T10:00:00-04:00 2026-12-30T10:00:00-04:00']);
    assert.match(two.reply!, /\$133\.34/);
  });
  it('prices a named car on dates before any policy answer, and answers a policy question while a person is awaited (REQ-1145)', async () => {
    calls.length = 0;
    const text = 'I want the Toyota Corolla from December 24 to December 26. Pickup at 10 AM and return at 10 AM. Is it available?';
    await runAgent({ ...deps(), read: readAsk }, { history: [], text });
    assert.equal(calls.length, 1);
    assert.match(knownAnswer(FACTS, { history: [], text: 'I just wanted to know if I could use a debit card to pay the deposit instead of a credit card because I don\'t have one in my name.' })?.reply ?? '', /e-Transfer|card/);
    assert.equal(knownAnswer(FACTS, { history: [], text: 'okay so where is he' }), null);
    // the visitor's own case waits for the person
    for (const text of ['Why was my deposit taken twice?', 'Where is my deposit?', 'you charged my credit card twice', 'I got a parking ticket', 'I still haven\'t received the deposit back']) assert.equal(knownAnswer(FACTS, { history: [], text }), null, text);
    assert.equal(knownAnswer(FACTS, { history: [], text: 'No one contacted me yet' })?.topic, 'offer_status');
    assert.equal(planStep(FACTS, { history: [], text: 'Yes' }).action, 'reply');
    // one date said to be the return is not taken for the pickup
    assert.match((planStep(FACTS, { history: [], text: 'return date 2026-12-30' }) as { reply: string }).reply, /^Return on Dec 30/);
    assert.match((planStep(FACTS, { history: [], text: 'pickup 2026-12-30' }) as { reply: string }).reply, /^Pickup on Dec 30/);
  });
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
    const a = await runAgent(deps(), { history: [], text: 'what is the weather like on mars' });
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
    assert.match(r.reply ?? '', /no minivan available right now\. The closest we have:\n\u2022 /);
    assert.match(r.reply ?? '', /Corolla|Model 3/);
    const s7 = await runAgent(deps(), { history: [], text: 'I need a 7 seater' });
    assert.match(s7.reply ?? '', /no 7-seat car available/);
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
  it('REQ-1409: never passes on a promise of free days, a credit or a refund', async () => {
    const say = (answer: string) => aiAnswer({ facts: PF, ai: async () => JSON.stringify({ confident: true, answer }) } as never, { history: [], text: 'the car had a problem' });
    assert.equal(await say('You will not be charged for those days.'), null);
    assert.ok(await say('Please tell us what happened and where the car is.'));
  });
  it('REQ-1557: a renter\'s plain question is answered from their booking; anything not on it, and anything to do, is an agent\'s', async () => {
    const b = { live: true, car: 'Honda Civic', pickup: 'Sat Dec 26 at 4:00 pm', return: 'Wed Dec 30 at 10:00 am', pickup_place: '1571 The Queensway, Unit D', owed_cents: 12050 };
    let seen = '';
    const say = (answer: string, text = 'hey is it still saturday at the same place?') => ownAiAnswer({ facts: { ...PF, known: [{ topic: 'Return', ask: 'Where is the unit?', answer: 'At the back.' }] }, ai: async (_s: string, u: string) => { seen = u; return JSON.stringify({ confident: true, answer }); } } as never, text, b);
    assert.match((await say('Yes, Saturday Dec 26 at 4:00 pm at 1571 The Queensway, Unit D.')) ?? '', /4:00 pm/);
    assert.match(seen, /Where is the unit\? -> At the back\./);   // REQ-1561
    for (const bad of ['Yes, at 5:00 pm.', 'Yes, on Sunday Dec 27.', 'Yes, and $99.00 is left to pay.', 'Yes, and we will refund the last day.', 'Yes, at 16:00.', 'Yes, tomorrow at noon.']) assert.equal(await say(bad), null, bad);
    for (const t of ['When do I get my refund?', 'Can I extend it?', 'I am here, where are you?', 'The tire light is on, what now?', 'My wife drives too', 'Can you change the time?', 'Can I come at 7?']) assert.equal(ownAiFits(t), false, t);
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
    assert.match(r.reply ?? '', /^No BMW is available from Nov 2 to Nov 4/);
  });
  it('lists only the class named', () => assert.doesNotMatch(after('premium?').reply ?? '', /Corolla/));
});

describe('REQ-1158: answer the question asked, never repeat the pitch', () => {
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
    const h: Turn[] = [{ sender: 'ai', body: 'Hello! I can give you a price, check which cars are available on your dates, or start a booking request. Which car and dates?' }];
    const s = planStep(FACTS, { history: h, text: 'hi' });
    assert.equal(s.action, 'reply');
    assert.match(s.reply ?? '', /I am here/);
  });
  it('the same answer behind another opener is the same answer: the model, or a person', async () => {
    const q = 'Can I take it to the USA?', d = { ...deps(), facts: BANK_FACTS };
    const first = (await runAgent(d, { history: [], text: q })).reply!;
    const bare = first.replace(/^(Good question|Happy to help|Sure)\. /, '');
    for (const body of [first, `Good question. ${bare}`, `Sure. ${bare}`, `CarmaCars automatic reply: ${bare}`]) {
      const r = await runAgent(d, { history: [{ sender: 'ai', body }], text: q });
      assert.deepEqual([r.reply, r.handoff?.escalation], [undefined, 'repeat'], body);
      assert.equal(knownAnswer(BANK_FACTS, { history: [{ sender: 'ai', body }], text: q }), null, body);
    }
    const ai = { ...d, ai: async () => JSON.stringify({ confident: true, answer: 'The car stays in Ontario for the whole rental.' }) };
    assert.match((await runAgent(ai, { history: [{ sender: 'ai', body: first }], text: q })).reply!, /whole rental/);
    assert.ok((await runAgent(d, { history: [{ sender: 'ai', body: first }], text: 'are pets allowed' })).reply, 'another question is answered');
    const said = planStep(FACTS, { history: [], text: 'do you have a minivan' }).reply!;
    assert.equal(planStep(FACTS, { history: [{ sender: 'ai', body: `Sure. ${said}` }], text: 'do you have a minivan' }).action, 'handoff');
  });
  it('"mercedes" names Mercedes-Benz', () => {
    const f = { ...FACTS, fleet: [...FACTS.fleet, { ...FACTS.fleet[0]!, slug: 'mercedes-benz-c-class', name: '2023 Mercedes-Benz C-Class', vehicle_id: 'v9' }] };
    const s = planStep(f, { history: [], text: 'do you have a mercedes c300' });
    assert.equal(s.action, 'reply');
    assert.match(s.reply ?? '', /Mercedes-Benz C-Class/);
  });
});

// REQ-1158: the question bank. Every kind of question a renter realistically asks, the intent it must reach, and a warm answer
// that passes the reply rules (no amount, no insurance words, no promise).
const BANK_FACTS: ChatFacts = { ...PF, rules: { ...PF.rules, max_days: 30, max_additional_drivers: 4, cancellation: { early_hours: 48, early_bps: 10000, late_hours: 24, mid_bps: 5000, late_bps: 0 } },
  site: { brand: 'CarmaCars', city: 'Toronto', hours: 'Open 24 hours', reply: 'within 2 hours' }, pay: { card_on: false, offline_multiplier: 1, release_days: 7 },
  fleet: [{ slug: 'toyota-corolla', name: '2023 Toyota Corolla LE', class: 'economy', seats: 5, transmission: 'Automatic', fuel: 'gasoline', daily_rate_cents: 5900, deposit_cents: 50000, vehicle_id: 'v1' }] };
const BANK: Array<[string, string]> = [
  ['Can you call', 'esc:callback'], ['call me', 'esc:callback'], ['Can I call you?', 'esc:callback'], ['what is your phone number', 'esc:callback'], ['can someone phone me back', 'esc:callback'],
  ['I want to talk to a human', 'esc:person'], ['speak to a manager', 'esc:person'],
  ['Do I need my own insurance?', 'esc:insurance'], ['is coverage included', 'esc:insurance'], ['I had an accident', 'esc:damage'], ['the car broke down', 'esc:damage'],
  ['I want a refund', 'esc:payment'], ['my card was declined', 'esc:payment'], ['this is a scam', 'esc:complaint'], ['I will sue', 'esc:legal'],
  ['Can I take it to the USA?', 'policy:ontario_only'], ['can I drive to Quebec', 'policy:ontario_only'], ['is the border ok', 'policy:ontario_only'],
  ['I have a G2, can I rent', 'policy:young_licence'], ['how old do I have to be', 'faq:requirements'], ['I am 19', 'policy:young_licence'], ['under 25 fee?', 'policy:young_licence'],
  ['can I use my international licence', 'policy:licence_elsewhere'], ['I am a tourist visiting Toronto', 'policy:licence_elsewhere'], ['licence from India', 'policy:licence_elsewhere'],
  ['What is the deposit', 'faq:deposit'], ['how do I get my deposit back', 'faq:deposit'],
  ['Do you take e-transfer', 'policy:payment_method'], ['can I pay with credit card', 'policy:payment_method'], ['how do I pay', 'policy:payment_method'], ['do you accept cash', 'policy:payment_method'],
  ['when do I pay', 'policy:when_pay'], ['am I charged upfront', 'policy:when_pay'],
  ['Do you deliver to the airport', 'faq:delivery'], ['can you drop it at my house', 'faq:delivery'],
  ['can I pick up at 3am', 'policy:after_hours'], ['office is closed can I return', 'policy:after_hours'],
  ['how many km are included', 'policy:kilometres'], ['is mileage unlimited', 'policy:kilometres'],
  ['do I need to fill the tank', 'policy:fuel'], ['what if I return it with less gas', 'policy:fuel'], ['how do I charge the electric car back', 'policy:fuel'],
  ['are tolls included', 'policy:tolls'], ['what about the 407', 'policy:tolls'], ['who pays for parking tickets', 'policy:tolls'],
  ['can I extend my rental', 'policy:extension'], ['I need it a bit longer', 'policy:extension'], ['can I add a day', 'policy:extension'],
  ['how do I cancel', 'faq:cancellation'], ['cancel my request', 'policy:withdraw_request'],
  ['is there a late fee', 'policy:late_return'], ['what if I am running late', 'policy:late_return'],
  ['is smoking allowed', 'policy:smoking'], ['can I vape in the car', 'policy:smoking'],
  ['can I bring my dog', 'policy:pets'], ['are pets allowed', 'policy:pets'],
  ['can my wife drive too', 'policy:additional_driver'], ['add an additional driver', 'policy:additional_driver'], ['who can drive the car', 'policy:additional_driver'],
  ['can I use it for Uber', 'policy:rideshare'], ['I want to do DoorDash', 'policy:rideshare'], ['can I rent it out on Turo', 'policy:turo'],
  ['do you have winter tires', 'policy:seasonal_extras'], ['need a baby seat', 'policy:seasonal_extras'],
  ['any discounts?', 'policy:discounts'], ['do you have a promo code', 'policy:discounts'], ['can you do a better price', 'policy:discounts'], ['student discount', 'policy:discounts'],
  ['where are you located', 'policy:location'], ['what is your address', 'policy:location'], ['do you serve Mississauga', 'policy:location'],
  ['what are your hours', 'faq:hours'], ['when are you open', 'faq:hours'],
  ['where is my offer', 'policy:offer_status'], ['I still have not heard back', 'policy:offer_status'], ['how long until you reply', 'policy:offer_status'],
  ['what do I need to bring', 'policy:what_to_bring'], ['do I need my passport', 'policy:what_to_bring'],
  ['is the car tracked', 'policy:tracking'], ['do you have GPS trackers', 'policy:tracking'],
  ['what is the longest I can rent', 'policy:max_days'], ['maximum rental days', 'policy:max_days'],
  ['can I change my dates', 'policy:change_booking'], ['I need to reschedule my pickup', 'policy:change_booking'],
  ['I lost the key', 'policy:lost_key'], ['do I have to clean the car', 'policy:cleaning'],
  ['can I tow a trailer', 'policy:not_allowed'], ['can I go off road', 'policy:not_allowed'],
  ['can I list my car with you', 'policy:list_my_car'], ['are you hiring', 'policy:jobs'], ['is carmacars legit', 'policy:about_us'],
  ['how does booking work', 'faq:booking'], ['how do I rent a car', 'faq:booking']
];
async function routeOf(q: string): Promise<string> {
  const d = { facts: BANK_FACTS, plan: planStep, quote: async () => ({ available: false }), search: async () => [], lead: async () => ({ ok: false }), instant: (a: string, t: string) => `${a}T${t}` } as unknown as AgentDeps;
  const r = await runAgent(d, { history: [], text: q });
  if (r.handoff?.escalation) return `esc:${r.handoff.escalation}`;
  if (r.model === 'policy' || r.model === 'faq') return `${r.model}:${r.meta.faq}`;
  return r.handoff ? 'handoff' : 'plan';
}
describe('REQ-1158 question bank', () => {
  for (const [q, want] of BANK) it(`${q} -> ${want}`, async () => {
    const got = await routeOf(q);
    assert.ok(got === want || got.split(':')[0] === want.split(':')[0] && got.split(':')[1]!.split('+').includes(want.split(':')[1]!), `${q}: got ${got}`);
  });
  it('every topic answer passes the reply rules and stays warm and short', async () => {
    const { POLICY_TOPICS } = await import('./policy.ts');
    const { checkReply } = await import('./guardrails.ts');
    const { replyContext } = await import('./agent.ts');
    for (const [name, , say] of POLICY_TOPICS) {
      const c = checkReply(say(BANK_FACTS), replyContext(BANK_FACTS, [], []));
      assert.ok(c.ok, `${name}: ${c.ok ? '' : c.reason}`);
      assert.ok(say(BANK_FACTS).length < 420 && !/\$|@|\d{3}[- ]\d{4}/.test(say(BANK_FACTS)), `${name}: long, or an amount, address or number`);
    }
    assert.ok(POLICY_TOPICS.length >= 30);
  });
});

describe('REQ-1158 live check fixes', () => {
  it('a smoking or pets answer is one clean answer: no doubled opener, no dates pitch', () => {
    for (const q of ['is smoking allowed', 'can I bring my dog']) {
      const r = policyReply(BANK_FACTS, q)!;
      assert.ok(r && !/Thanks for asking first/.test(r.reply) && !/Tell me your dates/.test(r.reply), r.reply);
    }
  });
});

// REQ-1316: what real visitors wrote in December that got a wrong or an empty answer. One table a fault.
const NOW = '2026-12-22';
const car = (slug: string, name: string, seats: number, daily: number, cls: string, o: Record<string, unknown> = {}) => ({ slug, name, class: cls, seats, transmission: 'Automatic', fuel: 'gasoline', daily_rate_cents: daily, deposit_cents: 50000, vehicle_id: `v-${slug}`, km_per_day: 200, overage_cents_per_km: 50, ...o });
const F16: ChatFacts = { ...BANK_FACTS, today: NOW, weekday: 'Tuesday', fleet: [car('kia-forte', '2021 Kia Forte', 5, 5500, 'economy'), car('ford-mustang', '2019 Ford Mustang', 4, 12000, 'sport'),
  car('hyundai-santa-fe', '2022 Hyundai Santa Fe', 5, 9000, 'suv'), car('dodge-caravan', '2019 Dodge Grand Caravan', 7, 8500, 'van'), car('cadillac-escalade', '2023 Cadillac Escalade', 7, 30000, 'suv', { km_per_day: 150 })] as ChatFacts['fleet'] };
const ROWS = F16.fleet.map((c) => { const [year, make, ...model] = c.name.split(' '); return { slug: c.slug, make: make!, model: model.join(' '), vehicle_year: Number(year), seats: c.seats, vehicle_class: c.class, billable_days: 3, total_cents: c.daily_rate_cents! * 3, deposit_cents: 50000, daily_rate_cents: c.daily_rate_cents! }; });
/** Plays a conversation the way the database does (the history already holds the message being answered) and returns the replies. */
async function talk(...said: string[]) {
  const seen: Array<Record<string, unknown>> = [], history: Turn[] = [], out: string[] = [];
  const d = { facts: F16, plan: planStep, read: readAsk, quote: async () => ({ ...QUOTE, billable_days: 3, km_allowance_total: 600 }), lead: async () => ({ ok: true, reference: 'LC-1' }), instant: (a: string, t: string) => `${a}T${t}`,
    search: async (_a: string, _b: string, f: Record<string, unknown>) => { seen.push(f); return ROWS.filter((r) => r.seats >= Number(f.seats_min ?? 0)); } } as unknown as AgentDeps;
  for (const text of said) {
    history.push({ sender: 'visitor', body: text });
    const r = await runAgent(d, { history: [...history], text });
    if (r.reply) history.push({ sender: 'ai', body: r.reply, meta: r.meta as Record<string, unknown> });
    out.push(r.reply ?? `[${r.handoff?.escalation ?? 'person'}]`);
  }
  return { out, last: out.at(-1)!, seen };
}

describe('REQ-1316: dates, seats, names, yes and thanks, kilometres, returns', () => {
  it('reads a list of days, a range and a length', () => {
    for (const [text, from, to] of [
      ['24,25,26 december 2026', '2026-12-24', '2026-12-26'], ['december 24, 25 and 26', '2026-12-24', '2026-12-26'], ['24-26 dec', '2026-12-24', '2026-12-26'],
      ['dec 27 for 3 days', '2026-12-27', '2026-12-30'], ['dec 27 for 1 days', '2026-12-27', '2026-12-28'], ['28 dec till 2 jan', '2026-12-28', '2027-01-02']
    ] as const) assert.deepEqual(rangeIn(text, NOW), { from, to }, text);
  });
  it('reads the seats asked for and never lists a smaller car, with the dates and seats kept on a follow-up', async () => {
    for (const [text, n] of [['fit 6 passengers', 6], ['7 seater', 7], ['we are 6 people', 6], ['2 adults 3 kids', 5]] as const) assert.equal(seatsIn(text), n, text);
    const a = await talk('something that fits 6 passengers dec 27 to dec 30', 'an SUV please');
    assert.equal(a.seen[0]!.seats_min, 6);
    for (const r of a.out) { assert.match(r, /Escalade/); assert.doesNotMatch(r, /Forte|Santa Fe|Mustang/); }
    assert.match((await talk('do you have a 12 seater')).last, /no 12-seat/);
  });
  it('knows short makes and small slips, and says so when we do not have the model', async () => {
    for (const [text, slug] of [['escalade', 'cadillac-escalade'], ['mustnag', 'ford-mustang'], ['hyundia santa fe', 'hyundai-santa-fe'], ['esclade', 'cadillac-escalade']] as const)
      assert.deepEqual(slotsOf(F16, { history: [], text }).car?.slug, slug, text);
    for (const t of ['Chevy camaro', 'do you have a camero']) assert.match((await talk(t)).last, /Camaro[\s\S]*Mustang/, t);
  });
  it('never writes a date as 2026-12-27 and never cuts a model name', async () => {
    const { last } = await talk('what is free dec 27 to dec 30');
    assert.match(last, /Dec 27 to Dec 30/); assert.match(last, /Santa Fe/); assert.doesNotMatch(last, /2026-\d\d-\d\d/);
  });
  it('"yes" answers the question just asked, thanks gets a short closing, neither goes to a person', async () => {
    assert.match((await talk('Kia Forte dec 27 to dec 30', 'Yes')).last, /full name/);
    for (const t of ['okay thanks', 'thank you', 'nvm']) { const { last } = await talk('Kia Forte dec 27 to dec 30', t); assert.doesNotMatch(last, /^\[/, t); assert.ok(last.length < 260, last); }
  });
  it('keeps a name given on its own line for the booking request', async () => {
    assert.match((await talk('Kia Forte dec 27 to dec 30', 'yes', 'sam lee', 'sam.lee@example.test 647-555-0199')).last, /LC-1|not a booking/);
    assert.match((await talk('Camaro dec 27 to dec 30', 'ok book it')).last, /still need which car/);
  });
  it('a model we have several of is shown to choose from, never "which car", and the same answer twice goes to a person with an apology (LC-1838, LC-1850)', async () => {
    const two = { ...F16, fleet: [...F16.fleet, car('kia-forte-2', '2023 Kia Forte GT', 5, 6500, 'economy')] as ChatFacts['fleet'] };
    const dates = 'pick up dec 27 to dec 30';
    const first = planStep(two, { history: [], text: 'A Kia Forte was free for dec 27, I would like to book it' });
    assert.match(first.reply!, /Pickup on Dec 27.*Kia Forte.*bring the car back/);
    const list = planStep(two, { history: [{ sender: 'visitor', body: dates }], text: 'Kia Forte, I want to book' });
    assert.equal(list.action, 'search_cars');
    const said = planStep(F16, { history: [], text: 'do you have a minivan' }).reply!;
    const again = await runAgent({ ...deps(), facts: F16, plan: planStep }, { history: [{ sender: 'ai', body: said }], text: 'do you have a minivan' });
    assert.equal(again.handoff?.escalation, 'repeat');
    const h = handoffFor(again);
    assert.match(h.hold!, /^Sorry/); assert.equal(h.holdAlways, true); assert.equal(h.escalate, false);
  });
  it('answers kilometres from the car, and a return from the site rules', async () => {
    assert.match((await talk('how many km do i get with the escalade')).last, /150/);
    assert.match((await talk('Kia Forte dec 27 to dec 30', 'how many km')).last, /600|200/);
    for (const t of ['how do i return it', 'can i return it in another city']) assert.doesNotMatch((await talk(t)).last, /^\[/, t);
  });
  it('"call me asap" is a callback, and a message about their own booking goes to a person', async () => {
    for (const t of ['Call me asap', 'I need someone to call me asap plz', 'can u call me', 'no one is answering the phone']) assert.equal((await talk(t)).last, '[callback]', t);
    assert.equal((await talk('I think I booked it for 25-26')).last, '[own]');
    // a call refused, a car count, a new booking and "last week" are none of these
    for (const [t, why] of [["please don't call me, email is fine", null], ['no phone call please', null], ['do you have a number of cars?', null], ['can you text me the price', null], ['they never call me back', 'callback'], ["why don't you call me", 'callback'],
      ['I arrived last week and need a car', null], ['i arrived', 'pickup'], ['i am at your location, I had an accident', 'damage']] as const) assert.equal(escalationFor(t), why, t);
    for (const t of ['do I need to get approved before booking?', 'do you need a password to book?', 'i want to make my reservation for dec 27']) assert.equal(isOwnBooking(t), false, t);
    assert.equal(isOwnBooking('I forgot my password'), true);
    assert.match((await talk('I only have a debit card')).last, /debit card|e-Transfer/);
  });
});

// REQ-1429: the cards and buttons under an answer
describe('car cards in the chat', () => {
  it('shows the free cars as cards with their totals, leaves out a car turned down, and keeps a named one', async () => {
    const one = await runAgent(deps(), { history: [], text: 'what is free from Nov 2 to Nov 4?', email: 'a@b.ca' });
    assert.deepEqual(one.meta.ui?.cars, [{ slug: 'toyota-corolla', total_cents: 13334, days: 2, deposit_cents: 50000 }]);
    const list = await runAgent(deps(), { history: [], text: 'what cars do you have?', email: 'a@b.ca', passed: ['toyota-corolla'] });
    assert.deepEqual(list.meta.ui, { cars: [{ slug: 'tesla-model-3' }], ask: ['dates'] });
    const named = await runAgent(deps(), { history: [], text: 'price of the Toyota Corolla?', email: 'a@b.ca', passed: ['toyota-corolla'] });
    assert.equal(named.meta.ui?.cars?.[0]?.slug, 'toyota-corolla');
    const none = await runAgent(deps(), { history: [], text: 'what cars do you have?', email: 'a@b.ca', passed: ['toyota-corolla', 'tesla-model-3'] });
    assert.equal(none.meta.ui?.cars, undefined);
    assert.match(none.reply ?? '', /said no to every car/);
    assert.match(withoutCarLines('Free:\n\u2022 a\n\u2022 and 3 more\nTell me.', { cars: [{ slug: 'x', name: 'x', daily_cents: 1 }] }), /And 3 more cars\./);
  });
  it('says for a tapped button what the planner reads: the car type and the picked dates', () => {
    const types = typesOf(FACTS.fleet);
    assert.deepEqual(types, ['Economy', 'Electric']);
    for (const t of types) assert.equal(planStep(FACTS, { history: [], text: typeAsk(t) }).action, 'reply', t);
    assert.deepEqual(rangeIn(datesAsk('2027-01-04', '2027-01-06'), '2026-12-26'), { from: '2027-01-04', to: '2027-01-06' });
  });
});
