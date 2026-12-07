import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainText, chainTranscriber, chainVision, providerOrder, type Served } from './chain.ts';
import { createLane, priorityOf } from './queue.ts';
import { formatFor, localReady, ollamaChat } from './ollama.ts';
import { localText } from '../llm/local.ts';
import { localVision } from '../vision/local.ts';
import { localTranscriber } from '../transcribe/local.ts';
import { apiModel, localModel } from '../../features/assistant/models.ts';
import { apiConfFrom, apiText, apiTranscriber, apiVision } from './api.ts';
import type { GenerateResult, TextGenerator } from '../llm/types.ts';
import type { VisionModel, VisionResult } from '../vision/types.ts';
import type { Transcriber, TranscribeResult } from '../transcribe/types.ts';

// REQ-836: the paid AI API is asked first, the server's own model after it while configured; every call is recorded; people
// go before background work; a down provider opens a breaker. The adapters run against stand-ins of the API, Ollama and whisper.cpp.

const usage = { inputTokens: 1, outputTokens: 1, neurons: 0 };
const text = (r: GenerateResult<unknown>, calls: string[]): TextGenerator =>
  ({ name: 'local', model: 'local:q', generate: async <T>() => { calls.push('local'); return r as GenerateResult<T>; } });
const okText = (m: string): GenerateResult<unknown> => ({ ok: true, data: { from: m }, model: m, usage });
const fail = (reason: 'quota' | 'unavailable' | 'timeout' | 'invalid_output', message: string = reason) => ({ ok: false as const, reason, message });
const deps = () => { const served: Served[] = []; return { served, d: { served: (s: Served) => served.push(s), now: () => 0 } }; };
const chatReq = { task: 'chat' as const, system: 's', prompt: 'p', schema: {}, maxOutputTokens: 10 };

test('the paid API is asked first, the server\'s own model after it; photo work never goes to the API (Gemini subscription)', () => {
  assert.deepEqual(providerOrder('seo_car'), ['api', 'local']);
  for (const p of ['photo_sort', 'plate_detect', 'colour_read', 'photo_check']) assert.deepEqual(providerOrder(p), ['local']);
});

test('spend guard: past the stop line background work skips the API, a person\'s call does not', async () => {
  const { served, d } = deps();
  const calls: string[] = [];
  const apiOk: TextGenerator = { name: 'api', model: 'workers_ai:x', generate: async <T>() => { calls.push('api'); return { ok: true, data: {}, model: 'workers_ai:x', usage: { ...usage, usd: 0.001 } } as GenerateResult<T>; } };
  const stopped = { ...d, apiStopped: async () => true };
  const bg = await chainText({ api: apiOk }, stopped).generate({ ...chatReq, task: 'car_copy' });
  assert.ok(!bg.ok && bg.reason === 'quota');
  assert.deepEqual(calls, []);
  const person = await chainText({ api: apiOk }, stopped).generate(chatReq);
  assert.ok(person.ok);
  assert.deepEqual(calls, ['api']);
  assert.equal(served.at(-1)!.usd, 0.001);
});

test('the server\'s model answers: the call is recorded as local with its purpose', async () => {
  const calls: string[] = [];
  const { served, d } = deps();
  const r = await chainText({ local: text(okText('local:q'), calls) }, d).generate(chatReq);
  assert.equal(r.ok && r.model, 'local:q');
  assert.deepEqual(served.map((s) => [s.purpose, s.provider, s.ok]), [['chat', 'local', true]]);
});

test('no local model on the host: unavailable, recorded as none, never another provider', async () => {
  const { served, d } = deps();
  const r = await chainText({}, d).generate(chatReq);
  assert.equal(!r.ok && r.reason, 'unavailable');
  assert.deepEqual(served.map((s) => [s.provider, s.ok]), [['none', false]]);
});

test('a failed local call is the answer (nothing else is asked); the record never stops a call', async () => {
  const calls: string[] = [];
  const r = await chainText({ local: text(fail('timeout'), calls) }, { served: () => { throw new Error('db down'); } }).generate(chatReq);
  assert.equal(!r.ok && r.reason, 'timeout');
  assert.deepEqual(calls, ['local']);
});

