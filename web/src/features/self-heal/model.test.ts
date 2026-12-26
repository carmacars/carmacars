import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attemptWords, crawlerWords, healedWords, saveOptions, splitIncidents, successRate, type HealAction, type HealIncident, type HealPlaybook } from './model.ts';
import { DRIVE_SCOPE, driveGrant } from './drive.ts';

const inc = (status: HealIncident['status'], healed_by: HealIncident['healed_by'] = null) => ({ id: status, status, healed_by }) as unknown as HealIncident;

test('self-healing: the words of an attempt follow its result and the check after it', () => {
  assert.equal(attemptWords({ at: '', action: 'restart_web', playbook: 'Restart', result: 'ok', verified: true, details: {} }), 'Restart: the problem was gone after it');
  assert.equal(attemptWords({ at: '', action: 'restart_web', playbook: null, result: 'ok', verified: false, details: { check: 'Still there after the fix' } }), 'restart_web: the problem was still there');
  assert.equal(attemptWords({ at: '', action: 'x', playbook: 'X', result: 'error', verified: false, details: { error: 'boom' } }), 'X: could not run (boom)');
  assert.equal(attemptWords({ at: '', action: 'x', playbook: 'X', result: 'queued', verified: null, details: {} }), 'X: waiting for the server');
  assert.equal(attemptWords({ at: '', action: 'x', playbook: 'X', result: 'ok', verified: null, details: {} }), 'X: done, checking');
});

test('self-healing: healed, escalated and open incidents are told apart', () => {
  assert.equal(healedWords(inc('healed', 'playbook')), 'Fixed by itself');
  assert.equal(healedWords(inc('healed', 'staff')), 'Resolved by an Admin');
  assert.equal(healedWords(inc('healed', 'itself')), 'Cleared on its own');
  assert.equal(healedWords(inc('escalated')), 'Needs you');
  const s = splitIncidents([inc('escalated'), inc('open'), inc('healing'), inc('healed', 'playbook')]);
  assert.deepEqual([s.escalated.length, s.working.length, s.healed.length], [1, 2, 1]);
});

test('self-healing: the success rate, and the fixes offered for an incident (its source\'s own first)', () => {
  assert.equal(successRate({ successes: 0, failures: 0 }), null);
  assert.equal(successRate({ successes: 3, failures: 1 }), 75);
  const actions: HealAction[] = [{ key: 'restart_web', label: 'Restart the website', kind: 'server', description: '' }, { key: 'requeue_outbox', label: 'Send stuck messages again', kind: 'db', description: '' }];
  const books = [{ source: 'queue', action: 'requeue_outbox' }] as HealPlaybook[];
  assert.deepEqual(saveOptions(actions, books, 'queue'), [['requeue_outbox', 'Send stuck messages again'], ['restart_web', 'Restart the website (server)']]);
});

test('crawlerWords says clean or names each failure (REQ-785)', () => {
  const d = { engine: 'google' as const, hits: 1200, e5xx: 0, busy: 0, down: 0, app: 0, aborted: 0, slow: 0, copies: 3, avg_ms: 140 };
  assert.equal(crawlerWords(d), 'Googlebot: 1200 pages, 140 ms on average; no server errors');
  assert.equal(crawlerWords({ ...d, engine: 'bing', e5xx: 3, busy: 2, app: 1, aborted: 4 }), 'Bingbot: 1200 pages, 140 ms on average; 2 busy, 1 page errors, 4 gave up waiting');
});

test('REQ-1410: the backups\' Google Drive takes only the company account, with the Drive box ticked', () => {
  const idToken = (email: string, verified: unknown = true) => `h.${Buffer.from(JSON.stringify({ email, email_verified: verified })).toString('base64url')}.s`;
  const scope = `openid https://www.googleapis.com/auth/userinfo.email ${DRIVE_SCOPE}`;
  const verdict = (d: Parameters<typeof driveGrant>[0]) => { const g = driveGrant(d); return [g.accountOk, g.scopeOk]; };
  assert.deepEqual(verdict({ refresh_token: 'r', id_token: idToken('Rent@carmacars.ca'), scope }), [true, true]);
  assert.deepEqual(verdict({ refresh_token: 'r', id_token: idToken('someone@example.test'), scope }), [false, true]);
  assert.deepEqual(verdict({ refresh_token: 'r', id_token: idToken('rent@carmacars.ca'), scope: 'openid https://www.googleapis.com/auth/drive.readonly' }), [true, false]);
  assert.deepEqual(verdict({ refresh_token: 'r', id_token: idToken('rent@carmacars.ca', 'true'), scope }), [false, true]);
  assert.deepEqual(verdict({ refresh_token: 'r' }), [false, false]);
});
