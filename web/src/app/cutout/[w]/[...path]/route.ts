import { storage } from '@/integrations/storage';
import { PHOTO_MAX_BYTES } from '@/lib/photo-fit';
import { cutoutKey, isCutoutKey, isCutoutWidth } from '@/lib/cutout-sizes';
import { inTurn, original } from '@/server/photo-copy';
import { loadSharp } from '@/server/sharp';

// REQ-939: one car cutout as WebP at a set width (lib/cutout-sizes.ts). The key names a content-hashed file, so the answer
// never changes: cached a year by the browser and the edge. No sharp (a test box): the full file.
export async function GET(_req: Request, { params }: { params: Promise<{ w: string; path: string[] }> }) {
  const { w, path } = await params;
  const width = Number(w), key = cutoutKey(path);
  if (!isCutoutWidth(width) || !isCutoutKey(key)) return new Response('Not found', { status: 404 });
  const sharp = await loadSharp();
  if (!sharp) return original(key);
  return await inTurn(async () => {
    const src = await (await storage()).get('vehicle-public', key);
    if (!src) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } });
    const make = (quality: number) => sharp(Buffer.from(src)).resize({ width, withoutEnlargement: true }).webp({ quality, alphaQuality: 80, effort: 4 }).toBuffer();
    let out = await make(78);
    if (out.length > PHOTO_MAX_BYTES) out = await make(50);
    return new Response(new Uint8Array(out), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }) ?? original(key);
}