test('vision and speech: only the local link is used', async () => {
  const v: VisionModel = { name: 'local', read: async (): Promise<VisionResult> => ({ ok: true, data: { a: 1 }, model: 'local:v', usage, tried: ['local:v'] }) };
  const { served, d } = deps();
  const r = await chainVision({ local: v }, d).read({ purpose: 'licence_read', system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,AA', maxOutputTokens: 5 }, []);
  assert.equal(r.ok, true);
  const t: Transcriber = { name: 'local', transcribe: async (): Promise<TranscribeResult> => ({ ok: true, text: 'hi', model: 'local:w', neurons: 0 }) };
  const s = await chainTranscriber({ local: t }, d, 'call_transcribe').transcribe({ audio: new Uint8Array(1), type: 'audio/webm', seconds: 1 });
  assert.equal(s.ok, true);
  assert.deepEqual(served.map((x) => [x.purpose, x.provider]), [['licence_read', 'local'], ['call_transcribe', 'local']]);
});

// ------------------------------------------------------------------ the queue
type R = { ok: boolean; reason?: string; message?: string };
test('queue: one call at a time, a person\'s request goes before background work, in order within each', async () => {
  const lane = createLane({ concurrency: 1 });
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((go) => { release = go; });
  const job = (name: string, wait?: Promise<void>) => async (): Promise<R> => { order.push(name); if (wait) await wait; return { ok: true }; };
  const down = (): R => ({ ok: false, reason: 'unavailable' });
  const first = lane.run('background', job('first', gate), down);
  const b1 = lane.run('background', job('b1'), down);
  const b2 = lane.run('background', job('b2'), down);
  const p1 = lane.run('person', job('p1'), down);
  const p2 = lane.run('person', job('p2'), down);
  assert.deepEqual(lane.state(), { running: 1, waiting: 4, open: false });
  release();
  await Promise.all([first, b1, b2, p1, p2]);
  assert.deepEqual(order, ['first', 'p1', 'p2', 'b1', 'b2']);
  assert.equal(priorityOf('chat'), 'person');
  assert.equal(priorityOf('faq_reply'), 'person');
  assert.equal(priorityOf('photo_sort'), 'background');
  assert.equal(priorityOf('interview_score'), 'background');
});

test('breaker: three unreachable answers open it, then calls fail at once; after the pause one call probes; a timeout is not an outage', async () => {
  let t = 0, asked = 0;
  const lane = createLane({ breakAfter: 3, breakMs: 60_000, now: () => t });
  const down = (m: string): R => ({ ok: false, reason: 'unavailable', message: m });
  const dead = async (): Promise<R> => { asked++; return { ok: false, reason: 'unavailable', message: 'refused' }; };
  for (let i = 0; i < 3; i++) await lane.run('person', dead, down);
  assert.equal(lane.state().open, true);
  const quick = await lane.run('person', dead, down);
  assert.match(quick.message ?? '', /not answering/);
  assert.equal(asked, 3);
  t = 61_000;
  const probe = await lane.run('person', dead, down);
  assert.equal(probe.message, 'refused');
  assert.equal(asked, 4);
  assert.equal(lane.state().open, true, 'one failed probe opens it again');
  t = 130_000;
  const ok = await lane.run('person', async (): Promise<R> => ({ ok: true }), down);
  assert.equal(ok.ok, true);
  assert.equal(lane.state().open, false);
  const slow = createLane({ breakAfter: 2 });
  for (let i = 0; i < 5; i++) await slow.run('person', async (): Promise<R> => ({ ok: false, reason: 'timeout' }), down);
  assert.equal(slow.state().open, false);
});

// ------------------------------------------------------------------ the local adapters against stand-ins
type Seen = { url: string; body: Record<string, unknown> | FormData | null };
function ollama(answer: (body: Record<string, unknown>) => { status?: number; json: unknown }, seen: Seen[] = []): typeof fetch {
  return (async (u: string | URL, init?: RequestInit) => {
    const body = init?.body instanceof FormData ? init.body : init?.body ? JSON.parse(String(init.body)) : null;
    seen.push({ url: String(u), body });
    const a = answer(body ?? {});
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

test('local text: Ollama\'s chat with the schema, JSON read back, no neurons, a floor on the timeout', async () => {
  const seen: Seen[] = [];
  const f = ollama(() => ({ json: { message: { content: '```json\n{"reply":"Hi"}\n```' }, prompt_eval_count: 40, eval_count: 5 } }), seen);
  const g = localText('http://llm:11434/', 'qwen2.5:3b', 12_000, f);
  const schema = { type: 'object', properties: { reply: { type: 'string' } } };
  const r = await g.generate<{ reply: string }>({ ...chatReq, schema });
  assert.equal(r.ok && r.data.reply, 'Hi');
  assert.equal(r.ok && r.model, 'local:qwen2.5:3b');
  assert.deepEqual(r.ok && r.usage, { inputTokens: 40, outputTokens: 5, neurons: 0 });
  const b = seen[0]!.body as Record<string, unknown>;
  assert.equal(seen[0]!.url, 'http://llm:11434/api/chat');
  assert.deepEqual(b.format, schema);
  assert.equal(b.stream, true); // REQ-831: streamed so the first byte comes early
  assert.equal((b.options as Record<string, unknown>).num_predict, 10);
  assert.equal(formatFor({ type: 'object' }), 'json');
});

test('local text: a model not pulled yet is warming up (unavailable); a refused schema is asked in JSON mode', async () => {
  const missing = await localText('http://llm', 'qwen2.5:3b', 0, ollama(() => ({ status: 404, json: { error: 'model "qwen2.5:3b" not found, try pulling it first' } }))).generate(chatReq);
  assert.equal(!missing.ok && missing.reason, 'unavailable');
  assert.match(!missing.ok ? missing.message : '', /warming up/);
  const formats: unknown[] = [];
  const f = ollama((b) => { formats.push(b.format); return b.format === 'json' ? { json: { message: { content: '{"a":1}' } } } : { status: 400, json: { error: 'invalid schema' } }; });
  const r = await localText('http://llm', 'm', 0, f).generate({ ...chatReq, schema: { type: 'object', properties: { a: { type: 'number' } } } });
  assert.equal(r.ok, true);
  assert.equal(formats.length, 2);
  assert.equal(formats[1], 'json');
  const down = await ollamaChat('http://llm', 'm', { system: 's', user: 'u', format: 'json', maxTokens: 5, temperature: 0 }, 1000, (async () => { throw new TypeError('fetch failed'); }) as typeof fetch);
  assert.equal(!down.ok && down.reason, 'unavailable');
});

test('local vision: the image goes as base64 (made smaller first), JSON back', async () => {
  const seen: Seen[] = [];
  const v = localVision('http://llm', 'qwen2.5vl:3b', { fetch: ollama(() => ({ json: { message: { content: 'Answer: {"plate_visible": true}' } } }), seen), shrink: async () => 'data:image/jpeg;base64,U01BTEw=' });
  const r = await v.read({ purpose: 'plate_detect', system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,QklH', maxOutputTokens: 50 }, ['@cf/ignored']);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ok && r.data, { plate_visible: true });
  const msgs = (seen[0]!.body as { messages: Array<{ images?: string[] }> }).messages;
  assert.deepEqual(msgs[1]!.images, ['U01BTEw=']);
});

test('local speech: whisper.cpp\'s /inference with the file, the text back; warming up is unavailable', async () => {
  const seen: Seen[] = [];
  const t = localTranscriber('http://stt:8080', ollama(() => ({ json: { text: '  Hello,   is the car free  ' } }), seen));
  const r = await t.transcribe({ audio: new Uint8Array([1, 2, 3]), type: 'audio/webm;codecs=opus', seconds: 12 });
  assert.equal(r.ok && r.text, 'Hello, is the car free');
  assert.equal(r.ok && r.neurons, 0);
  assert.equal(seen[0]!.url, 'http://stt:8080/inference');
  const form = seen[0]!.body as FormData;
  assert.equal(form.get('language'), 'en');
  assert.equal((form.get('file') as File).name, 'audio.webm');
  const warm = await localTranscriber('http://stt', ollama(() => ({ status: 503, json: { error: 'loading model' } }))).transcribe({ audio: new Uint8Array(1), type: 'audio/mpeg', seconds: 1 });
  assert.equal(!warm.ok && warm.reason, 'unavailable');
});

test('readiness: a model with another digest is not ready; the speech server listening is', async () => {
  const f = (async (u: string | URL) => {
    if (String(u).endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen2.5:3b', digest: '357c53fb659c1234' }, { name: 'qwen2.5vl:3b', digest: 'ffffffffffff' }] }));
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  const r = await localReady({ llmUrl: 'http://llm', sttUrl: 'http://stt', textModel: 'qwen2.5:3b', visionModel: 'qwen2.5vl:3b', textDigest: '357c53fb659c', visionDigest: 'fb90415cde1e' }, f);
  assert.equal(r.text, true);
  assert.equal(r.vision, false);
  assert.equal(r.stt, true);
  assert.match(r.detail, /vision model qwen2.5vl:3b warming up/);
  const none = await localReady({ llmUrl: 'http://llm', textModel: 'qwen2.5:3b' }, (async () => { throw new TypeError('refused'); }) as typeof fetch);
  assert.equal(none.text, false);
  assert.match(none.detail, /not reachable/);
});

test('the staff assistant: the local model takes the step, with no neurons', async () => {
  const local = localModel('http://llm', 'qwen2.5:3b', { fetch: ollama(() => ({ json: { message: { content: '{"action":"reply","reply":"3 pickups today"}' } } })) });
  const r = await local.step('system', [{ role: 'user', text: 'what is on today?' }], []);
  assert.equal(r.ok && r.step.action, 'reply');
  assert.equal(r.ok && r.model, 'local:qwen2.5:3b');
  assert.deepEqual(r.ok && r.usage, { units: 0, unit: 'neurons' });
});

// ------------------------------------------------------------------ REQ-836: the paid AI API (OpenAI-compatible) against a stand-in
test('API settings: Workers AI on the account by default, any OpenAI-compatible base by setting, none without a key', () => {
  assert.equal(apiConfFrom({ CLOUDFLARE_ACCOUNT_ID: 'acct' }), null);
  const cf = apiConfFrom({ AI_API_KEY: 'k', CLOUDFLARE_ACCOUNT_ID: 'acct' })!;
  assert.equal(cf.base, 'https://api.cloudflare.com/client/v4/accounts/acct/ai/v1');
  assert.equal(cf.provider, 'workers_ai');
  assert.match(cf.visionModel, /^@cf\//);
  const kimi = apiConfFrom({ AI_API_KEY: 'k', AI_API_BASE: 'https://api.moonshot.ai/v1/', AI_TEXT_MODEL: 'kimi-k3' })!;
  assert.deepEqual([kimi.base, kimi.provider, kimi.textModel], ['https://api.moonshot.ai/v1', 'api', 'kimi-k3']);
});

const conf = apiConfFrom({ AI_API_KEY: 'key1', CLOUDFLARE_ACCOUNT_ID: 'acct' })!;
function api(answer: (body: Record<string, unknown>, n: number) => { status?: number; json: unknown }, seen: Array<Seen & { auth: string | null }> = []): typeof fetch {
  let n = 0;
  return (async (u: string | URL, init?: RequestInit) => {
    const body = init?.body instanceof FormData ? init.body : init?.body ? JSON.parse(String(init.body)) : null;
    seen.push({ url: String(u), body, auth: new Headers(init?.headers).get('authorization') });
    const a = answer(body ?? {}, ++n);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

test('API text: chat completions with the key and the schema, JSON read back; a refused schema is asked again without one', async () => {
  const seen: Array<Seen & { auth: string | null }> = [];
  const f = api((b) => (b.response_format ? { status: 400, json: { errors: [{ message: 'bad schema' }] } } : { json: { choices: [{ message: { content: 'Sure: {"reply":"Hi"}' } }], usage: { prompt_tokens: 30, completion_tokens: 4 } } }), seen);
  const r = await apiText(conf, 0, f).generate<{ reply: string }>({ ...chatReq, schema: { type: 'object', properties: { reply: { type: 'string' } } } });
  assert.ok(r.ok);
  assert.equal(r.data.reply, 'Hi');
  assert.equal(r.model, 'workers_ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017');
  assert.deepEqual([r.usage.inputTokens, r.usage.outputTokens, r.usage.neurons], [30, 4, 0]);
  assert.equal(r.usage.usd, 0.000014); // 30 x 0.30 + 4 x 1.20 per million
  assert.equal(seen.length, 2);
  assert.equal(seen[0]!.url, 'https://api.cloudflare.com/client/v4/accounts/acct/ai/v1/chat/completions');
  assert.equal(seen[0]!.auth, 'Bearer key1');
  assert.equal((seen[0]!.body as { response_format: { type: string } }).response_format.type, 'json_schema');
});

test('API: a bad key is unavailable at once; rate limited is asked again; down is unavailable, never a throw', async () => {
  process.env.AI_API_RETRY_WAIT_MS = '1';
  const bad = await apiText(conf, 0, api(() => ({ status: 401, json: { errors: [{ message: 'auth' }] } }))).generate(chatReq);
  assert.ok(!bad.ok && bad.reason === 'invalid_output' && /AI_API_KEY/.test(bad.message));
  let n = 0;
  const busy = await apiText(conf, 0, api((_b, i) => { n = i; return i < 2 ? { status: 429, json: {} } : { json: { choices: [{ message: { content: '{"a":1}' } }] } }; })).generate(chatReq);
  assert.ok(busy.ok);
  assert.equal(n, 2);
  const down = await apiText(conf, 0, (async () => { throw new TypeError('fetch failed'); }) as typeof fetch).generate(chatReq);
  assert.ok(!down.ok && down.reason === 'unavailable');
});

test('API vision: the image goes as an image_url data URL; API speech: Workers AI run endpoint with base64 audio', async () => {
  const seen: Array<Seen & { auth: string | null }> = [];
  const v = await apiVision(conf, { fetch: api(() => ({ json: { choices: [{ message: { content: '{"plate_visible":true}' } }] } }), seen) })
    .read({ system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,QUJD', maxOutputTokens: 50, purpose: 'plate_detect' }, []);
  assert.ok(v.ok);
  const msg = (seen[0]!.body as { messages: Array<{ content: unknown }> }).messages[1]!.content as Array<{ type: string; image_url?: { url: string } }>;
  assert.equal(msg[1]!.image_url!.url, 'data:image/jpeg;base64,QUJD');
  const t = await apiTranscriber(conf, api(() => ({ json: { success: true, result: { text: '  the car   is free ' } } }), seen)).transcribe({ audio: new Uint8Array([1, 2, 3]), type: 'audio/webm', seconds: 3 });
  assert.ok(t.ok);
  assert.equal(t.text, 'the car is free');
  assert.equal(seen[1]!.url, 'https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/openai/whisper-large-v3-turbo');
  assert.equal((seen[1]!.body as { audio: string }).audio, 'AQID');
});

test('API staff assistant: one step from the API', async () => {
  const m = apiModel(conf, { fetch: api(() => ({ json: { choices: [{ message: { content: '{"action":"reply","reply":"3 pickups today"}' } }] } })) });
  const r = await m.step('s', [{ role: 'user', text: 'today?' }], []);
  assert.ok(r.ok && r.step.action === 'reply');
});

test('chain: the API answers first; when it is down the server\'s model answers; both recorded', async () => {
  const { served, d } = deps();
  const calls: string[] = [];
  const apiDown: TextGenerator = { name: 'api', model: 'workers_ai:x', generate: async <T>() => { calls.push('api'); return fail('unavailable') as GenerateResult<T>; } };
  const r = await chainText({ api: apiDown, local: text(okText('local:q'), calls) }, d).generate(chatReq);
  assert.ok(r.ok);
  assert.deepEqual(calls, ['api', 'local']);
  assert.deepEqual(served.map((s) => [s.provider, s.ok]), [['api', false], ['local', true]]);
});
