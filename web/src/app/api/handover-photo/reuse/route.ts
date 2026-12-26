import { NextResponse } from 'next/server';
import { storage, type Bucket } from '@/integrations/storage';
import { door } from '@/server/door';
import { rpc } from '@/lib/db/repo';
import { realUser } from '@/server/portal/data';
import { photoKey } from '@/features/handover/angles';
import { heldPreview, reuseAngles, type ReuseSource } from '@/features/handover/reuse';
import { UUID } from '@/features/returns/claim';
import { foreignOrigin } from '@/lib/security/same-origin';

// REQ-684 (5520): one button to reuse the other side's photos. A check-out reuses this booking's check-in; a check-in reuses
// the car's last check-out. The database names the source report (ops_read handover_reuse_source: staff who hand cars
// over); each photo is copied under this booking, so the one-screen check-in or check-out records it like a new upload.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };

async function source(req: Request, booking: string, kind: 'pickup' | 'return' | null, preview = false): Promise<{ src: ReuseSource; renter: boolean; err?: undefined } | { err: NextResponse; src?: undefined; renter?: undefined }> {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return { err: NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H }) };
  const user = await realUser();
  if (!user) return { err: NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H }) };
  if (!UUID.test(booking) || !kind) return { err: NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 400, headers: H }) };
  let src: ReuseSource;
  let renter = false;
  try { src = await door<ReuseSource>(user.id, 'ops_read', 'handover_reuse_source', { booking, kind }); }
  catch (e) {
    // REQ-1433: the renter's own check-in starts from the car's last check-out: their booking only, and check-in only
    const own = kind === 'pickup' ? await rpc('server_renter_carry_source' as never, { p_by: user.id, p_booking: booking } as never, { role: 'service_role', skipViewAs: true }).catch(() => null) : null;
    if (!own) return { err: NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'Not permitted.' }, { status: 403, headers: H }) };
    src = own as unknown as ReuseSource; renter = true;
  }
  const held = heldPreview(src, renter, preview);
  if (held) return { err: NextResponse.json(held, { headers: H }) };
  if (!src.found) return { err: NextResponse.json({ ok: false, message: src.why ?? 'Nothing to reuse.' }, { status: 404, headers: H }) };
  return { src, renter };
}
const kindOf = (v: unknown) => (v === 'pickup' ? 'pickup' : v === 'return' ? 'return' : null);

/** One photo of what would be reused, to look at before it is: ?booking=<id>&kind=pickup|return&i=<n>. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const r = await source(req, u.searchParams.get('booking') ?? '', kindOf(u.searchParams.get('kind')));
  if (r.err) return r.err;
  const p = (r.src.photos ?? [])[Number(u.searchParams.get('i'))];
  if (!p) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get(p.bucket as Bucket, p.path).catch(() => null);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': p.path.endsWith('.png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, no-store' } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { booking?: unknown; kind?: unknown; preview?: unknown };
  const booking = String(body.booking ?? '');
  const kind = kindOf(body.kind);
  const r = await source(req, booking, kind, body.preview === true);
  if (r.err) return r.err;
  const src = r.src;
  const st = await storage();
  const list = src.photos ?? [];
  // Preview: what would be reused, nothing copied. Each file is checked to be there, so "can be reused" is true.
  if (body.preview === true) {
    const angles = reuseAngles(list);
    const items = await Promise.all(list.map(async (p, i) => ({ i, angle: angles[i] ?? null, ok: Boolean(await st.get(p.bucket as Bucket, p.path).catch(() => null)),
      url: await st.signedDownloadUrl(p.bucket as Bucket, p.path, 600).catch(() => null) })));
    const ok = items.filter((x) => x.ok).length;
    if (!ok) return NextResponse.json({ ok: false, message: 'The photos of that report could not be found in storage. Take new ones.' }, { status: 404, headers: H });
    return NextResponse.json({ ok: true, preview: true, booking_number: src.booking_number, completed_at: src.completed_at, odometer_km: src.odometer_km, fuel_pct: src.fuel_pct, items, usable: ok }, { headers: H });
  }
  const photos: Array<{ bucket: string; path: string; angle: string | null; name: string }> = [];
  let missing = 0;
  const angles = reuseAngles(list);
  for (const [i, p] of list.entries()) {
    const bytes = await st.get(p.bucket as Bucket, p.path).catch(() => null);
    if (!bytes) { missing++; continue; }
    const png = p.path.endsWith('.png');
    const key = photoKey(r.renter ? 'self-pickup' : 'one-screen', booking, crypto.randomUUID(), png);
    try { await st.put('condition-photos', key, bytes, png ? 'image/png' : 'image/jpeg'); } catch { missing++; continue; }
    photos.push({ bucket: 'condition-photos', path: key, angle: angles[i] ?? null, name: `Reused ${i + 1}` });
  }
  if (!photos.length) return NextResponse.json({ ok: false, message: 'The photos of that report could not be found in storage. Take new ones.' }, { status: 404, headers: H });
  return NextResponse.json({ ok: true, booking_number: src.booking_number, kind: src.kind, completed_at: src.completed_at,
    odometer_km: src.odometer_km, fuel_pct: src.fuel_pct, photos, missing }, { headers: H });
}
