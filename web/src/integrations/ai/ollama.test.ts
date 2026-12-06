import test from 'node:test';
import assert from 'node:assert/strict';

process.env.LOCAL_AI_BUSY_WAIT_MS = '5';
const { ollamaChat } = await import('./ollama.ts');
const c = { system: 's', user: 'u', format: 'json' as const, maxTokens: 10, temperature: 0 };
const busy = () => new Response(JSON.stringify({ error: 'server busy, maximum pending requests exceeded' }), { status: 503 });
const good = () => new Response(JSON.stringify({ message: { content: '{"a":1}' } }), { status: 200 });

test('a person is asked again while the model answers 503 busy, and gets the answer', async () => {
  let n = 0;
  const r = await ollamaChat('http://x', 'm', { ...c, priority: 'person' }, 1000, (async () => (++n < 4 ? busy() : good())) as unknown as typeof fetch);
  assert.equal(r.ok, true);
  assert.equal(n, 4);
});

test('background work asks 3 times, then reports a timeout (slow, not an outage)', async () => {
  let n = 0;
  const r = await ollamaChat('http://x', 'm', { ...c, priority: 'background' }, 1000, (async () => { n++; return busy(); }) as unknown as typeof fetch);
  assert.equal(n, 3);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.reason, 'timeout');
});
