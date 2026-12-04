import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { shrunkKey } from '@/features/listing/shrink';

// REQ-367 (migration 5813): listing photos' original uploads kept as WebP at most 2000 px on the long side (Program settings
// photo_shrink_max_px), and once 90 days old at the second size (photo_shrink_old_px; empty: not done). On our server with
// sharp (the company server's image library, loaded as server/site-cutouts.ts does); no image service. A few photos a run from
// the listing worker's door. The database says which photos are due and moves every row that points at the file; the old
// file is deleted only after that.
const SR = { role: 'service_role' as const };
type Due = { photo: string; path: string; level: 1 | 2; px: number; quality: number };
export interface ShrinkRun { shrunk: number; failed: number; saved_bytes: number; skipped?: string; errors: string[] }

type Sharp = typeof import('sharp').default;
let sharpMod: Sharp | null | undefined;
async function loadSharp(): Promise<Sharp | null> {
  if (sharpMod !== undefined) return sharpMod;
  try { const name = 'sharp'; sharpMod = ((await import(/* webpackIgnore: true */ name)) as { default: Sharp }).default; } catch { sharpMod = null; }
  return sharpMod;
}

export async function runPhotoShrinkNow({ max = 4, deadlineMs = 15_000 }: { max?: number; deadlineMs?: number } = {}): Promise<ShrinkRun> {
  const out: ShrinkRun = { shrunk: 0, failed: 0, saved_bytes: 0, errors: [] };
  const sharp = await loadSharp();
  if (!sharp) return { ...out, skipped: 'sharp is not installed' };
  const due = ((await rpc('server_photo_shrink_due', { p_limit: max }, SR)) ?? []) as unknown as Due[];
  if (!due.length) return out;
  const s = await storage();
  const end = Date.now() + deadlineMs;
  for (const d of due) {
    if (Date.now() > end) break;
    try {
      const src = await s.get('vehicle-originals', d.path);
      // null is storage's "not found" (a read error throws and is tried again next run); every row on that file is marked
      if (!src) { await rpc('server_photo_shrink_skip', { p: { photo: d.photo, path: d.path } as unknown as Json }, SR); throw new Error('the original is not in storage'); }
      // upright (the camera's turn applied), at most px on the long side, no camera data kept
      const { data, info } = await sharp(Buffer.from(src)).rotate().resize({ width: d.px, height: d.px, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: d.quality, effort: 4 }).toBuffer({ resolveWithObject: true });
      const key = shrunkKey(d.path, d.level);
      await s.put('vehicle-originals', key, new Uint8Array(data), 'image/webp');
      const r = (await rpc('server_photo_shrink_save', { p: { photo: d.photo, path: key, level: d.level, bytes: data.length, width: info.width, height: info.height } as unknown as Json }, SR)) as unknown as { saved: boolean };
      if (!r?.saved) { await s.remove('vehicle-originals', key).catch(() => undefined); continue; }
      if (key !== d.path) await s.remove('vehicle-originals', d.path).catch(() => undefined);
      out.shrunk++; out.saved_bytes += Math.max(0, src.length - data.length);
    } catch (e) {
      out.failed++;
      out.errors.push(e instanceof Error ? e.message.slice(0, 200) : 'failed');
    }
  }
  return out;
}
