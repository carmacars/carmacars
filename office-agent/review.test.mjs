// REQ-1530: the daily second reader of the agents' messages
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knowledgeWords, parseReviews, quiz, review, reviewPrompt } from './review.mjs';

const cases = [{ key: 'r:1@2027-01-01', talk: [] }, { key: 'r:2@2027-01-01', talk: [] }];
const line = (x) => `I read both.\nREVIEWS ${JSON.stringify(x)}`;
const status = (o = {}) => () => ({ ...ok, ...o });
const ok = { paused: false, dayOver: false, dayNear: false, left: 3 };

test('only known conversations and whole lines are kept', () => {
  assert.deepEqual(parseReviews(line([{ key: 'r:1@2027-01-01', ok: true }, { key: 'r:9', ok: false, why: 'x' }, { key: 'r:2@2027-01-01', ok: false }]), cases).map((r) => r.key), ['r:1@2027-01-01']);
  assert.deepEqual(parseReviews('REVIEWS [{broken', cases), []);
});

test('once a day for a role, after 8 am Toronto, until every conversation is read, and not when the money is nearly used', async () => {
  const calls = [];
  const call = async (role, op, args) => { calls.push([role, op, args?.reviews?.length ?? 0]); return op === 'review_cases' ? { cases: calls.filter((c) => c[1] === 'review_save').length < 2 ? cases : [] } : { saved: 1 }; };
  const run = async () => ({ code: 0, out: line([{ key: 'r:1@2027-01-01', ok: true }, { key: 'r:2@2027-01-01', ok: false, said: 'a', why: 'b' }]) });
  for (const at of ['2027-01-02T12:30:00Z', '2027-01-03T00:10:00Z', '2027-01-02T04:30:00Z']) assert.equal(await review('cs', status(), { call, run, now: new Date(at) }), null, `${at}: never at night`);
  assert.equal(await review('cs', status({ dayNear: true }), { call, run, now: new Date('2027-01-02T13:10:00Z') }), null);
  assert.deepEqual(await review('cs', status(), { call, run, now: new Date('2027-01-02T13:10:00Z') }), { read: 4, found: 2 });
  assert.equal(await review('cs', status(), { call, run, now: new Date('2027-01-02T15:00:00Z') }), null);
  assert.deepEqual(calls.map((c) => c[1]), ['review_cases', 'review_save', 'review_cases', 'review_save', 'review_cases']);
});

test('REQ-1561: the reader knows the list, and the weekly test marks the answers of the agent', async () => {
  const k = [{ id: 'k1', topic: 'Deposit', ask: 'When do I get my deposit back?', answer: 'Up to 7 business days: tickets and tolls take days to show up.' }, { id: 'k2', topic: 'Return', ask: 'Where do I bring it back?', answer: 'Unit D, at the back.' }];
  assert.match(knowledgeWords(k), /\[Deposit\] When do I get my deposit back\? -> Up to 7/);
  assert.equal(knowledgeWords([]), '');
  assert.match(reviewPrompt(cases, k, ['Keep it short.']), /"id":"k1"[\s\S]*- Keep it short\./);
  const saved = [], prompts = [];
  const call = async (_r, op, args) => { if (op === 'review_marks') saved.push(...args.marks); return { quiz: k, knowledge: k }; };
  const run = async ({ prompt, model }) => { prompts.push([model ?? 'agent', prompt]); return { code: 0, out: model ? 'MARKS [{"id":"k1","ok":true},{"id":"k2","ok":false}]' : 'ANSWERS [{"id":"k1","text":"a"},{"id":"k2","text":"We will check."}]' }; };
  const opts = { call, run, brief: () => 'BRIEF', now: new Date('2027-01-04T15:00:00Z') };
  assert.deepEqual(await quiz('cs', status(), opts), { asked: 2, right: 1 });
  assert.deepEqual(saved, [{ id: 'k1', ok: true, said: 'a' }, { id: 'k2', ok: false, said: 'We will check.' }]);
  assert.match(prompts[1][0], /sonnet/);
  assert.equal(await quiz('cs', status(), opts), null, 'once a day');
  assert.equal(await quiz('sales', status(), opts), null);
});
