import { NextResponse } from 'next/server';
import { attachOldPhoto, OldPhotoError } from '@/server/old-photo-attach';
import { realUser } from '@/server/portal/data';
import { MAX_PHOTO_BYTES, UUID } from '@/features/returns/claim';
import { foreignOrigin } from '@/lib/security/same-origin';

// Add old photos (5185): one photo of a past check-in or check-out, made a standard JPEG on the phone first. The database
// says first whether this person may add to that booking and whether this upload (the phone's key) is attached already: a
// retry after a lost answer is answered "done" and stores nothing. Then the bytes go to private storage under a key the
// server makes, and the photo is attached to the report "added later" with its capture time.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const no = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status, headers: H });
const words = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not permitted.');

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return no('Not permitted.', 403);
  const user = await realUser();
  if (!user) return no('Sign in first.', 401);
  const form = await req.formData().catch(() => null);
  const booking = String(form?.get('booking') ?? '');
  const kind = String(form?.get('kind') ?? '');
  const key = String(form?.get('key') ?? '');
  if (!UUID.test(booking) || !UUID.test(key) || !['pickup', 'return'].includes(kind)) return no('Not permitted.', 400);
  const file = form?.get('file');
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_PHOTO_BYTES) return no('Each photo must be under 8 MB.', 400);
  const num = (k: string) => { const v = Number(form?.get(k)); return Number.isFinite(v) && v > 0 ? Math.round(v) : null; };
  try {
    const r = await attachOldPhoto(user.id, { booking, kind: kind as 'pickup' | 'return', key, bytes: new Uint8Array(await file.arrayBuffer()),
      takenAt: String(form?.get('taken_at') ?? '') || null, width: num('width'), height: num('height') });
    return NextResponse.json({ ok: true, duplicate: r.duplicate, ...(r.duplicate ? {} : { seq: r.seq }) }, { headers: H });
  } catch (e) {
    return no(words(e), e instanceof OldPhotoError ? e.status : 400);
  }
}
