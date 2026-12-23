// Turnstile errors: retry or give up (r40).
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { turnstileRetry } from './turnstile-retry.ts';

test('turnstileRetry: network and timeout errors retry up to 3 times, setup errors never', () => {
  assert.equal(turnstileRetry('300030', 0), true);
  assert.equal(turnstileRetry('600010', 2), true);
  assert.equal(turnstileRetry('600010', 3), false);
  assert.equal(turnstileRetry(undefined, 0), true);
  assert.equal(turnstileRetry('110200', 0), false);
  assert.equal(turnstileRetry(400020, 0), false);
});

// REQ-939: the script waits for the form to come near, and a form the visitor touches always asks for it
test('Turnstile: the script loads when the form is near or touched, never with the page', () => {
  const s = readFileSync(new URL('./Turnstile.tsx', import.meta.url), 'utf8');
  assert.match(s, /\{near && <Script src="https:\/\/challenges/);
  for (const e of ['focusin', 'pointerdown']) assert.ok(s.includes(`form.addEventListener('${e}', go)`), e);
  assert.match(s, /!\('IntersectionObserver' in window\)/);
});
