import 'server-only';
import { door } from '@/server/door';
import { storage } from '@/integrations/storage';
import { sha256Hex } from '@/server/links';
import { recordSort, sortShot, type SortRecord } from '@/server/listing-sort';
import { imageSniff } from '@/lib/file-sniff';

// One listing photo added to a car's intake (docs/blueprint/09-listing-pipeline.md section 4), for the capture screen's route
// (/api/listing/upload) and the WhatsApp car-photo intake (REQ-890). The user's right to list this car is checked by the
// database (app.listing_capture), the bytes must be a JPEG or PNG, the file goes to the private vehicle-originals bucket and is
// registered on the intake (a retake replaces the shot). The shot "auto" is sorted by the vision model (features/listing/photo-sort.ts).
export class ListingPhotoError extends Error { constructor(message: string, readonly status: number) { super(message); } }
export interface ListingPhotoResult { photo_id: string; missing: string[]; complete: boolean; state: string; similar?: number; shot: string; watermark: boolean }

export async function addListingPhoto(userId: string, o: { intake: string; shot: string; bytes: Uint8Array; width?: number | null; height?: number | null }, aal?: 'aal1' | 'aal2' | null): Promise<ListingPhotoResult> {
  let cap: { vehicle_id: string; may_upload: boolean; photo_count?: number; max_photos?: number; shots?: Array<{ code: string; photos: unknown[] }> };
  try {
    cap = await door<typeof cap>(userId, 'ops_read', 'listing_capture', { intake: o.intake }, aal);
  } catch {
    throw new ListingPhotoError('You cannot add photos to this listing.', 403);
  }
  if (!cap.may_upload) throw new ListingPhotoError('This listing no longer takes photos.', 409);
  // REQ-249 (5810): "Add photos" is always one more photo, so at the most it is refused before the file is stored (a retake of a
  // shot replaces its photo and is checked by the database, which refuses one more; the file is then deleted below)
  if (o.shot === 'auto' && cap.max_photos && (cap.photo_count ?? 0) >= cap.max_photos)
    throw new ListingPhotoError(`This car has ${cap.max_photos} photos, the most a car takes. Remove a photo before you add another.`, 409);
  const { jpg, png } = imageSniff(o.bytes);
  if (!jpg && !png) throw new ListingPhotoError('That file is not a photo (JPEG or PNG).', 400);
  const type = jpg ? 'image/jpeg' : 'image/png';
  let shot = o.shot;
  let sort: SortRecord | null = null;
  if (o.shot === 'auto') {
    const taken = new Set((cap.shots ?? []).filter((x) => (x.photos ?? []).length > 0).map((x) => x.code));
    const s = await sortShot(userId, o.bytes, type, taken);
    shot = s.shot;
    sort = s.sort;
  }
  const key = `vehicles/${cap.vehicle_id}/original/${o.intake}/${shot}-${crypto.randomUUID().slice(0, 8)}.${jpg ? 'jpg' : 'png'}`;
  await (await storage()).put('vehicle-originals', key, o.bytes, type);
  try {
    // the photo's fingerprint: the same image on another listed car is a possible duplicate (migration 0040)
    const r = await door<Omit<ListingPhotoResult, 'shot' | 'watermark'>>(userId, 'ops_do', 'listing_upload',
      { intake: o.intake, shot_type: shot, original_path: key, width: o.width ?? null, height: o.height ?? null, byte_size: o.bytes.length, mime_type: type, sha256: await sha256Hex(o.bytes) }, aal);
    if (sort) await recordSort(userId, sort, r.photo_id);
    return { ...r, shot, watermark: sort?.watermark ?? false };
  } catch (e) {
    await (await storage()).remove('vehicle-originals', key).catch(() => undefined);
    throw new ListingPhotoError(e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The photo could not be saved.', 422);
  }
}
