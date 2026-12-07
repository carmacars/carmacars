import 'server-only';
import { env } from '@/lib/env';
import type { VisionModel } from './types';
import type { Provider } from '../ai/chain';
import { fakeVision, fallbackVision } from './fake';

// REQ-836: every image read goes through the chain (src/integrations/ai/chain.ts) to the paid AI API's vision model
// (AI_API_KEY), then the server's own vision model while it is still configured. It waits in its lane (people first).
// Without either on this host, or with LLM_PROVIDER=fake, the fake answers locally; on the live site with none, every read is unavailable.
export async function visionModel(): Promise<VisionModel> {
  if (env().LLM_PROVIDER === 'fake') return fakeVision();
  const { apiConf, localConf, chainDeps } = await import('../ai/links');
  const a = apiConf(), c = localConf();
  if (!a && !c.llmUrl) return fallbackVision(env().APP_ENV !== 'local');
  const [{ localVision }, { decodeImage, smallJpegDataUrl }] = await Promise.all([import('./local'), import('@/features/licence/barcode')]);
  // a smaller image is read in fewer image tokens: 768 pixels on the long side for the CPU model; 1280 for the API, so the
  // small print of a licence or a VIN plate stays readable (about 1,600 image tokens, under a tenth of a cent)
  const sized = (px: number) => async (url: string) => {
    const img = decodeImage(Uint8Array.from(atob(url.replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0)));
    return img ? smallJpegDataUrl(img, px) : url;
  };
  const links: Partial<Record<Provider, VisionModel>> = {};
  if (a) {
    const v = (await import('../ai/api')).apiVision(a), shrink = sized(1280);
    links.api = { name: v.name, read: async (req, m) => v.read({ ...req, imageDataUrl: await shrink(req.imageDataUrl).catch(() => req.imageDataUrl) }, m) };
  }
  if (c.llmUrl) links.local = localVision(c.llmUrl, c.visionModel, { shrink: sized(768) });
  const { chainVision } = await import('../ai/chain');
  return chainVision(links, chainDeps());
}
export type * from './types';
