import type { GenerateRequest, GenerateResult, TextGenerator } from '../llm/types.ts';
import type { VisionModel, VisionRequest, VisionResult } from '../vision/types.ts';
import type { Transcriber, TranscribeRequest, TranscribeResult } from '../transcribe/types.ts';
import { TASK_PURPOSE } from './purposes.ts';

// REQ-732: the server's own model (Ollama carmacars-llm for text and images, whisper.cpp carmacars-stt for speech) is the only
// AI of the site: no Workers AI, no Gemini, no Claude or any other provider. Every AI call goes through one chain so each
// is recorded (server_ai_served, shown in Admin > Settings > Usage) and waits in the local queue (queue.ts) behind people's requests.
// Old rows may still say workers_ai or gemini: the type keeps them readable, nothing writes them.

export type Provider = 'local';

/** The only provider a purpose is asked. */
export function providerOrder(): Provider[] { return ['local']; }

/** One served (or failed) call, for Admin > Settings > Usage (server_ai_served). provider 'none': no link could answer. */
export interface Served { purpose: string; provider: Provider | 'none'; ok: boolean; reason?: string | null; ms: number; model?: string | null }

export interface ChainDeps {
  /** Records a call; never awaited by the caller's answer, never throws. */
  served(s: Served): void;
  now?: () => number;
}

type Fail = { ok: false; reason: string; message: string };
const PASS_ON = new Set(['quota', 'unavailable', 'timeout', 'invalid_output']);

/** Runs a call down the chain: the first link that answers wins. With no answer: the quota refusal if any link gave one
 *  (callers then wait for the allowance, nothing is counted), else the last failure. */
async function run<R extends { ok: boolean }>(purpose: string, links: Partial<Record<Provider, unknown>>, deps: ChainDeps, call: (p: Provider) => Promise<R>, none: () => R, modelOf: (r: R) => string | null): Promise<R> {
  const now = deps.now ?? Date.now;
  const order = providerOrder().filter((p) => links[p]);
  let last: R | null = null, quota: R | null = null;
  for (const p of order) {
    const t0 = now();
    let r: R;
    try { r = await call(p); } catch (e) { r = { ok: false, reason: 'unavailable', message: e instanceof Error ? e.message.slice(0, 200) : 'failed' } as unknown as R; }
    const f = r as unknown as Fail;
    try { deps.served({ purpose, provider: p, ok: r.ok, reason: r.ok ? null : f.reason, ms: Math.max(0, now() - t0), model: modelOf(r) }); } catch { /* the record never stops a call */ }
    if (r.ok) return r;
    last = r;
    if (f.reason === 'quota' && !quota) quota = r;
    if (!PASS_ON.has(f.reason)) break;
  }
  if (!order.length) { try { deps.served({ purpose, provider: 'none', ok: false, reason: 'unavailable', ms: 0 }); } catch { /* ignore */ } }
  return quota ?? last ?? none();
}

const NONE_MSG = 'The server\'s local AI model is not connected on this host';

export function chainText(links: Partial<Record<Provider, TextGenerator>>, deps: ChainDeps): TextGenerator {
  const first = links.local;
  return {
    name: first?.name ?? 'fake',
    model: first?.model ?? 'none',
    generate<T>(req: GenerateRequest): Promise<GenerateResult<T>> {
      const purpose = TASK_PURPOSE[req.task] ?? req.task;
      return run<GenerateResult<T>>(purpose, links, deps, (p) => links[p]!.generate<T>(req), () => ({ ok: false, reason: 'unavailable', message: NONE_MSG }), (r) => (r.ok ? r.model : null));
    }
  };
}

export function chainVision(links: Partial<Record<Provider, VisionModel>>, deps: ChainDeps): VisionModel {
  const first = links.local;
  return {
    name: first?.name ?? 'fake',
    read(req: VisionRequest, models: string[]): Promise<VisionResult> {
      const tried: string[] = [];
      return run<VisionResult>(req.purpose, links, deps, async (p) => {
        const r = await links[p]!.read(req, models);
        tried.push(...r.tried);
        return { ...r, tried: [...tried] };
      }, () => ({ ok: false, reason: 'unavailable', message: NONE_MSG, tried }), (r) => r.model ?? null);
    }
  };
}

export function chainTranscriber(links: Partial<Record<Provider, Transcriber>>, deps: ChainDeps, purpose: string): Transcriber {
  const first = links.local;
  const safe = links;
  return {
    name: first?.name ?? 'fake',
    transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
      return run<TranscribeResult>(purpose, safe, deps, (p) => safe[p]!.transcribe(req),
        () => ({ ok: false, reason: 'unavailable', message: 'Speech to text is not connected on this server (the local speech model is not set up)' }), (r) => r.model ?? null);
    }
  };
}
