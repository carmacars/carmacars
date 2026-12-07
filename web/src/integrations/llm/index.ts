import 'server-only';
import { env } from '@/lib/env';
import type { TextGenerator } from './types';
import type { Provider } from '../ai/chain';
import { fakeText } from './fake';

// REQ-836: every text task goes through the chain (src/integrations/ai/chain.ts) to the paid AI API (AI_API_KEY), then the
// server's own model while it is still configured. A call waits in its lane (people first) and is recorded (Settings >
// Usage). With neither on this host (a local dev server) or with LLM_PROVIDER=fake, the fake writes a plain draft from the facts.
export async function textGenerator(model?: string, timeoutMs?: number): Promise<TextGenerator> {
  void model;
  if (env().LLM_PROVIDER === 'fake') return fakeText();
  const { apiConf, localConf, chainDeps } = await import('../ai/links');
  const a = apiConf(), c = localConf();
  if (!a && !c.llmUrl) return fakeText();
  const links: Partial<Record<Provider, TextGenerator>> = {};
  if (a) links.api = (await import('../ai/api')).apiText(a, timeoutMs);
  if (c.llmUrl) links.local = (await import('./local')).localText(c.llmUrl, c.textModel, timeoutMs);
  const { chainText } = await import('../ai/chain');
  return chainText(links, chainDeps());
}
export type * from './types';
