import 'server-only';
import { env } from '@/lib/env';
import type { VisionModel } from './types';
import type { Provider } from '../ai/chain';
import { fakeVision, fallbackVision } from './fake';

// REQ-836: every image read goes through the chain (src/integrations/ai/chain.ts) to the paid AI API's vision model
// (AI_API_KEY). It waits in its lane (people first). Photo work never goes there (Gemini subscription). Without a key on
// this host, or with LLM_PROVIDER=fake, the fake answers locally; on the live site with none, every read is unavailable.
export async function visionModel(): Promise<VisionModel> {
  if (env().LLM_PROVIDER === 'fake') return fakeVision();
  const { apiConf, chainDeps } = await import('../ai/links');
  const a = apiConf();
  if (!a) return fallbackVision(env().APP_ENV !== 'local');
  const { decodeImage, smallJpegDataUrl } = await import('@/features/licence/barcode');
  // 1280 pixels on the long side: the small print of a licence or a VIN plate stays readable (about 1,600 image tokens)
  const shrink = async (url: string) => {
    const img = decodeImage(Uint8Array.from(atob(url.replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0)));
    return img ? smallJpegDataUrl(img, 1280) : url;
  };
  const v = (await import('../ai/api')).apiVision(a);
  const links: Partial<Record<Provider, VisionModel>> = {
    api: { name: v.name, read: async (req, m) => v.read({ ...req, imageDataUrl: await shrink(req.imageDataUrl).catch(() => req.imageDataUrl) }, m) }
  };
  const { chainVision } = await import('../ai/chain');
  return chainVision(links, chainDeps());
}
export type * from './types';
