import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { policyReply } from './policy.ts';
import { runAgent, type AgentDeps, type ChatFacts } from './agent.ts';
import { planStep } from './rules.ts';

// REQ-1095: the questions real visitors asked on Dec 5 to 12 that went to a person with no answer.
const F: ChatFacts = {
  today: '2026-12-12', weekday: 'Saturday', site: { brand: 'CarmaCars', city: 'Toronto', hours: 'Open 24 hours' },
  rules: { min_age: 18, standard_min_age: 21, licences: ['G'], notice_minutes: 120, offer_hours: 24, hst_bps: 1300, cancellation: {} }, fleet: [], never_say: []
};
const ASKED: Array<[string, string]> = [
  ['Can I use the car I booked for Uber Eats deliveries?', 'rideshare'], ['Need car for uber', 'rideshare'],
  ['What if I have a licence from Calgary', 'licence_elsewhere'], ['I have German Nummer', 'licence_elsewhere'], ['i’m flying into toronto from the US. can i rent a car in toronto?', 'licence_elsewhere'],
  ['Hi I’m 18 I have g2 licence can I rent car?', 'young_licence'], ['Can I return the vehicle if the office is closed?', 'after_hours'],
  ['Could you please tell me how to cancel my request?', 'withdraw_request'], ['can I drive it to Montreal?', 'ontario_only']
];

describe('REQ-1095 code answers for questions that went to a person', () => {
  for (const [q, topic] of ASKED) it(q, () => {
    const r = policyReply(F, q);
    assert.ok(r, 'answered');
    assert.ok(r.topic.split('+').includes(topic), r.topic);
    assert.ok(!/\binsurance|coverage\b/i.test(r.reply));
  });
  it('a plain price question is not a policy question', () => { assert.equal(policyReply(F, 'How much is a Corolla for 3 days?'), null); });
  it('"fine" and "im 20 minutes away" are not topics', () => { assert.equal(policyReply(F, 'that is fine, im 20 minutes away'), null); });
  it('the agent answers it with no model and no hand-over', async () => {
    const deps = { facts: F, plan: planStep, quote: async () => ({ available: false }), search: async () => [], lead: async () => ({ ok: false }), instant: (d: string, t: string) => `${d}T${t}` } as unknown as AgentDeps;
    const r = await runAgent(deps, { history: [], text: 'Can I use the car I booked for Uber Eats deliveries?' });
    assert.equal(r.ok, true); assert.equal(r.handoff, undefined); assert.equal(r.model, 'policy'); assert.match(r.reply ?? '', /Rideshare and delivery/);
  });
});
