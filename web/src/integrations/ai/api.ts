// REQ-836 (the owner, Dec 7): the site's AI runs on a paid API; the server's own model was removed. One adapter for any provider that speaks
// the OpenAI Chat Completions shape (Cloudflare Workers AI's /ai/v1, Moonshot's Kimi, OpenRouter, a local Ollama too): the
// provider and the models are settings (AI_API_BASE, AI_API_KEY, AI_TEXT_MODEL, AI_VISION_MODEL, AI_STT_MODEL), never code,
// so switching provider is a settings change. Calls wait in a shared lane (queue.ts): people first, a breaker while the
// API is down. Every failure is an answer, never a throw. Pure (fetch is passed in): the unit tests run it against a stand-in.

import { createLane } from './queue.ts';
import type { GenerateRequest, GenerateResult, TextGenerator } from '../llm/types.ts';
import type { VisionModel, VisionRequest, VisionResult } from '../vision/types.ts';
import type { Transcriber, TranscribeRequest, TranscribeResult } from '../transcribe/types.ts';
import { jsonFrom, jsonIn } from './json.ts';
import { priorityOf } from './queue.ts';
import { TASK_PURPOSE } from './purposes.ts';

type Fetch = typeof fetch;
import type { Priority } from './queue.ts';

export type ChatFail = { ok: false; reason: 'timeout' | 'unavailable' | 'invalid_output' | 'quota'; message: string };
export type ChatOut = { ok: true; content: string; promptTokens: number; outputTokens: number; model: string } | ChatFail;

/** One chat turn: a system prompt and one user message (with images for a vision model), or a conversation (turns). */
export interface ChatIn {
  system: string;
  user: string;
  /** a conversation instead of one user message (the staff assistant): the earlier turns, the last one the newest */
  turns?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** images as base64 or data URLs */
  images?: string[];
  /** a JSON schema to enforce, or 'json' */
  format: Record<string, unknown> | 'json';
  maxTokens: number;
  temperature: number;
  /** REQ-836: never answered by the stand-in model of a Workers Free account (freeStandIn) */
  noStandIn?: boolean;
  /** Waits in the API lane behind earlier calls, people first; without it the call runs at once (tests). */
  priority?: Priority;
}

export interface ApiConf {
  /** the OpenAI-compatible base, ending before /chat/completions */
  base: string;
  key: string;
  textModel: string;
  visionModel: string;
  sttModel: string;
  /** 'workers_ai' when the base is Cloudflare's, else 'api' (recorded with each call) */
  provider: 'workers_ai' | 'api';
  /** US$ per million tokens in and out (text model, vision model) and per audio minute: each call's cost for the spend guard */
  price: { text: [number, number]; vision: [number, number]; sttMinute: number };
}

/** Cloudflare Workers AI (decision Dec 7, docs/owner/ai-provider.md): DeepSeek V4.1 Flash writes and judges, Qwen 3.8 27B
 *  reads images, Whisper large v3 turbo for speech. Prices from developers.cloudflare.com/workers-ai/platform/pricing (Dec 6). */
export const API_DEFAULTS = {
  text: '@cf/deepseek-ai/deepseek-v4.1-flash-1017', vision: '@cf/qwen/qwen3.8-27b', stt: '@cf/openai/whisper-large-v3-turbo',
  price: { text: [0.30, 1.20] as [number, number], vision: [0.45, 3.20] as [number, number], sttMinute: 0.000513 }
} as const;

const num = (v: string | undefined) => { const n = Number(v); return v?.trim() && Number.isFinite(n) && n >= 0 ? n : null; };
const pair = (v: string | undefined): [number, number] | null => { const [a, b] = (v ?? '').split(',').map((x) => num(x)); return a != null && b != null ? [a, b] : null; };

