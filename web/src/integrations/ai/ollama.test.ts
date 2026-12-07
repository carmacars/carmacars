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

test('a streamed answer (one JSON object per line) is joined, with the counts of the last line', async () => {
  const ndjson = [{ message: { content: '{"a"' } }, { message: { content: ':1}' } }, { done: true, message: { content: '' }, prompt_eval_count: 7, eval_count: 3 }].map((x) => JSON.stringify(x)).join('\n');
  const r = await ollamaChat('http://x', 'm', { ...c, priority: 'person' }, 1000, (async () => new Response(ndjson, { status: 200 })) as unknown as typeof fetch);
  assert.equal(r.ok && r.content, '{"a":1}');
  assert.equal(r.ok && r.outputTokens, 3);
});

test('fetch giving up after 5 minutes without a first byte is a timeout, not "container not running"', async () => {
  const r = await ollamaChat('http://x', 'm', { ...c, priority: 'person' }, 1000, (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }); }) as unknown as typeof fetch);
  assert.equal(!r.ok && r.reason, 'timeout');
});
