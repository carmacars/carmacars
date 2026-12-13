import { storage } from '@/integrations/storage';
import { loadSharp } from '@/server/sharp';
import { photoUrl } from '@/lib/photo';
import { parseFit } from '@/lib/photo-fit';

// REQ-1059 (src/lib/photo-fit.ts): a stored public photo at a card's width, as WebP, made on our server with sharp. The answer
// is kept a year by Cloudflare and the browser (the address names the width and the photo), so each copy is made about once.
// Two copies are made at a time, so a page of new photos never takes the server's cores.
export const dynamic = 'force-dynamic';
let running = 0;
const queue: Array<() => void> = [];
const turn = () => new Promise<void>((r) => { if (running < 2) { running++; r(); } else queue.push(r); });
const done = () => { const next = queue.shift(); if (next) next(); else running--; };

export async function GET(_req: Request, { params }: { params: Promise<{ w: string; p: string[] }> }) {
  const { w, p } = await params;
  let seg: string[];
  try { seg = p.map((x) => decodeURIComponent(x)); } catch { return new Response('Not found', { status: 404 }); }
  const fit = parseFit(w, seg);
  if (!fit) return new Response('Not found', { status: 404 });
  const sharp = await loadSharp();
  // no image library here (a test box): the photo itself, as before
  if (!sharp) return Response.redirect(new URL(photoUrl(fit.path), _req.url), 302);
  const src = await (await storage()).get('vehicle-public', fit.path);
  if (!src) return new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=300' } });
  await turn();
  try {
    const out = await sharp(src, { failOn: 'none' }).rotate().resize({ width: fit.w, height: fit.w * 2, fit: 'inside', withoutEnlargement: true }).webp({ quality: 76, effort: 3 }).toBuffer();
    return new Response(new Uint8Array(out), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  } catch {
    return Response.redirect(new URL(photoUrl(fit.path), _req.url), 302);
  } finally { done(); }
}