/** The settings, or null when no key is set (no paid AI on this host). Without AI_API_BASE the base is Workers AI on CLOUDFLARE_ACCOUNT_ID. */
export function apiConfFrom(e: Record<string, string | undefined>): ApiConf | null {
  const key = e.AI_API_KEY?.trim();
  const acct = e.CLOUDFLARE_ACCOUNT_ID?.trim();
  const base = (e.AI_API_BASE?.trim() || (acct ? `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1` : '')).replace(/\/$/, '');
  if (!key || !base) return null;
  return {
    base, key, provider: /api\.cloudflare\.com\/client\/v4\/accounts\/[^/]+\/ai\/v1$/.test(base) ? 'workers_ai' : 'api',
    textModel: e.AI_TEXT_MODEL?.trim() || API_DEFAULTS.text,
    visionModel: e.AI_VISION_MODEL?.trim() || API_DEFAULTS.vision,
    sttModel: e.AI_STT_MODEL?.trim() || API_DEFAULTS.stt,
    // another model or provider: its prices as "in,out" per million tokens (AI_TEXT_PRICE, AI_VISION_PRICE) and per minute (AI_STT_PRICE)
    price: { text: pair(e.AI_TEXT_PRICE) ?? [...API_DEFAULTS.price.text], vision: pair(e.AI_VISION_PRICE) ?? [...API_DEFAULTS.price.vision], sttMinute: num(e.AI_STT_PRICE) ?? API_DEFAULTS.price.sttMinute }
  };
}

/** Many calls at once (the API scales); AI_API_CONCURRENCY changes it. A person still goes before background work. */
export const apiLane = createLane({ concurrency: Math.max(1, Number(process.env.AI_API_CONCURRENCY) || 6), breakAfter: 5, breakMs: 30_000, preempt: false, label: 'The AI API' });

/** Rate limited (429) or the provider's own overload (503, 529): wait and ask again, a person 6 times, background work 3 times. */
const RETRY_WAIT_MS = Number(process.env.AI_API_RETRY_WAIT_MS) || 5_000;
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => { const t = setTimeout(done, ms); signal?.addEventListener('abort', () => { clearTimeout(t); done(); }, { once: true }); });

/** One chat turn on the API. A schema the provider refuses (a 400) is asked again without one; the prompt asks for JSON anyway. */
export function apiChat(conf: ApiConf, model: string, c: ChatIn, timeoutMs: number, f: Fetch = fetch): Promise<ChatOut> {
  const go = (signal?: AbortSignal) => apiNow(conf, model, c, timeoutMs, f, signal);
  if (!c.priority) return go();
  // REQ-807, REQ-1029: keyed by model and input kind, so background calls that keep timing out are skipped with the backoff
  return apiLane.run(c.priority, go, (message): ChatOut => ({ ok: false, reason: 'unavailable', message }), `${model}|${c.images?.length ? 'image' : 'text'}`);
}

async function apiNow(conf: ApiConf, model: string, c: ChatIn, timeoutMs: number, f: Fetch, signal?: AbortSignal): Promise<ChatOut> {
  const tries = c.priority === 'person' ? 6 : 3;
  let r = await apiOnce(conf, model, c, timeoutMs, f, signal);
  for (let i = 1; i < tries && !r.ok && 'busy' in r && !signal?.aborted; i++) { await sleep(RETRY_WAIT_MS * i, signal); r = await apiOnce(conf, model, c, timeoutMs, f, signal); }
  if (r.ok || !('busy' in r)) return r;
  return { ok: false, reason: 'unavailable', message: r.message };
}

/** REQ-836 (Dec 24): Workers Paid lapsed on Dec 21 and Cloudflare then refused every text call (403 "not available on the
 *  Workers Free plan"), while the image model kept answering inside the free daily allowance. It also writes text, so it
 *  answers until the plan is back; the text model is asked first every time, so nothing has to be switched back.
 *  REQ-1377 (Dec 25): only for a person who waits. The free allowance is one for all: car texts and guides written in the
 *  background had used it up by the morning, and no licence photo could be read until midnight UTC. */
const freeStandIn = (conf: ApiConf, model: string, err: string): string | null =>
  conf.provider === 'workers_ai' && model === conf.textModel && model !== conf.visionModel && /not available on the Workers Free plan/i.test(err) ? conf.visionModel : null;

