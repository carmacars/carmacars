import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chainText, chainTranscriber, chainVision, heldBack, providerOrder, type Served } from './chain.ts';
import { createLane, priorityOf } from './queue.ts';
import { apiModel } from '../../features/assistant/models.ts';
import { apiChat, apiConfFrom, apiText, apiTranscriber, apiVision } from './api.ts';
import type { GenerateResult, TextGenerator } from '../llm/types.ts';
import type { VisionModel, VisionResult } from '../vision/types.ts';
import type { Transcriber, TranscribeResult } from '../transcribe/types.ts';

// REQ-836: the paid AI API is asked first, the server's own model after it while configured; every call is recorded; people
// go before background work; a down provider opens a breaker. The adapters run against stand-ins of the API, Ollama and whisper.cpp.

const usage = { inputTokens: 1, outputTokens: 1, neurons: 0 };
const text = (r: GenerateResult<unknown>, calls: string[]): TextGenerator =>
  ({ name: 'api', model: 'workers_ai:q', generate: async <T>() => { calls.push('api'); return r as GenerateResult<T>; } });
const fail = (reason: 'quota' | 'unavailable' | 'timeout' | 'invalid_output', message: string = reason) => ({ ok: false as const, reason, message });
const deps = () => { const served: Served[] = []; return { served, d: { served: (s: Served) => served.push(s), now: () => 0 } }; };
const chatReq = { task: 'chat' as const, system: 's', prompt: 'p', schema: {}, maxOutputTokens: 10 };

