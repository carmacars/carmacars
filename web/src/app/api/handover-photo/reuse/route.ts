import { NextResponse } from 'next/server';
import { storage, type Bucket } from '@/integrations/storage';
import { door } from '@/server/door';
import { realUser } from '@/server/portal/data';
import { photoKey } from '@/features/handover/angles';
import { reuseAngles, type ReuseSource } from '@/features/handover/reuse';
import { UUID } from '@/features/returns/claim';
import { foreignOrigin } from '@/lib/security/same-origin';

// REQ-684 (5520): one button to reuse the other side's photos. A check-out reuses this booking's check-in; a check-in reuses
// the car's last check-out. The database names the source report (ops_read handover_reuse_source: staff who hand cars
// over); each photo is copied under this booking, so the one-screen check-in or check-out records it like a new upload.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const user = await realUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const body = (await req.json().catch(() => ({}))) as { booking?: unknown; kind?: unknown };
  const booking = String(body.booking ?? '');
  const kind = body.kind === 'pickup' ? 'pickup' : body.kind === 'return' ? 'return' : null;
  if (!UUID.test(booking) || !kind) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 400, headers: H });
  let src: ReuseSource;
  try { src = await door<ReuseSource>(user.id, 'ops_read', 'handover_reuse_source', { booking, kind }); }
  catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'Not permitted.' }, { status: 403, headers: H }); }
  if (!src.found) return NextResponse.json({ ok: false, message: src.why ?? 'Nothing to reuse.' }, { status: 404, headers: H });
  const st = await storage();
  const photos: Array<{ bucket: string; path: string; angle: string | null; name: string }> = [];
  let missing = 0;
  const list = src.photos ?? [];
  const angles = reuseAngles(list);
  for (const [i, p] of list.entries()) {
    const bytes = await st.get(p.bucket as Bucket, p.path).catch(() => null);
    if (!bytes) { missing++; continue; }
    const png = p.path.endsWith('.png');
    const key = photoKey('one-screen', booking, crypto.randomUUID(), png);
    try { await st.put('condition-photos', key, bytes, png ? 'image/png' : 'image/jpeg'); } catch { missing++; continue; }
    photos.push({ bucket: 'condition-photos', path: key, angle: angles[i] ?? null, name: `Reused ${i + 1}` });
  }
  if (!photos.length) return NextResponse.json({ ok: false, message: 'The photos of that report could not be found in storage. Take new ones.' }, { status: 404, headers: H });
  return NextResponse.json({ ok: true, booking_number: src.booking_number, kind: src.kind, completed_at: src.completed_at,
    odometer_km: src.odometer_km, fuel_pct: src.fuel_pct, photos, missing }, { headers: H });
}