/** Whether the account is on the paid plan, as the text model's answers show it: null (counted as free) from a start until
 *  the first text call, which comes within the hour. In process. */
let paid: boolean | null = null;
export const onPaidPlan = (): boolean => paid === true;

type Busy = { ok: false; reason: 'unavailable'; message: string; busy: true };

async function apiOnce(conf: ApiConf, model: string, c: ChatIn, timeoutMs: number, f: Fetch, signal?: AbortSignal): Promise<ChatOut | Busy> {
  const name = conf.provider === 'workers_ai' ? 'Workers AI' : 'The AI API';
  const tag = `${conf.provider}:${model}`;
  const user = c.images?.length
    ? [{ type: 'text', text: c.user }, ...c.images.map((b64) => ({ type: 'image_url', image_url: { url: b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}` } }))]
    : c.user;
  const ask = async (schema: boolean): Promise<ChatOut | Busy | { refused: true } | { standIn: string }> => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    const stop = () => ctl.abort();
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    try {
      const r = await f(`${conf.base}/chat/completions`, {
        method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${conf.key}` },
        body: JSON.stringify({
          model, temperature: c.temperature, max_tokens: c.maxTokens,
          // REQ-931 (Dec 12): the text model reasons by default (effort high). Live, the reasoning used up max_tokens, the answer
          // came back empty ("invalid_output" on 52 of 57 calls) and every token was still billed. Our tasks need no reasoning.
          ...(conf.provider === 'workers_ai' && model === conf.textModel ? { reasoning_effort: 'none' } : {}),
          // Dec 22: the image model reasons too, and every licence and dashboard read since Dec 15 ran out of tokens the same way. It
          // refuses reasoning_effort "none" (400); its own switch is enable_thinking (checked live with vps-ops ai-check).
          ...(conf.provider === 'workers_ai' && model !== conf.textModel ? { chat_template_kwargs: { enable_thinking: false } } : {}),
          messages: [{ role: 'system', content: c.system }, ...(c.turns?.length ? c.turns : [{ role: 'user', content: user }])],
          ...(schema ? { response_format: c.format === 'json' ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: 'answer', schema: c.format } } } : {})
        })
      });
      const j = (await r.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: unknown; errors?: Array<{ message?: string }> } | null;
      const err = (typeof j?.error === 'string' ? j.error : (j?.error as { message?: string } | undefined)?.message) ?? j?.errors?.[0]?.message ?? '';
      // the free allowance is used up until midnight UTC: asking again in 5 seconds only keeps the person waiting
      if (r.status === 429 && /daily free allocation/i.test(err)) return { ok: false, reason: 'unavailable', message: `${name}: the free allowance of today is used up` };
      if (r.status === 429 || r.status === 503 || r.status === 529) return { ok: false, reason: 'unavailable', busy: true, message: `${name} answered ${r.status}${err ? `: ${err.slice(0, 160)}` : ''}` };
      if (conf.provider === 'workers_ai' && model === conf.textModel) {
        if (r.ok) paid = true;
        else if (r.status === 403 && /Workers Free plan/i.test(err)) paid = false;
      }
      const standIn = r.status === 403 && !c.noStandIn && c.priority !== 'background' ? freeStandIn(conf, model, err) : null;
      if (standIn) return { standIn };
      // a refused key is not an outage to wait out: invalid_output passes the call on without opening the lane's breaker
      // the free plan's refusal is a wait for the paid plan, never a failed attempt of the caller (REQ-1377)
      if (r.status === 401 || r.status === 403) return { ok: false, reason: /Workers Free plan/i.test(err) ? 'quota' : 'invalid_output', message: `${name} refused the key or the model (${r.status}): check AI_API_KEY and the Workers Paid plan${err ? `: ${err.slice(0, 120)}` : ''}` };
      // only a request the provider could not read (its schema) is asked again without one: anything else would be billed twice
      if (!r.ok) return schema && (r.status === 400 || r.status === 422) ? { refused: true } : { ok: false, reason: 'unavailable', message: `${name} answered ${r.status}${err ? `: ${err.slice(0, 160)}` : ''}` };
      // with thinking off, Workers AI may file the whole answer under reasoning_content and leave content empty
      const m = j?.choices?.[0]?.message;
      const raw = m?.content || (c.images?.length || model !== conf.textModel ? m?.reasoning_content : null);
      // some models answer the object itself when a schema is asked
      const content = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? JSON.stringify(raw) : '';
      return { ok: true, content, promptTokens: j?.usage?.prompt_tokens ?? Math.ceil((c.system.length + c.user.length) / 4), outputTokens: j?.usage?.completion_tokens ?? Math.ceil(content.length / 4), model: tag };
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return { ok: false, reason: 'timeout', message: `${name} did not answer within ${Math.round(timeoutMs / 1000)} seconds` };
      return { ok: false, reason: 'unavailable', message: `${name} is not reachable` };
    } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
  };
  const first = await ask(true);
  if ('standIn' in first) return apiOnce(conf, first.standIn, c, timeoutMs, f, signal);
  if ('refused' in first) { const again = await ask(false); return 'refused' in again || 'standIn' in again ? { ok: false, reason: 'unavailable', message: `${name} refused the request` } : again; }
  return first;
}

