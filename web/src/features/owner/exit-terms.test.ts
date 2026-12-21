// REQ-172 and REQ-173 (5322): the exit terms as the owner reads them in the Enrollment Agreement, the buyout statuses in
// words, and the leased-car warning.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyoutStatus } from './buyout.ts';
import { LEASED_NOT_ADVISED } from './apply-schema.ts';
import { ENROLLMENT_ARTICLES, ENROLLMENT_SCHEDULE_B } from '../owner-agreement/source.generated.ts';

test('the Enrollment Agreement: 2 months of notice to take a car back or sell it, buyout at Black Book plus 10%', () => {
  assert.ok(ENROLLMENT_SCHEDULE_B.includes('| Exit Notice Period | 2 months |'));
  assert.ok(ENROLLMENT_SCHEDULE_B.includes('| Buyout Premium | 10% of Canadian Black Book value |'));
  assert.ok(ENROLLMENT_SCHEDULE_B.includes('| Free Re-Transfer Period | 6 months on the Fleet Policy |'));
  assert.ok(ENROLLMENT_ARTICLES.includes('take back or sell any Vehicle on written notice of the Exit Notice Period'));
  assert.ok(ENROLLMENT_ARTICLES.includes('offers to it in writing with notice of the Exit Notice Period'));
});

test('every buyout status has words', () => {
  assert.equal(buyoutStatus('offered'), 'Buyout requested, waiting for our answer');
  assert.equal(buyoutStatus('accepted'), 'Buyout accepted');
  assert.equal(buyoutStatus('closed'), 'Buyout closed: the sale is done');
});

test('a leased car is not advised, and the path with permission stays open', () => {
  assert.ok(LEASED_NOT_ADVISED.startsWith('Not advised.'));
  assert.ok(LEASED_NOT_ADVISED.includes('written permission'));
  assert.doesNotMatch(LEASED_NOT_ADVISED, /[–—]/);
});

// REQ-178 (Nov 28 22:27): new terms are one tap: no checkbox, one "Accept new terms" button, the full text one tap away.
test('the updated-terms screen is one tap', async () => {
  const { readFileSync } = await import('node:fs');
  const accept = readFileSync(new URL('../terms/TermsAccept.tsx', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../terms/TermsGate.tsx', import.meta.url), 'utf8');
  assert.ok(accept.includes("'Accept new terms'"));
  assert.ok(!accept.includes('type="checkbox"'));
  assert.ok(gate.includes('Read the full text') && gate.includes('What changed'));
});
