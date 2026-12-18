// REQ-1172: a staff member's call check hides server keys and fixes; the log keeps the failed steps. node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedText, staffSteps } from './self-check-view.ts';

const steps = [
  { step: 'Keys on this server', ok: true, detail: 'Account AC1234..., API key SK5678...' },
  { step: 'Balance', ok: false, detail: 'Balance is $0.00', fix: 'Add funds in Twilio' }
];
test('staff see steps without keys or fixes', () => {
  const v = staffSteps(steps);
  assert.equal(JSON.stringify(v).includes('AC1234'), false);
  assert.equal(JSON.stringify(v).includes('Twilio'), false);
  assert.deepEqual(v.map((s) => s.ok), [true, false]);
});
test('the log text names the failed step in full, nothing when all pass', () => {
  assert.match(failedText(steps)!, /Balance: Balance is \$0\.00/);
  assert.equal(failedText([steps[0]!]), null);
});
