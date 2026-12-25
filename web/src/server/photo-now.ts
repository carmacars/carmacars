import 'server-only';
import { getFleet } from '@/lib/site';
import { rpc } from '@/lib/db/repo';
import type { Photo } from '@/lib/types';
import { carOfPhoto, photoNow } from '@/lib/photo-now';

/** The stored photo that took the place of `old` on its car's public page (lib/photo-now.ts), or null. */
export async function currentPhoto(old: string): Promise<string | null> {
  const id = carOfPhoto(old);
  const car = id ? (await getFleet()).find((c) => c.vehicle_id === id) : null;
  if (!car) return null;
  // REQ-1388 (7760): a photo that was hidden, or moved off this car, leads nowhere
  if (await rpc('photo_old_gone', { p_path: old }, { role: 'service_role' })) return null;
  const rows = (await rpc('vehicle_photos_public', { p_slug: car.slug })) as unknown;
  return photoNow(old, (Array.isArray(rows) ? (rows as Photo[]) : []).map((p) => p.path));
}
