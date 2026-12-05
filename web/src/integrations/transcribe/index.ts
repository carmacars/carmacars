import 'server-only';
import { env } from '@/lib/env';
import type { Transcriber } from './types';
import type { Provider } from '../ai/chain';
import { fakeTranscriber } from './fake';

// REQ-732: speech to text goes through the chain (src/integrations/ai/chain.ts) to the server's own whisper.cpp
// (carmacars-stt) and nowhere else. Recordings never leave the server. A recording waits in the local queue (one at a
// time, a person's request first) and has minutes to run. Without a local speech model the call answers "unavailable"
// (never the fake's invented words on the live site: a person listens). LLM_PROVIDER=fake: the fake (local, tests).
/** purpose: what the text is for, recorded with the call (interview_transcribe, call_transcribe). */
export async function transcriber(purpose = 'interview_transcribe'): Promise<Transcriber> {
  if (env().LLM_PROVIDER === 'fake') return fakeTranscriber();
  const { localConf, chainDeps } = await import('../ai/links');
  const c = localConf();
  if (!c.sttUrl) return unavailableTranscriber();
  const { localTranscriber } = await import('./local');
  const links: Partial<Record<Provider, Transcriber>> = { local: localTranscriber(c.sttUrl, fetch, purpose) };
  const { chainTranscriber } = await import('../ai/chain');
  return chainTranscriber(links, chainDeps(), purpose);
}
export type * from './types';

/** A transcriber that is not there: every call answers unavailable (the reviewer listens to the recording). */
export function unavailableTranscriber(): Transcriber {
  return { name: 'fake', async transcribe() { return { ok: false, reason: 'unavailable', message: 'Speech to text is not connected on this server (the local speech model is not set up)' }; } };
}
