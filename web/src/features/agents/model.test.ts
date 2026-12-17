// REQ-781: the Agents pages' words and the two rules the monitor shows.
//   node --test --experimental-strip-types src/features/agents/model.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_LABEL, STATUS_TONE, academyDone, agentSilent, canUndo, type AgentItem, type AgentRole } from './model.ts';

const role = (o: Partial<AgentRole> = {}): AgentRole => ({ role: 'cs', label: 'Customer service', enabled: true, user_id: 'u', agent: 'Agent CS', note: null, max_per_hour: 12, academy: { path: 'cs', sections: 30, passed: 30 }, queued: 1, running: 0, done_7d: 0, handed_back_7d: 0, failed_7d: 0, last_seen: null, ...o });
const item = (tools: Array<[string, boolean]>): AgentItem => ({ id: 'i', number: 'AG-1', role: 'cs', source: 'staff', title: 't', detail: null, status: 'done', priority: 3, attempts: 1, outcome: null, created_at: '', claimed_at: null, finished_at: null, asked_by: null, task_id: null, action_count: tools.length,
  actions: tools.map(([tool, ok]) => ({ at: '', tool, target: null, ok, error: null, before: null, after: null })) });

test('every status has a label and a badge', () => {
  for (const s of Object.keys(STATUS_LABEL) as Array<keyof typeof STATUS_LABEL>) { assert.ok(STATUS_LABEL[s]); assert.ok(STATUS_TONE[s]); }
});
test('an agent is silent when work waits and it has not called for 15 minutes', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(agentSilent(role({ last_seen: null }), now), true);
  assert.equal(agentSilent(role({ last_seen: '2026-12-05T11:50:00Z' }), now), false);
  assert.equal(agentSilent(role({ last_seen: '2026-12-05T11:30:00Z' }), now), true);
  assert.equal(agentSilent(role({ queued: 0, last_seen: null }), now), false, 'nothing waits');
  assert.equal(agentSilent(role({ enabled: false }), now), false, 'switched off');
});
test('undo is offered only for a run that changed something', () => {
  assert.equal(canUndo(item([['list_bookings', true], ['get_booking', true]])), false);
  assert.equal(canUndo(item([['update_booking:preview', true]])), false);
  assert.equal(canUndo(item([['update_booking', false]])), false);
  assert.equal(canUndo(item([['get_booking', true], ['update_booking', true]])), true);
});
test('an agent is ready to switch on only with every academy section passed', () => {
  assert.equal(academyDone(role()), true);
  assert.equal(academyDone(role({ academy: { path: 'cs', sections: 30, passed: 29 } })), false);
  assert.equal(academyDone(role({ user_id: null })), false);
});
