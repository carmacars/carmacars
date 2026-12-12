import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerWithin } from './answer-within.ts';

// REQ-862: signing and ID checks never wait on a slow model: the late answer comes back on time
test('a slow answer gives the late answer on time', async () => {
  const slow = new Promise<string>((res) => setTimeout(() => res('model'), 200));
  const t0 = Date.now();
  assert.equal(await answerWithin(slow, 20, () => 'staff checks it'), 'staff checks it');
  assert.ok(Date.now() - t0 < 150);
});
test('a quick answer is used', async () => {
  assert.equal(await answerWithin(Promise.resolve('match'), 1000, () => 'late'), 'match');
});
