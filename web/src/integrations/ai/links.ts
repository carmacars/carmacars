import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import type { ChainDeps, Served } from './chain';
import { localReady, type LocalReady } from './ollama';
import { apiConfFrom, type ApiConf } from './api';

// r48 part AI (3095), REQ-836: what the chain (chain.ts) needs on the site: the record of each call (server_ai_served, never
// awaited), the paid AI API's settings (api.ts) and the server's local models (infra/vps/ai) while they are still configured.
const SR = { role: 'service_role' as const };

export const LOCAL_DEFAULTS = { text: 'qwen2.5:3b', vision: 'qwen2.5vl:3b' } as const;

/** The paid AI API's settings (AI_API_KEY and friends), or null when this host has none. */
export function apiConf(): ApiConf | null {
  return apiConfFrom(env() as unknown as Record<string, string | undefined>);
}

export function localConf() {
  const e = env();
  return {
    llmUrl: e.LOCAL_LLM_URL?.trim() || undefined,
    sttUrl: e.LOCAL_STT_URL?.trim() || undefined,
    textModel: e.LOCAL_LLM_MODEL?.trim() || LOCAL_DEFAULTS.text,
    visionModel: e.LOCAL_VISION_MODEL?.trim() || LOCAL_DEFAULTS.vision,
    textDigest: e.LOCAL_LLM_DIGEST?.trim() || undefined,
    visionDigest: e.LOCAL_VISION_DIGEST?.trim() || undefined
  };
}

let ready: { at: number; v: LocalReady } | null = null;
/** The local models ready now (read at most once a minute; a model still downloading, or with another digest, is not). */
export async function localNow(): Promise<LocalReady> {
  const c = localConf();
  if (!c.llmUrl && !c.sttUrl) return { text: false, vision: false, stt: false, textModel: null, visionModel: null, sttModel: null, detail: 'no local models on this host' };
  if (ready && Date.now() - ready.at < 60_000) return ready.v;
  const v = await localReady(c);
  ready = { at: Date.now(), v };
  return v;
}

/** REQ-836: this month's paid API spend against its stop line (server_ai_spend, which also opens the Admin To do at the
 *  alert line). Read at most once a minute; unreadable is not stopped (chat never depends on it anyway). */
let spend: { at: number; stopped: boolean } | null = null;
export async function apiStopped(): Promise<boolean> {
  if (spend && Date.now() - spend.at < 60_000) return spend.stopped;
  const r = (await rpc('server_ai_spend' as never, {} as never, SR).catch(() => null)) as unknown as { stopped?: boolean } | null;
  spend = { at: Date.now(), stopped: r?.stopped === true };
  return spend.stopped;
}

export function chainDeps(): ChainDeps {
  return {
    apiStopped,
    // the API is recorded as its provider (workers_ai: the only one app.ai_served knows today besides local)
    served: (s: Served) => {
      const p = s.provider === 'api' ? { ...s, provider: apiConf()?.provider ?? 'api' } : s;
      void rpc('server_ai_served' as never, { p: p as unknown as Json } as never, SR).catch(() => undefined);
    }
  };
}