/** Text tasks (listing copy, chat, summaries, scoring, translation). 2 minutes is plenty for an API; a caller may ask longer. */
export function apiText(conf: ApiConf, timeoutMs = 0, f: Fetch = fetch): TextGenerator {
  const wait = Math.max(timeoutMs || 0, 120_000);
  return {
    name: 'api',
    model: `${conf.provider}:${conf.textModel}`,
    async generate<T>(req: GenerateRequest): Promise<GenerateResult<T>> {
      const r = await apiChat(conf, conf.textModel, {
        system: `${req.system}\nReply with one JSON object only.`, user: req.prompt, format: schemaOf(req.schema),
        maxTokens: req.maxOutputTokens, temperature: req.temperature ?? 0.4, priority: priorityOf(TASK_PURPOSE[req.task] ?? req.task),
        // an estimate decides whether a car gets the Protection Plan;
        // a pass can hire a Sales applicant by itself: only the model chosen for it scores (staff read the answers meanwhile)
        noStandIn: req.task === 'interview_score' || req.task === 'value_estimate'
      }, wait, f);
      if (!r.ok) return r;
      const usage = { inputTokens: r.promptTokens, outputTokens: r.outputTokens, neurons: 0, usd: usdOf(conf.price.text, r.promptTokens, r.outputTokens) };
      const data = jsonIn(r.content);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'invalid_output', message: 'The AI did not answer one JSON object', usage };
      return { ok: true, data: data as T, model: r.model, usage };
    }
  };
}

/** Image reads (licence, VIN, plate, odometer, receipts, photo sort). The image goes as a data URL. */
export function apiVision(conf: ApiConf, o: { timeoutMs?: number; fetch?: Fetch } = {}): VisionModel {
  const wait = Math.max(o.timeoutMs ?? 0, 120_000);
  return {
    name: 'api',
    async read(req: VisionRequest): Promise<VisionResult> {
      const tag = `${conf.provider}:${conf.visionModel}`;
      const tried = [tag];
      if (!req.imageDataUrl.replace(/^data:[^,]+,/, '')) return { ok: false, reason: 'invalid_output', message: 'No image to read', tried };
      const r = await apiChat(conf, conf.visionModel, {
        system: `${req.system}\nReply with one JSON object only.`, user: req.prompt, images: [req.imageDataUrl], format: schemaOf(req.schema),
        maxTokens: req.maxOutputTokens, temperature: 0, priority: priorityOf(req.purpose)
      }, wait, o.fetch ?? fetch);
      if (!r.ok) return { ...r, model: tag, tried };
      const usage = { inputTokens: r.promptTokens, outputTokens: r.outputTokens, neurons: 0, usd: usdOf(conf.price.vision, r.promptTokens, r.outputTokens) };
      const data = jsonFrom(r.content);
      if (!data || typeof data !== 'object') return { ok: false, reason: 'invalid_output', message: 'The AI did not answer in JSON', model: r.model, usage, tried };
      return { ok: true, data, model: r.model, usage, tried };
    }
  };
}

