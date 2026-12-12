import 'server-only';
import { storage } from '@/integrations/storage';
import { door } from '@/server/door';
import { imageSniff } from '@/lib/file-sniff';
import { MAX_PHOTO_BYTES, UUID } from '@/features/returns/claim';

// One photo added to a past check-in or check-out (Add old photos, 5185), for the screen's route and for the WhatsApp intake
// (REQ-890): the database says first whether this person may add to that booking and whether this upload (its key) is attached
// already (a retry answers "duplicate" and stores nothing); then the bytes go to private storage and the photo is attached.
export class OldPhotoError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const words = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not permitted.');

export interface OldPhoto { booking: string; kind: 'pickup' | 'return'; key: string; bytes: Uint8Array; takenAt?: string | null; width?: number | null; height?: number | null }

/** `aal` undefined = the signed-in session's level; null = no session (the WhatsApp intake: actions that need a second step are refused). */
export async function attachOldPhoto(userId: string, o: OldPhoto, aal?: 'aal1' | 'aal2' | null): Promise<{ duplicate: boolean; seq?: number; bookingNumber?: string }> {
  if (!UUID.test(o.key)) throw new OldPhotoError('Not permitted.', 400);
  let gate: { booking_id: string; booking_number?: string; duplicate: boolean };
  try { gate = await door(userId, 'ops_read', 'old_photo_gate', { booking: o.booking, kind: o.kind, key: o.key }, aal); } catch (e) { throw new OldPhotoError(words(e), 403); }
  if (gate.duplicate) return { duplicate: true, bookingNumber: gate.booking_number };
  if (o.bytes.length === 0 || o.bytes.length > MAX_PHOTO_BYTES) throw new OldPhotoError('Each photo must be under 8 MB.', 400);
  const { jpg, png } = imageSniff(o.bytes);
  if (!jpg && !png) throw new OldPhotoError('That file is not a photo.', 400);
  const path = `bookings/${gate.booking_id}/old/${crypto.randomUUID()}.${png ? 'png' : 'jpg'}`;
  const s = await storage();
  await s.put('condition-photos', path, o.bytes, png ? 'image/png' : 'image/jpeg');
  try {
    const r = await door<{ duplicate: boolean; seq: number }>(userId, 'ops_do', 'old_photo_attach',
      { booking: o.booking, kind: o.kind, key: o.key, path, taken_at: o.takenAt || null, width: o.width ?? null, height: o.height ?? null }, aal);
    // a second upload of the same key that raced the first: the stored copy is not needed
    if (r.duplicate) await s.remove('condition-photos', path).catch(() => undefined);
    return { duplicate: r.duplicate, seq: r.seq, bookingNumber: gate.booking_number };
  } catch (e) {
    await s.remove('condition-photos', path).catch(() => undefined);
    throw new OldPhotoError(words(e), 400);
  }
}
