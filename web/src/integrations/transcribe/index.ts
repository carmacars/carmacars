import 'server-only';
import { env } from '@/lib/env';
import type { Transcriber } from './types';
import type { Provider } from '../ai/chain';
import { fakeTranscriber } from './fake';

// REQ-836: speech to text goes through the chain (src/integrations/ai/chain.ts) to the paid AI API's speech model
// (AI_API_KEY). A recording waits in its lane (a person's request first). Without a key the call answers "unavailable"
// (never the fake's invented words on the live site: a person listens). LLM_PROVIDER=fake: the fake (local, tests).
/** purpose: what the text is for, recorded with the call (interview_transcribe, call_transcribe). */
export async function transcriber(purpose = 'interview_transcribe'): Promise<Transcriber> {
  if (env().LLM_PROVIDER === 'fake') return fakeTranscriber();
  const { apiConf, chainDeps } = await import('../ai/links');
  const a = apiConf();
  if (!a) return unavailableTranscriber();
  const links: Partial<Record<Provider, Transcriber>> = { api: (await import('../ai/api')).apiTranscriber(a, fetch, purpose) };
  const { chainTranscriber } = await import('../ai/chain');
  return chainTranscriber(links, chainDeps(), purpose);
}
export type * from './types';

/** A transcriber that is not there: every call answers unavailable (the reviewer listens to the recording). */
export function unavailableTranscriber(): Transcriber {
  return { name: 'fake', async transcribe() { return { ok: false, reason: 'unavailable', message: 'Speech to text is not connected on this host (AI_API_KEY is not set)' }; } };
}