/** What a call cost in US$, from its token counts. */
export const usdOf = (p: [number, number], inTok: number, outTok: number) => Math.round(((inTok * p[0] + outTok * p[1]) / 1e6) * 1e6) / 1e6;

/** A JSON schema the API can enforce (an object with properties), else plain JSON mode. */
export function schemaOf(schema: Record<string, unknown> | undefined): Record<string, unknown> | 'json' {
  return schema && schema.type === 'object' && schema.properties && typeof schema.properties === 'object' ? schema : 'json';
}

export function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Speech to text. Workers AI: its own run endpoint (the audio as base64, voice detection on). Any other provider: the
 *  OpenAI /audio/transcriptions form. A person's recording goes before background work. */
export function apiTranscriber(conf: ApiConf, f: Fetch = fetch, purpose = 'call_transcribe'): Transcriber {
  return {
    name: 'api',
    transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
      const model = `${conf.provider}:${conf.sttModel}`;
      return apiLane.run(priorityOf(purpose), (signal) => transcribeNow(conf, f, req, signal), (message): TranscribeResult => ({ ok: false, reason: 'unavailable', message, model, neurons: 0 }));
    }
  };
}

async function transcribeNow(conf: ApiConf, f: Fetch, req: TranscribeRequest, signal?: AbortSignal): Promise<TranscribeResult> {
  const model = `${conf.provider}:${conf.sttModel}`;
  const timeoutMs = Math.max(120_000, Math.ceil(Math.max(req.seconds, 1) * 500));
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  const stop = () => ctl.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  try {
    let r: Response;
    if (conf.provider === 'workers_ai') {
      r = await f(`${conf.base.replace(/\/v1$/, '')}/run/${conf.sttModel}`, {
        method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${conf.key}` },
        body: JSON.stringify({ audio: base64(req.audio), language: 'en', vad_filter: true })
      });
    } else {
      const form = new FormData();
      const ext = /webm/.test(req.type) ? 'webm' : /ogg|opus/.test(req.type) ? 'ogg' : /wav/.test(req.type) ? 'wav' : /mp4|m4a|aac/.test(req.type) ? 'm4a' : 'mp3';
      form.append('file', new Blob([req.audio as BlobPart], { type: req.type || 'application/octet-stream' }), `audio.${ext}`);
      form.append('model', conf.sttModel);
      form.append('language', 'en');
      r = await f(`${conf.base}/audio/transcriptions`, { method: 'POST', body: form, signal: ctl.signal, headers: { authorization: `Bearer ${conf.key}` } });
    }
    const j = (await r.json().catch(() => null)) as { text?: unknown; result?: { text?: unknown }; errors?: Array<{ message?: string }> } | null;
    if (!r.ok) return { ok: false, reason: 'unavailable', message: `Speech to text answered ${r.status}${j?.errors?.[0]?.message ? `: ${j.errors[0].message.slice(0, 160)}` : ''}`, model, neurons: 0 };
    const text = j?.result?.text ?? j?.text;
    if (typeof text !== 'string') return { ok: false, reason: 'invalid_output', message: 'Speech to text returned no text', model, neurons: 0 };
    return { ok: true, text: text.replace(/\s+/g, ' ').trim(), model, neurons: 0, usd: Math.round((Math.max(req.seconds, 1) / 60) * conf.price.sttMinute * 1e6) / 1e6 };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return { ok: false, reason: 'timeout', message: `Speech to text did not answer within ${Math.round(timeoutMs / 1000)} seconds`, model, neurons: 0 };
    return { ok: false, reason: 'unavailable', message: 'Speech to text is not reachable', model, neurons: 0 };
  } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
}
