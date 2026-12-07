import 'server-only';
import { env } from '@/lib/env';
import type { Transcriber } from './types';
import type { Provider } from '../ai/chain';
import { fakeTranscriber } from './fake';

// REQ-836: speech to text goes through the chain (src/integrations/ai/chain.ts) to the paid AI API's speech model
// (AI_API_KEY), then the server's own whisper.cpp while it is still configured. A recording waits in its lane (a person's
// request first). Without either the call answers "unavailable" (never the fake's invented words on the live site: a
// person listens). LLM_PROVIDER=fake: the fake (local, tests).
/** purpose: what the text is for, recorded with the call (interview_transcribe, call_transcribe). */
export async function transcriber(purpose = 'interview_transcribe'): Promise<Transcriber> {
  if (env().LLM_PROVIDER === 'fake') return fakeTranscriber();
  const { apiConf, localConf, chainDeps } = await import('../ai/links');
  const a = apiConf(), c = localConf();
  if (!a && !c.sttUrl) return unavailableTranscriber();
  const links: Partial<Record<Provider, Transcriber>> = {};
  if (a) links.api = (await import('../ai/api')).apiTranscriber(a, fetch, purpose);
  if (c.sttUrl) links.local = (await import('./local')).localTranscriber(c.sttUrl, fetch, purpose);
  const { chainTranscriber } = await import('../ai/chain');
  return chainTranscriber(links, chainDeps(), purpose);
}
export type * from './types';

/** A transcriber that is not there: every call answers unavailable (the reviewer listens to the recording). */
export function unavailableTranscriber(): Transcriber {
  return { name: 'fake', async transcribe() { return { ok: false, reason: 'unavailable', message: 'Speech to text is not connected on this host (AI_API_KEY is not set)' }; } };
}
