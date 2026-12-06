import 'server-only';
import { env } from '@/lib/env';
import type { TextGenerator } from './types';
import type { Provider } from '../ai/chain';
import { fakeText } from './fake';

// REQ-732: every text task goes through the chain (src/integrations/ai/chain.ts) to the server's own model (Ollama,
// carmacars-llm) and nowhere else: no Workers AI, Gemini or Claude. A call waits in the local queue (people first), has
// minutes to run, and is recorded (Settings > Usage). With no local model on this host (a local dev server) or with
// LLM_PROVIDER=fake, the fake writes a plain draft from the facts.
export async function textGenerator(model?: string, timeoutMs?: number): Promise<TextGenerator> {
  void model;
  if (env().LLM_PROVIDER === 'fake') return fakeText();
  const { localConf, chainDeps } = await import('../ai/links');
  const c = localConf();
  if (!c.llmUrl) return fakeText();
  const { localText } = await import('./local');
  const links: Partial<Record<Provider, TextGenerator>> = { local: localText(c.llmUrl, c.textModel, timeoutMs) };
  const { chainText } = await import('../ai/chain');
  return chainText(links, chainDeps());
}
export type * from './types';
