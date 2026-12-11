import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { readVinPhoto, vinClientKey, VIN_PHOTO_MAX, VIN_PHOTO_RE } from '@/server/vin/read-photo';
import { foreignOrigin } from '@/lib/security/same-origin';

// A photo of a VIN read by the server (release 28, migration 0560; features/vin/VinScan.tsx), when the photo has no
// barcode the browser could read. Anyone may ask (the owner's application and the earnings calculator are public); the
// reader and its daily gate are server/vin/read-photo.ts, shared with the app's vin.read.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try { return await handle(req); } catch (e) {
    console.error('vin read', e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : 'error');
    return NextResponse.json({ ok: false, reason: 'unavailable', message: 'The photo could not be read just now. Type the VIN.' }, { status: 500 });
  }
}

async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { image?: string } | null;
  const image = typeof body?.image === 'string' ? body.image : '';
  if (!VIN_PHOTO_RE.test(image) || image.length > VIN_PHOTO_MAX) {
    return NextResponse.json({ ok: false, message: 'Send a JPEG or PNG photo under 3 MB.' }, { status: 400 });
  }
  const user = await currentUser().catch(() => null);
  return NextResponse.json(await readVinPhoto(image, user?.id ?? null, await vinClientKey((n) => req.headers.get(n))));
}
