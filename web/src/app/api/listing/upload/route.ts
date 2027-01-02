import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { sessionAal } from '@/server/door';
import { onceFor } from '@/server/once';
import { addListingPhoto, ListingPhotoError } from '@/server/listing-photo';
import { foreignOrigin } from '@/lib/security/same-origin';

// One listing photo from the capture screen (docs/blueprint/09-listing-pipeline.md section 4). The browser
// resized it (3000 px on the long side, JPEG); here the user's right to list this car is checked by the
// database (app.listing_capture), the bytes are checked to be a JPEG or PNG under 15 MB, the file goes to
// the private vehicle-originals bucket and is registered on the intake (a retake replaces the shot).
// Release 28 (0566): the shot "auto" (Add photos, many at once) is sorted by the vision model (features/listing/photo-sort.ts):
// filed under its shot, or with the extra outside or detail photos when that shot is taken or the model cannot say; a
// watermark it sees flags the photo, which then never goes on the site until a person clears it.
export const dynamic = 'force-dynamic';
const MAX = 15 * 1024 * 1024;

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const aal = await sessionAal();
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  const intake = String(form?.get('intake') ?? '');
  const asked = String(form?.get('shot') ?? '');
  if (!/^[0-9a-f-]{36}$/.test(intake) || !/^[a-z][a-z0-9_]{1,40}$/.test(asked)) return NextResponse.json({ ok: false, message: 'Unknown photo.' }, { status: 400 });
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX) return NextResponse.json({ ok: false, message: 'The photo must be under 15 MB.' }, { status: 400 });
  try {
    const num = (k: string) => { const v = Number(form?.get(k)); return Number.isInteger(v) && v > 0 && v < 20000 ? v : null; };
    const r = await onceFor(user.id, form?.get('once'), async () => ({ ok: true, ...(await addListingPhoto(user.id, { intake, shot: asked, bytes: new Uint8Array(await file.arrayBuffer()), width: num('width'), height: num('height') }, aal)) }));
    return NextResponse.json(r, { status: r.ok ? 200 : 503 });
  } catch (e) {
    // not a refusal (storage or the database did not answer): the queue sends it again
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'The photo could not be saved.' }, { status: e instanceof ListingPhotoError ? e.status : 500 });
  }
}
