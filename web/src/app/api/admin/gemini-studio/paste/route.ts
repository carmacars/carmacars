import { NextResponse } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { storage } from '@/integrations/storage';
import { foreignOrigin } from '@/lib/security/same-origin';
import { marketingStudioPath, r48StudioPath } from '@/features/listing/r48';
import { studioMarketingReady, studioReady } from '@/server/gemini-studio';

// REQ-743: the image made in the Gemini app for one waiting view. Stored privately under the view (r48StudioPath), then its
// step is queued: the worker keys it onto the dealership and publishes it in its place (worker.ts makeR48). Admin only.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const MAX = 20_000_000;
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: H });

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return fail('Not permitted.', 403);
  let admin: { id: string };
  try { admin = await assertAdmin(); } catch (e) { return fail(e instanceof Error ? e.message : 'Not permitted.', 403); }
  if (Number(req.headers.get('content-length') ?? 0) > MAX + 100_000) return fail('Paste one image of at most 20 MB.', 413);
  const form = await req.formData().catch(() => null);
  // a listing view (photo) or, from 5741, a Marketplace and social copy (copy)
  const copy = String(form?.get('copy') ?? '');
  const photo = copy ? copy : String(form?.get('photo') ?? '');
  const file = form?.get('image');
  if (!/^[0-9a-f-]{36}$/.test(photo)) return fail('Unknown view.');
  const ready = (dry: boolean) => (copy ? studioMarketingReady(admin.id, copy, dry) : studioReady(admin.id, photo, dry));
  const where = (vehicleId: string) => (copy ? marketingStudioPath(vehicleId, copy) : r48StudioPath(vehicleId, photo));
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX) return fail('Paste one image of at most 20 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = bytes[0] === 0x89 && bytes[1] === 0x50, jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpg) return fail('Paste a PNG or JPEG image.');
  try {
    const ask = await ready(true);
    if (!ask.ok || !ask.vehicle_id) return fail(ask.message ?? 'This view is not waiting for an image.', 409);
    await (await storage()).put('vehicle-originals', where(ask.vehicle_id), bytes, png ? 'image/png' : 'image/jpeg');
    const r = await ready(false);
    if (!r.ok) {
      await (await storage()).remove('vehicle-originals', where(ask.vehicle_id)).catch(() => undefined);
      return fail(r.message ?? 'This view is not waiting for an image.', 409);
    }
    return NextResponse.json({ ok: true }, { headers: H });
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'The image could not be saved.', 500);
  }
}
