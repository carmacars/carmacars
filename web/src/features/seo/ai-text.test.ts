import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reusedSentences, scoreText } from './ai-text.ts';

test('REQ-675: stock phrases, dashes and one-length sentences raise the score; plain varied text passes', () => {
  const bad = scoreText('Look no further for a seamless rental. It is a game-changer. Unlock the city today. Rest assured you are covered.');
  assert.ok(bad.score >= 35 && bad.stock.includes('seamless'));
  const ok = scoreText('A four door sedan with a 3.5 L V6. It seats five and has cruise control, which helps on the 401. Bring your licence. The deposit is held on your card and released after you return the car on time.');
  assert.ok(ok.score < 35, String(ok.score));
  assert.equal(scoreText('Fast — cheap.').dashes, 1);
});

test('REQ-675: a sentence reused across three texts is reported once with its count', () => {
  const s = 'Every car shows its own calendar and rates on its page.';
  const r = reusedSentences([`A. ${s}`, `B text here. ${s}`, `${s} More.`, 'Different words entirely in this one.']);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.count, 3);
});

import { acceptRewrite, rewritePrompt } from './ai-text.ts';

test('REQ-675: a rewrite is accepted only if it keeps the numbers, changes the words and stays clean', () => {
  const old = 'It has 5 seats and 4 doors.';
  assert.equal(acceptRewrite(old, 'Five people fit, and there are 5 seats with 4 doors.', new Set()), 'Five people fit, and there are 5 seats with 4 doors.');
  assert.equal(acceptRewrite(old, 'It has 6 seats and 4 doors.', new Set()), null);
  assert.equal(acceptRewrite(old, 'It has 5 seats and 4 doors.', new Set()), null);
  assert.equal(acceptRewrite(old, 'Seamless seating for 5 with 4 doors.', new Set()), null);
  assert.equal(acceptRewrite(old, 'Seats 5 behind 4 doors.', new Set(['seats 5 behind 4 doors'])), null);
  assert.equal(acceptRewrite(old, 'One. Two 5 4.', new Set()), null);
  assert.match(rewritePrompt(old, 'ctx').user, /Sentence to reword: It has 5 seats/);
});
