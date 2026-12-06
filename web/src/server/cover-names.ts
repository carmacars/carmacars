import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { coverName } from '@/features/car/studio';
import { decodeImage, encodeJpeg } from '@/features/listing/showroom';
import { scaleDown } from '@/integrations/photos/local';
import { cleanAdjust, recomposeStudio } from '@/features/listing/recompose';
import { VARIANT_WIDTHS } from '@/features/listing/worker';
import { COVER_SHOT, r48CoverRoomPath } from '@/features/listing/r48';

// REQ-446 (6080): every existing cover (the first photo, the side view) drawn again with its model's name behind the car. The cover
// is drawn from its kept car (the keyed car, else its cropped cutout) with no new image call, exactly as staff's "Move the car"
// does (recompose.ts), and the car's own room becomes its plate, so the cards' matte (server/site-cutouts.ts) carries the name too.
// Called by the listing worker's door every few minutes, a couple of covers a run. A cover whose word is already right is only marked.
const SR = { role: 'service_role' as const };

export interface CoverNameRun { checked: number; redrawn: number; failed: number; errors: string[] }
interface Due { photo: string; vehicle_id: string; shot: string; file_base: string; key: string | null; cutout: string | null; named: string | null;
  adjust: Record<string, unknown> | null; enhance_off: boolean; enhance_setting: boolean;
  lettering: { override: string | null; model: string | null; trim: string | null } }

export async function runCoverNamesNow({ max = 2, deadlineMs = 15_000 }: { max?: number; deadlineMs?: number } = {}): Promise<CoverNameRun> {
  const out: CoverNameRun = { checked: 0, redrawn: 0, failed: 0, errors: [] };
  const due = ((await rpc('cover_name_due', { p_limit: max }, SR).catch(() => [])) ?? []) as unknown as Due[];
  if (!due.length) return out;
  const s = await storage();
  const end = Date.now() + deadlineMs;
  for (const d of due) {
    if (Date.now() > end) break;
    out.checked++;
    try {
      const word = coverName(d.lettering);
      if (!word || d.shot !== COVER_SHOT) { await rpc('cover_name_mark', { p_photo: d.photo, p_named: word || (null as unknown as string) }, SR); continue; }
      if (d.named === word) { await rpc('cover_name_mark', { p_photo: d.photo, p_named: word }, SR); continue; }
      const fromKey = !!d.key;
      const bytes = fromKey ? await s.get('vehicle-originals' as Bucket, d.key!) : await s.get('vehicle-public' as Bucket, d.cutout!);
      const src = bytes ? await decodeImage(bytes).catch(() => null) : null;
      if (!src) throw new Error('the kept car could not be read');
      // a keyed car may be touched up again (as staff's redraw does); the cropped cutout already was
      const c = recomposeStudio(src, d.shot, { adjust: cleanAdjust(d.adjust), enhance: fromKey && d.enhance_setting && !d.enhance_off, model: word });
      if (!c) throw new Error('the car could not be placed');
      const tag = crypto.randomUUID().replace(/-/g, '').slice(0, 6);
      const path = `vehicles/${d.vehicle_id}/${d.file_base}-rc${tag}.jpg`;
      const bg = r48CoverRoomPath(d.vehicle_id);
      await s.put('vehicle-public', bg, encodeJpeg(c.backdrop, 88), 'image/jpeg');
      await s.put('vehicle-public', path, encodeJpeg(c.img, 88), 'image/jpeg');
      const variants: Array<{ width: number; format: string; path: string }> = [];
      for (const w of VARIANT_WIDTHS) {
        if (w >= c.img.width) continue;
        const vp = `vehicles/${d.vehicle_id}/${d.file_base}-rc${tag}-${w}.jpg`;
        await s.put('vehicle-public', vp, encodeJpeg(scaleDown(c.img, w), 84), 'image/jpeg');
        variants.push({ width: w, format: 'jpg', path: vp });
      }
      const r4 = (v: number) => +v.toFixed(4);
      try {
        await rpc('cover_name_save', { p: { photo: d.photo, processed_path: path, variants, width: c.img.width, height: c.img.height, named: word, background: bg,
          car: { x: r4(c.car.x), y: r4(c.car.y), w: r4(c.car.w), h: r4(c.car.h) } } as unknown as Json }, SR);
      } catch (e) {
        await Promise.all([path, ...variants.map((v) => v.path)].map((p) => s.remove('vehicle-public', p).catch(() => undefined)));
        throw e;
      }
      out.redrawn++;
    } catch (e) {
      out.failed++;
      out.errors.push(e instanceof Error ? e.message.slice(0, 200) : 'failed');
      // tried again tomorrow: the check is marked so one bad cover does not block the others
      await rpc('cover_name_mark', { p_photo: d.photo, p_named: null as unknown as string }, SR).catch(() => undefined);
    }
  }
  return out;
}
