import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOurWebhook, judgeWebhook } from './webhook-health.ts';

const OURS = { id: '46032', url: 'https://carmacars.ca/api/webhooks/quo', status: 'enabled' };
const d = (...s: string[]) => s.map((status) => ({ status }));

test('our webhook is found by its path and the site host', () => {
  const other = { id: '1', url: 'https://staging.example.test/api/webhooks/quo', status: 'enabled' };
  const wrong = { id: '2', url: 'https://carmacars.ca/api/webhooks/twilio', status: 'enabled' };
  assert.equal(findOurWebhook([wrong, other, OURS], 'https://carmacars.ca')?.id, '46032');
  assert.equal(findOurWebhook([wrong, other], 'https://carmacars.ca'), undefined);
  assert.equal(findOurWebhook([other], null)?.id, '1');
  assert.equal(findOurWebhook([{ id: '3', url: 'not a url', status: 'enabled' }], 'https://carmacars.ca'), undefined);
});

test('a missing or disabled webhook is a problem, with the reason in words', () => {
  assert.equal(judgeWebhook(undefined, null).ok, false);
  const off = judgeWebhook({ ...OURS, status: 'disabled' }, d('success'));
  assert.equal(off.ok, false);
  assert.match(off.detail ?? '', /disabled/);
});

const at = (m: number) => new Date(Date.UTC(2026, 11, 4, 15, m)).toISOString();
const f = (...mins: number[]) => mins.map((m) => ({ status: 'failed', createdAt: at(m) }));

test('three failed deliveries over 10 minutes or more and none through is a problem; a restart blip or any success is not', () => {
  assert.equal(judgeWebhook(OURS, f(0, 6, 12)).ok, false);
  assert.match(judgeWebhook(OURS, [...f(0, 6, 12), { status: 'sending', createdAt: at(13) }]).detail ?? '', /3 of Quo's deliveries .* over 12 minutes/);
  assert.equal(judgeWebhook(OURS, f(0, 1, 2)).ok, true, 'a restart during one call: three events in two minutes');
  assert.equal(judgeWebhook(OURS, f(0, 20)).ok, true, 'two failures are a hiccup');
  assert.equal(judgeWebhook(OURS, [...f(0, 6, 12), { status: 'success', createdAt: at(14) }]).ok, true);
  assert.equal(judgeWebhook(OURS, [{ status: 'failed' }, { status: 'failed' }, { status: 'failed' }]).ok, true, 'no times: no alarm');
  assert.equal(judgeWebhook(OURS, []).ok, true);
  assert.equal(judgeWebhook(OURS, null).ok, true);
  assert.equal(judgeWebhook(OURS, d('pending', 'sending')).ok, true);
});
