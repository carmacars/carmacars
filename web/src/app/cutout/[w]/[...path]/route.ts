import { storage } from '@/integrations/storage';
import { photoUrl } from '@/lib/photo';
import { isCutoutKey, isCutoutWidth } from '@/lib/cutout-sizes';

// REQ-939: one car cutout as WebP at a set width (lib/cutout-sizes.ts). The key names a content-hashed file, so the answer
// never changes: cached a year by the browser and the edge. No sharp (a test box): the full file.
type Sharp = typeof import('sharp').default;
let sharpMod: Sharp | null | undefined;
async function loadSharp(): Promise<Sharp | null> {
  if (sharpMod !== undefined) return sharpMod;
  try { const name = 'sharp'; sharpMod = ((await import(/* webpackIgnore: true */ name)) as { default: Sharp }).default; } catch { sharpMod = null; }
  return sharpMod;
}

export async function GET(_req: Request, { params }: { params: Promise<{ w: string; path: string[] }> }) {
  const { w, path } = await params;
  const width = Number(w), key = path.join('/');
  if (!isCutoutWidth(width) || !isCutoutKey(key)) return new Response('Not found', { status: 404 });
  const sharp = await loadSharp();
  if (!sharp) return Response.redirect(photoUrl(key), 307);
  const src = await (await storage()).get('vehicle-public', key);
  if (!src) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } });
  const out = await sharp(Buffer.from(src)).resize({ width, withoutEnlargement: true }).webp({ quality: 78, alphaQuality: 80, effort: 4 }).toBuffer();
  return new Response(new Uint8Array(out), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable' } });
}
