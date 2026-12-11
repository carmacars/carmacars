import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import type { ChainDeps, Served } from './chain';
import { apiConfFrom, type ApiConf } from './api';

// r48 part AI (3095), REQ-836: what the chain (chain.ts) needs on the site: the record of each call (server_ai_served, never
// awaited), the month's spend guard and the paid AI API's settings (api.ts).
const SR = { role: 'service_role' as const };

/** The paid AI API's settings (AI_API_KEY and friends), or null when this host has none. */
export function apiConf(): ApiConf | null {
  return apiConfFrom(env() as unknown as Record<string, string | undefined>);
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
    // the API is recorded as its provider (workers_ai; another provider is 'none' until app.ai_served knows it)
    served: (s: Served) => {
      const p = s.provider === 'api' ? { ...s, provider: apiConf()?.provider ?? 'api' } : s;
      void rpc('server_ai_served' as never, { p: p as unknown as Json } as never, SR).catch(() => undefined);
    }
  };
}
