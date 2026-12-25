import 'server-only';
import { storage } from '@/integrations/storage';
import { fileLocation } from '@/lib/http/local-redirect';
import { embedMeta } from '@/features/photos-meta/image-meta';
import { metaFor } from '@/features/photos-meta/build-meta';
import { fileFacts } from '@/server/photo-meta';
import { loadSharp } from '@/server/sharp';
import { photoUrl } from '@/lib/photo';
import { currentPhoto } from '@/server/photo-now';
import { PHOTO_MAX_BYTES, type FitWidth } from '@/lib/photo-fit';

// REQ-1059, REQ-1333 (src/lib/photo-fit.ts): a stored public photo at a set width, as WebP, made on our server with sharp. The
// answer is kept a day, not longer: a photo whose plate is covered later, or that is taken down, leaves the edge within two days.
// Two copies are made at a time, so a page of new photos never takes the server's cores. A copy over 200 KB is made again at a
// lower quality.
// [quality, part of the asked width]: a photo with very much detail is made a little smaller in the end, never over the limit
const STEPS = [[76, 1], [62, 1], [48, 1], [34, 1], [34, 0.66], [34, 0.4]] as const;
let running = 0;
const queue: Array<() => void> = [];
/** One picture's work, two at a time; null when 40 are already waiting (the caller sends the browser to the stored file). */
export async function inTurn<T>(work: () => Promise<T>): Promise<T | null> {
  if (running >= 2) {
    if (queue.length >= 40) return null;
    await new Promise<void>((r) => queue.push(r));
  } else running++;
  try { return await work(); } finally { const next = queue.shift(); if (next) next(); else running--; }
}

/** The stored file itself: no image library here (a test box), too much work waiting, or a file sharp cannot read. */
export const original = (path: string) => new Response(null, { status: 302, headers: { location: fileLocation(photoUrl(path)), 'cache-control': 'no-store' } });

export async function photoCopy(params: Promise<{ w: string; p: string[] }>, parse: (w: string, seg: string[]) => { w: FitWidth; path: string } | null): Promise<Response> {
  const { w, p } = await params;
  let seg: string[];
  try { seg = p.map((x) => decodeURIComponent(x)); } catch { return new Response('Not found', { status: 404 }); }
  const fit = parse(w, seg);
  if (!fit) return new Response('Not found', { status: 404 });
  const sharp = await loadSharp();
  if (!sharp) return original(fit.path);
  try {
    return await inTurn(async () => {
      const store = await storage();
      let src = await store.get('vehicle-public', fit.path);
      const now = src ? null : await currentPhoto(fit.path).catch(() => null); // made again since: the one that took its place
      if (now) src = await store.get('vehicle-public', now);
      if (!src) return new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=300' } });
      const sized = await sharp(src, { failOn: 'none' }).rotate().resize({ width: fit.w, height: fit.w * 2, fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
      // the title, creator and copyright of the stored file (REQ-595) go on the copy too: it is the address Google reads
      const facts = await fileFacts(now ?? fit.path).catch(() => null);
      let out: Uint8Array | null = null;
      for (const [quality, part] of STEPS) {
        out = await sharp(sized.data, { raw: { width: sized.info.width, height: sized.info.height, channels: sized.info.channels } }).resize({ width: Math.round(sized.info.width * part) })
          .webp({ quality, alphaQuality: 80, effort: 3 }).toBuffer();
        if (facts) out = embedMeta(out, 'image/webp', metaFor(facts));
        if (out.length <= PHOTO_MAX_BYTES) break;
      }
      return new Response(new Uint8Array(out!), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=86400, stale-while-revalidate=86400', 'x-content-type-options': 'nosniff' } });
    }) ?? original(fit.path);
  } catch {
    return original(fit.path);
  }
}
