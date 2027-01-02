// REQ-781: the Agents pages' words and the two rules the monitor shows.
//   node --test --experimental-strip-types src/features/agents/model.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activityBadge, activityWords, changeLines, type ActivityRow } from './activity.ts';
import { AGENT_ROLES, STATUS_LABEL, STATUS_TONE, academyDone, agentSilent, canUndo, type AgentItem, type AgentRole } from './model.ts';

const role = (o: Partial<AgentRole> = {}): AgentRole => ({ role: 'cs', label: 'Charlotte, Customer service', name: 'Charlotte', name_shown: false, job: 'Customer service', enabled: true, user_id: 'u', agent: 'Agent CS', note: null, max_per_hour: 12, academy: { path: 'cs', sections: 30, passed: 30 }, queued: 1, running: 0, done_7d: 0, handed_back_7d: 0, failed_7d: 0, last_seen: null, ...o });
const item = (tools: Array<[string, boolean]>): AgentItem => ({ id: 'i', number: 'AG-1', role: 'cs', source: 'staff', title: 't', detail: null, status: 'done', priority: 3, attempts: 1, outcome: null, created_at: '', claimed_at: null, finished_at: null, asked_by: null, task_id: null, action_count: tools.length,
  actions: tools.map(([tool, ok]) => ({ at: '', tool, target: null, ok, error: null, before: null, after: null })) });

test('REQ-1330: every kind of staff has an agent in the site and in the runner, and the field agent has only its three writes and an answer', () => {
  const runner = JSON.parse(readFileSync(new URL('../../../../office-agent/roles.json', import.meta.url), 'utf8')) as Record<string, { browser: boolean; write: string[] }>;
  assert.deepEqual(Object.keys(runner).sort(), [...AGENT_ROLES].sort(), 'the keys made in Admin and the runner name the same roles');
  for (const fn of ['cs', 'sales', 'fleet', 'finance', 'growth', 'field', 'admin'] as const) assert.ok(AGENT_ROLES.includes(fn), fn);
  assert.deepEqual([runner.field!.browser, runner.field!.write], [false, ['assign_field_job', 'schedule_detail', 'complete_todo', 'reply_message', 'send_text']]);
});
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

// REQ-1174 (7220): the Agent desk groups requests by state and links each to the bookings it is about.
import { DESK_ORDER, bookingRefs, deskCounts } from './model.ts';
test('REQ-1174: the desk counts every state and finds each booking number once', () => {
  const a = { ...item([['update_booking', true]]), title: 'Enter CC-10597 for Ali', outcome: 'Done: cc-10597 and CC-10600 updated', status: 'handed_back' as const };
  const b = { ...item([]), status: 'done' as const };
  const c = deskCounts([a, b, b]);
  assert.equal(c.handed_back, 1); assert.equal(c.done, 2); assert.equal(c.queued, 0);
  assert.deepEqual(DESK_ORDER.slice(0, 2), ['handed_back', 'failed'], 'what needs a person comes first');
  assert.deepEqual(bookingRefs(a), ['CC-10597', 'CC-10600']);
  assert.deepEqual(bookingRefs(b), []);
});
// REQ-1173 (7220): the reply channel matrix says what needs a person first.
import { channelState, needsPerson, type ChannelRow } from '../reply-channels/model.ts';
const ch = (o: Partial<ChannelRow> = {}): ChannelRow => ({ channel: 'sms', label: 'Text', on: true, connected: true, missing: null, last_in: null, last_reply: null, code_7d: 0, assistant_7d: 0, person_7d: 0, unanswered: 0, probe: null, ...o });
test('REQ-1173: a channel is off, not connected, has customers waiting, failed its test, or answers', () => {
  assert.equal(channelState(ch({ on: false })), 'off');
  assert.equal(channelState(ch({ connected: false })), 'not_connected');
  assert.equal(channelState(ch({ unanswered: 2, probe: { ok: false, by: null, ms: 0, note: 'x', at: '' } })), 'unanswered');
  assert.equal(channelState(ch({ probe: { ok: false, by: null, ms: 0, note: 'x', at: '' } })), 'check_failed');
  assert.equal(channelState(ch({ probe: { ok: true, by: 'code', ms: 3, note: null, at: '' } })), 'ok');
  assert.equal(needsPerson([ch(), ch({ unanswered: 1 }), ch({ connected: false })]), 1);
});

test('REQ-1341: an activity row says what happened in plain words, and a new tool needs no words of its own', () => {
  const title = (n: string) => ({ set_car_status: "Change a car's status", new_tool: 'Wash a car' })[n];
  assert.equal(activityWords({ kind: 'did', tool: 'set_car_status' }, title), "Changed a car's status");
  assert.equal(activityWords({ kind: 'failed', tool: 'set_car_status' }, title), "Could not change a car's status");
  assert.equal(activityWords({ kind: 'did', tool: 'gone_tool' }, title), 'gone tool');
  assert.equal(activityWords({ kind: 'person', number: 'AG-12' }, title), 'Handed over AG-12');
  const row = (o: Partial<ActivityRow>): ActivityRow => ({ key: 'k', at: '', kind: 'person', role: 'cs', agent: 'A', what: '', ...o });
  assert.equal(activityBadge(row({ todo: 'open' }))[1], 'Needs a person');
  assert.equal(activityBadge(row({ todo: 'done' }))[1], 'Handled');
  assert.equal(activityBadge(row({ kind: 'did', undone: { by: 'A', at: '' } }))[1], 'Undone');
});
test('REQ-1341: what an undo changes, one line a field, without ids', () => {
  assert.deepEqual(changeLines({ status: { before: 'out_of_service', after: 'available' }, assigned_to: { before: null, after: '0960e22e-8947-92b0-4cb3-71f8823d36fc' }, notes: { before: null, after: 'x' }, at: { before: '2026-03-10T14:00:00+00:00', after: null } }, () => 'Mar 10'),
    ['Status: out of service to available', 'Notes: empty to x', 'At: Mar 10 to empty']);
});
