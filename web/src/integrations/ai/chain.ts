import type { GenerateRequest, GenerateResult, TextGenerator } from '../llm/types.ts';
import type { VisionModel, VisionRequest, VisionResult } from '../vision/types.ts';
import type { Transcriber, TranscribeRequest, TranscribeResult } from '../transcribe/types.ts';
import { PERSON_PURPOSES, TASK_PURPOSE } from './purposes.ts';

// REQ-836 (Dec 7, reverses REQ-732): the paid AI API (api.ts: any OpenAI-compatible provider; Workers AI today) answers
// every AI call; the server's own model was removed. Every call goes through one chain so each is recorded
// (server_ai_served, Admin > Settings > Usage), counted against the month's spend guard and waits in its lane (queue.ts)
// behind people's requests.

export type Provider = 'api';

/** the owner, Dec 7: car and listing photo work (sorting, marks, plates, colour, checks) goes through the Gemini subscription in
 *  the CarmaCars Chrome (Admin > Listings > Gemini studio), never the paid API. */
export const PHOTO_PURPOSES: ReadonlySet<string> = new Set(['photo_sort', 'photo_check', 'plate_detect', 'colour_read']);

/** The providers a purpose is asked: the API, never for photo work (no AI there: the callers keep their plain fallback). */
export function providerOrder(purpose = ''): Provider[] { return PHOTO_PURPOSES.has(purpose) ? [] : ['api']; }

/** One served (or failed) call, for Admin > Settings > Usage (server_ai_served). provider 'none': no link could answer.
 *  usd: what the paid API charged for it (the spend guard adds these up). */
export interface Served { purpose: string; provider: Provider | 'none'; ok: boolean; reason?: string | null; ms: number; model?: string | null; usd?: number }

export interface ChainDeps {
  /** Records a call; never awaited by the caller's answer, never throws. */
  served(s: Served): void;
  /** REQ-836 spend guard: true when this month's API spend reached the stop line; background work then skips the API
   *  (a person's call never does). Missing or failing: not stopped. */
  apiStopped?: () => Promise<boolean>;
  /** REQ-1377: true when background work has had its part of today's free allowance (freeShareUsed, links.ts): background
   *  photo and speech reads then wait for tomorrow, so the rest of the day's allowance stays for licences and people. */
  shareUsed?: () => Promise<boolean>;
  now?: () => number;
}

type Fail = { ok: false; reason: string; message: string };
const PASS_ON = new Set(['quota', 'unavailable', 'timeout', 'invalid_output']);

/** Runs a call down the chain: the first link that answers wins. With no answer: the quota refusal if any link gave one
 *  (callers then wait for the allowance, nothing is counted), else the last failure. */
async function run<R extends { ok: boolean }>(purpose: string, links: Partial<Record<Provider, unknown>>, deps: ChainDeps, call: (p: Provider) => Promise<R>, none: () => R, modelOf: (r: R) => string | null, shared = true): Promise<R> {
  const now = deps.now ?? Date.now;
  const order = providerOrder(purpose).filter((p) => links[p]);
  let last: R | null = null, quota: R | null = null;
  for (const p of order) {
    if (p === 'api' && !PERSON_PURPOSES.has(purpose) && deps.apiStopped && (await deps.apiStopped().catch(() => false))) {
      const stop = { ok: false, reason: 'quota', message: 'This month\'s AI spend reached its stop line (Admin To do): background AI work waits for next month' } as unknown as R;
      try { deps.served({ purpose, provider: p, ok: false, reason: 'quota', ms: 0 }); } catch { /* ignore */ }
      last = stop; quota = quota ?? stop;
      continue;
    }
    if (shared && !PERSON_PURPOSES.has(purpose) && deps.shareUsed && (await deps.shareUsed().catch(() => false))) {
      const stop = { ok: false, reason: 'quota', message: 'The rest of today\'s free AI allowance is kept for licences and people who wait: tried again tomorrow' } as unknown as R;
      try { deps.served({ purpose, provider: p, ok: false, reason: 'day_share', ms: 0 }); } catch { /* ignore */ }
      last = stop; quota = quota ?? stop;
      continue;
    }
    const t0 = now();
    let r: R;
    try { r = await call(p); } catch (e) { r = { ok: false, reason: 'unavailable', message: e instanceof Error ? e.message.slice(0, 200) : 'failed' } as unknown as R; }
    const f = r as unknown as Fail;
    const usd = (r as { usage?: { usd?: number }; usd?: number }).usage?.usd ?? (r as { usd?: number }).usd;
    try { deps.served({ purpose, provider: p, ok: r.ok, reason: r.ok ? null : f.reason, ms: Math.max(0, now() - t0), model: modelOf(r), ...(usd ? { usd } : {}) }); } catch { /* the record never stops a call */ }
    if (r.ok) return r;
    last = r;
    if (f.reason === 'quota' && !quota) quota = r;
    if (!PASS_ON.has(f.reason)) break;
  }
  if (!order.length) { try { deps.served({ purpose, provider: 'none', ok: false, reason: 'unavailable', ms: 0 }); } catch { /* ignore */ } }
  return quota ?? last ?? none();
}

const NONE_MSG = 'No AI is connected on this host (AI_API_KEY is not set)';

export function chainText(links: Partial<Record<Provider, TextGenerator>>, deps: ChainDeps): TextGenerator {
  const first = links.api;
  return {
    name: first?.name ?? 'fake',
    model: first?.model ?? 'none',
    generate<T>(req: GenerateRequest): Promise<GenerateResult<T>> {
      const purpose = TASK_PURPOSE[req.task] ?? req.task;
      return run<GenerateResult<T>>(purpose, links, deps, (p) => links[p]!.generate<T>(req), () => ({ ok: false, reason: 'unavailable', message: NONE_MSG }), (r) => (r.ok ? r.model : null),
        // background text costs nothing on the free plan (api.ts refuses it there), and its first answer tells that the paid plan is back
        false);
    }
  };
}

export function chainVision(links: Partial<Record<Provider, VisionModel>>, deps: ChainDeps): VisionModel {
  const first = links.api;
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
  const first = links.api;
  const safe = links;
  return {
    name: first?.name ?? 'fake',
    transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
      return run<TranscribeResult>(purpose, safe, deps, (p) => safe[p]!.transcribe(req),
        () => ({ ok: false, reason: 'unavailable', message: 'Speech to text is not connected on this host (AI_API_KEY is not set)' }), (r) => r.model ?? null);
    }
  };
}