test('the paid API is the only provider; photo work never goes to it (Gemini subscription)', () => {
  assert.deepEqual(providerOrder('seo_car'), ['api']);
  for (const p of ['photo_sort', 'plate_detect', 'colour_read', 'photo_check']) assert.deepEqual(providerOrder(p), []);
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

test('REQ-1377: background photo reads stop at their part of the free day; a licence and any text call still go', async () => {
  const { served, d } = deps();
  const asked: string[] = [];
  const v: VisionModel = { name: 'api', read: async (r) => { asked.push(r.purpose); return { ok: true, data: {}, model: 'm', usage: { inputTokens: 1, outputTokens: 1, neurons: 0 }, tried: [] }; } };
  const used = { ...d, shareUsed: async (text: boolean) => !text };
  const ask = (purpose: 'handover_sort' | 'licence_read') => chainVision({ api: v }, used).read({ purpose, imageDataUrl: 'x', system: 's', prompt: 'p', schema: {}, maxOutputTokens: 10 }, []);
  const bg = await ask('handover_sort');
  assert.ok(!bg.ok && bg.reason === 'quota');
  assert.equal(served.at(-1)!.reason, 'day_share');
  assert.ok((await ask('licence_read')).ok);
  assert.deepEqual(asked, ['licence_read']);
});

test('REQ-1407: on the paid plan background text stops at the day too, a person\'s never does', async () => {
  const { served, d } = deps();
  const calls: string[] = [];
  const api = text({ ok: true, data: {}, model: 'm', usage }, calls);
  const day = { ...d, shareUsed: async () => true };
  const bg = await chainText({ api }, day).generate({ ...chatReq, task: 'car_copy' });
  assert.ok(!bg.ok && bg.reason === 'quota');
  assert.equal(served.at(-1)!.reason, 'day_share');
  assert.deepEqual(calls, []);
  await chainText({ api }, day).generate(chatReq);
  assert.deepEqual(calls, ['api']);
});

test('REQ-931: a job that can wait asks first: held by the month or the day, never for a person, and nothing is recorded', async () => {
  const { served, d } = deps();
  assert.equal(await heldBack('handover_sort', d, false), null);
  assert.equal(await heldBack('handover_sort', { ...d, shareUsed: async () => true }, false), 'day_share');
  assert.equal(await heldBack('handover_sort', { ...d, apiStopped: async () => true }, false), 'quota');
  assert.equal(await heldBack('licence_read', { ...d, apiStopped: async () => true, shareUsed: async () => true }, false), null);
  assert.deepEqual(served, []);
});

test('no API key: unavailable, recorded as none, never another provider', async () => {
  const { served, d } = deps();
  const r = await chainText({}, d).generate(chatReq);
  assert.equal(!r.ok && r.reason, 'unavailable');
  assert.deepEqual(served.map((s) => [s.provider, s.ok]), [['none', false]]);
});

test('a failed API call is the answer (nothing else is asked); the record never stops a call', async () => {
  const calls: string[] = [];
  const r = await chainText({ api: text(fail('timeout'), calls) }, { served: () => { throw new Error('db down'); } }).generate(chatReq);
  assert.equal(!r.ok && r.reason, 'timeout');
  assert.deepEqual(calls, ['api']);
});

test('vision and speech: the API link answers, recorded with the purpose', async () => {
  const v: VisionModel = { name: 'api', read: async (): Promise<VisionResult> => ({ ok: true, data: { a: 1 }, model: 'workers_ai:v', usage, tried: ['workers_ai:v'] }) };
  const { served, d } = deps();
  const r = await chainVision({ api: v }, d).read({ purpose: 'licence_read', system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,AA', maxOutputTokens: 5 }, []);
  assert.equal(r.ok, true);
  const t: Transcriber = { name: 'api', transcribe: async (): Promise<TranscribeResult> => ({ ok: true, text: 'hi', model: 'workers_ai:w', neurons: 0 }) };
  const s = await chainTranscriber({ api: t }, d, 'call_transcribe').transcribe({ audio: new Uint8Array(1), type: 'audio/webm', seconds: 1 });
  assert.equal(s.ok, true);
  assert.deepEqual(served.map((x) => [x.purpose, x.provider]), [['licence_read', 'api'], ['call_transcribe', 'api']]);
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

test('API settings: Workers AI on the account by default, any OpenAI-compatible base by setting, none without a key', () => {
  assert.equal(apiConfFrom({ CLOUDFLARE_ACCOUNT_ID: 'acct' }), null);
  const cf = apiConfFrom({ AI_API_KEY: 'k', CLOUDFLARE_ACCOUNT_ID: 'acct' })!;
  assert.equal(cf.base, 'https://api.cloudflare.com/client/v4/accounts/acct/ai/v1');
  assert.equal(cf.provider, 'workers_ai');
  assert.match(cf.visionModel, /^@cf\//);
  const kimi = apiConfFrom({ AI_API_KEY: 'k', AI_API_BASE: 'https://api.moonshot.ai/v1/', AI_TEXT_MODEL: 'kimi-k3' })!;
  assert.deepEqual([kimi.base, kimi.provider, kimi.textModel], ['https://api.moonshot.ai/v1', 'api', 'kimi-k3']);
  // REQ-931: the site reads these through env() (src/lib/env.ts), whose schema drops any name it does not list. A missing name
  // (CLOUDFLARE_ACCOUNT_ID until Dec 12) leaves the live site with no AI and no error: every name apiConfFrom reads must be there.
  const read = [...new Set([...readFileSync(new URL('./api.ts', import.meta.url), 'utf8').matchAll(/\be\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]!))];
  const listed = readFileSync(new URL('../../lib/env.ts', import.meta.url), 'utf8');
  assert.ok(read.includes('CLOUDFLARE_ACCOUNT_ID') && read.includes('AI_API_KEY'));
  for (const k of read) assert.match(listed, new RegExp(`\\n\\s+${k}: z\\.`), `${k} is read by apiConfFrom but missing from the env schema`);
});

const conf = apiConfFrom({ AI_API_KEY: 'key1', CLOUDFLARE_ACCOUNT_ID: 'acct' })!;
type Seen = { url: string; body: Record<string, unknown> | FormData | null };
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
  // REQ-931: no reasoning on the text model (live it spent max_tokens on reasoning and answered nothing)
  assert.equal((seen[0]!.body as { reasoning_effort?: string }).reasoning_effort, 'none');
  assert.equal((seen[1]!.body as { reasoning_effort?: string }).reasoning_effort, 'none');
});

test('REQ-836: on the Workers Free plan the image model answers text, never an interview score; any other refusal stays refused', async () => {
  const seen: Array<Seen & { auth: string | null }> = [];
  const free = (b: Record<string, unknown>) => (b.model === conf.textModel
    ? { status: 403, json: { errors: [{ message: `AiError: Model ${conf.textModel} is not available on the Workers Free plan` }] } }
    : { json: { choices: [{ message: { content: '{"reply":"Hi"}' } }] } });
  const r = await apiText(conf, 0, api(free, seen)).generate(chatReq);
  assert.ok(r.ok);
  assert.equal(r.model, `workers_ai:${conf.visionModel}`);
  // thinking off, and never reasoning_effort: the image model answers 400 to it
  assert.deepEqual(seen.map((x) => { const b = x.body as Record<string, unknown>; return [b.model, b.reasoning_effort, b.chat_template_kwargs]; }),
    [[conf.textModel, 'none', undefined], [conf.visionModel, undefined, { enable_thinking: false }]]);
  // never where an answer hires a person or decides on the Protection Plan
  for (const task of ['interview_score', 'value_estimate'] as const) {
    const no = await apiText(conf, 0, api(free)).generate({ ...chatReq, task });
    assert.ok(!no.ok && /Workers Paid/.test(no.message), task);
  }
  // REQ-1377: background writing never uses up the free allowance that the licence photos need
  for (const task of ['guide_rewrite', 'car_copy'] as const) {
    const no = await apiText(conf, 0, api(free)).generate({ ...chatReq, task });
    assert.ok(!no.ok && no.reason === 'quota' && /Workers Paid/.test(no.message), task);
  }
  let asked = 0;
  const spent = await apiVision(conf, { fetch: api(() => { asked++; return { status: 429, json: { errors: [{ message: 'AiError: you have used up your daily free allocation of 10,000 neurons' }] } }; }) })
    .read({ purpose: 'licence_read', imageDataUrl: 'data:image/jpeg;base64,AAAA', system: 's', prompt: 'p', schema: {}, maxOutputTokens: 10 }, []);
  assert.ok(!spent.ok && spent.reason === 'unavailable' && asked === 1, 'an allowance that is used up is not asked again');
  const off = await apiText(conf, 0, api(() => ({ status: 403, json: { errors: [{ message: 'Authentication error' }] } }))).generate(chatReq);
  assert.ok(!off.ok && /AI_API_KEY/.test(off.message));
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

test('REQ-807, REQ-1029: background API calls of one model and kind that time out 3 times in a row are not made again for a while', async () => {
  let calls = 0;
  const hang = (async (_u: string | URL, init?: RequestInit) => { calls++; return new Promise<Response>((_ok, no) => init?.signal?.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' })))); }) as typeof fetch;
  const ask = (priority: 'background' | 'person') => apiChat(conf, 'slow-test-model', { system: 's', user: 'u', images: ['QUJD'], format: 'json', maxTokens: 5, temperature: 0, priority }, 5, hang);
  for (let i = 0; i < 3; i++) assert.equal(((await ask('background')) as { reason: string }).reason, 'timeout');
  const skipped = await ask('background');
  assert.ok(!skipped.ok && skipped.reason === 'unavailable');
  assert.equal(calls, 3, 'the fourth background call is not sent');
  await ask('person');
  assert.equal(calls, 4, 'a person is never skipped');
});

test('API vision: the image goes as an image_url data URL; API speech: Workers AI run endpoint with base64 audio', async () => {
  const seen: Array<Seen & { auth: string | null }> = [];
  const v = await apiVision(conf, { fetch: api(() => ({ json: { choices: [{ message: { content: '{"plate_visible":true}' } }] } }), seen) })
    .read({ system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,QUJD', maxOutputTokens: 50, purpose: 'plate_detect' }, []);
  assert.ok(v.ok);
  const msg = (seen[0]!.body as { messages: Array<{ content: unknown }> }).messages[1]!.content as Array<{ type: string; image_url?: { url: string } }>;
  assert.equal(msg[1]!.image_url!.url, 'data:image/jpeg;base64,QUJD');
  // REQ-931 (Dec 22): the image model's thinking is off by its own switch, and an answer filed under reasoning_content is read
  const sent = seen[0]!.body as { chat_template_kwargs?: unknown; reasoning_effort?: string };
  assert.deepEqual([sent.chat_template_kwargs, sent.reasoning_effort], [{ enable_thinking: false }, undefined]);
  const filed = await apiVision(conf, { fetch: api(() => ({ json: { choices: [{ message: { content: null, reasoning_content: '{"plate_visible":false}' } }] } })) })
    .read({ system: 's', prompt: 'p', imageDataUrl: 'data:image/jpeg;base64,QUJD', maxOutputTokens: 50, purpose: 'plate_detect' }, []);
  assert.ok(filed.ok && (filed.data as { plate_visible: boolean }).plate_visible === false);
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

test('REQ-931: a guide rewrite gets room for the whole chapter in its JSON answer', async () => {
  const { rewriteMaxTokens } = await import('../../features/guides/upkeep.ts');
  assert.equal(rewriteMaxTokens('short'), 4000);
  assert.equal(rewriteMaxTokens('x'.repeat(24_000)), 9500);
  assert.equal(rewriteMaxTokens('x'.repeat(90_000)), 16000);
});

test('REQ-934: guide buttons are renamed by code only when each has one clear new name, and the chapter then passes', async () => {
  const { labelOnlyRewrite, labelsCodeSafe, rewriteProblems } = await import('../../features/guides/upkeep.ts');
  const body = '## Send an offer\n\n1. Open the request.\n2. Press **Send offer**.\n';
  const one = [{ label: 'Send offer', closest: ['Send the offer'] }];
  assert.equal(labelsCodeSafe(one), true);
  const out = labelOnlyRewrite(body, one);
  assert.deepEqual(rewriteProblems(body, out.body_md, ['Send the offer']), []);
  assert.equal(labelsCodeSafe([{ label: 'Send offer', closest: ['Send the offer', 'Send a quote'] }]), false);
  assert.equal(labelsCodeSafe([]), false);
});

