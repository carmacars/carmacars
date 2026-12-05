import 'server-only';
import { env } from '@/lib/env';
import type { VisionModel } from './types';
import type { Provider } from '../ai/chain';
import { fakeVision, fallbackVision } from './fake';

// REQ-732: every image read goes through the chain (src/integrations/ai/chain.ts) to the server's own vision model (Ollama,
// carmacars-llm) and nowhere else: no Workers AI or Gemini. It waits in the local queue (people first), has minutes to
// run, and nothing leaves the server (identity documents included). Without a local model on this host, or with
// LLM_PROVIDER=fake, the fake answers locally; on the live site with none, every read is unavailable.
export async function visionModel(): Promise<VisionModel> {
  if (env().LLM_PROVIDER === 'fake') return fakeVision();
  const { localConf, chainDeps } = await import('../ai/links');
  const c = localConf();
  if (!c.llmUrl) return fallbackVision(env().APP_ENV !== 'local');
  const [{ localVision }, { decodeImage, smallJpegDataUrl }] = await Promise.all([import('./local'), import('@/features/licence/barcode')]);
  // a smaller image is read in fewer image tokens (CPU time): 768 pixels on the long side
  const shrink = async (url: string) => {
    const img = decodeImage(Uint8Array.from(atob(url.replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0)));
    return img ? smallJpegDataUrl(img, 768) : url;
  };
  const links: Partial<Record<Provider, VisionModel>> = { local: localVision(c.llmUrl, c.visionModel, { shrink }) };
  const { chainVision } = await import('../ai/chain');
  return chainVision(links, chainDeps());
}
export type * from './types';
