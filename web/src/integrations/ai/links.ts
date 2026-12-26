import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import type { ChainDeps, Served } from './chain';
import { apiConfFrom, onPaidPlan, type ApiConf } from './api';

// r48 part AI (3095), REQ-836: what the chain (chain.ts) needs on the site: the record of each call (server_ai_served, never
// awaited), the month's spend guard and the paid AI API's settings (api.ts).
const SR = { role: 'service_role' as const };

/** The paid AI API's settings (AI_API_KEY and friends), or null when this host has none. */
export function apiConf(): ApiConf | null {
  const e = env();
  const c = apiConfFrom(e as unknown as Record<string, string | undefined>);
  // REQ-931: on the live site a missing setting is never silent. Once per start it goes to the log and to Settings > Usage
  // (app.ai_served: purpose config, provider none, reason not_configured), so ai-check and an Admin see why AI is off.
  if (!c && !warned && e.APP_ENV === 'production' && e.LLM_PROVIDER !== 'fake') {
    warned = true;
    console.error('[ai] the AI API is not configured (AI_API_KEY, and AI_API_BASE or CLOUDFLARE_ACCOUNT_ID): every AI feature is off');
    void rpc('server_ai_served' as never, { p: { purpose: 'config', provider: 'none', ok: false, reason: 'not_configured', ms: 0 } as unknown as Json } as never, SR).catch(() => undefined);
  }
  return c;
}
let warned = false;

/** REQ-836: this month's paid API spend against its stop line (server_ai_spend, which also opens the Admin To do at the
 *  alert line). Read at most once a minute; unreadable is not stopped (chat never depends on it anyway). */
let spend: { at: number; stopped: boolean; shareUsed: boolean; dayUsed: boolean } | null = null;
async function readSpend() {
  if (spend && Date.now() - spend.at < 60_000) return spend;
  const r = (await rpc('server_ai_spend' as never, {} as never, SR).catch(() => null)) as unknown as { stopped?: boolean; day_share_used?: boolean; day_usd_used?: boolean } | null;
  spend = { at: Date.now(), stopped: r?.stopped === true, shareUsed: r?.day_share_used === true, dayUsed: r?.day_usd_used === true };
  return spend;
}
export const apiStopped = async (): Promise<boolean> => (await readSpend()).stopped;
/** Background work's part of a day (UTC, as Cloudflare counts). Free plan (REQ-1377): 40% of the free day, for photo and speech reads;
 *  background text costs nothing there (api.ts refuses it) and its first answer tells that the paid plan is back. Paid plan (REQ-1407,
 *  7775): every kind stops at the day's use the plan includes. */
const shareUsed = async (text: boolean): Promise<boolean> => {
  if (apiConf()?.provider !== 'workers_ai') return false;
  if (onPaidPlan()) return (await readSpend()).dayUsed;
  return !text && (await readSpend()).shareUsed;
};

export function chainDeps(): ChainDeps {
  return {
    apiStopped, shareUsed,
    // the API is recorded as its provider (workers_ai; another provider is 'none' until app.ai_served knows it)
    served: (s: Served) => {
      const p = s.provider === 'api' ? { ...s, provider: apiConf()?.provider ?? 'api' } : s;
      void rpc('server_ai_served' as never, { p: p as unknown as Json } as never, SR).catch(() => undefined);
    }
  };
}
