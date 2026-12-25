import { NextResponse } from 'next/server';
import { storage } from '@/integrations/storage';
import { rpc } from '@/lib/db/repo';
import { door } from '@/server/door';
import { realUser } from '@/server/portal/data';
import { photoKey, type PhotoScope } from '@/features/handover/angles';
import { MAX_PHOTO_BYTES, UUID } from '@/features/returns/claim';
import { imageSniff } from '@/lib/file-sniff';
import { foreignOrigin } from '@/lib/security/same-origin';

// One photo of a check-in or check-out (migration 0545) or of a car picked up from or returned to its owner (0546). The
// browser made it a smaller JPEG first. Who may: self-pickup, the booking's renter; one-screen, staff who hand cars over;
// owner-handoff, an Admin, Fleet or field staff (and, to view, the car's owner); field-tray (7591), a photo with no booking
// yet, field staff, Fleet or an Admin: `id` is the shot's own key, so one sent twice is kept once. Private storage only; the record that
// lists the keys checks again that each belongs to this booking or car.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const SR = { role: 'service_role' as const, skipViewAs: true };

async function allowed(userId: string, scope: string, id: string, view = false): Promise<boolean> {
  try {
    if (scope === 'self-pickup') return Boolean(await rpc('server_return_link', { p_booking: id, p_user: userId }, SR));
    if (scope === 'one-screen') { await door(userId, 'ops_read', 'self_handovers', { booking: id }); return true; }
    // r50 (4000): a monthly check-in visit's photo, by staff who do check-in visits (Admin, customer service, Fleet, field work)
    if (scope === 'checkin') { await door(userId, 'ops_read', 'checkin_visit', { booking: id }); return true; }
    if (scope === 'field-tray') { await door(userId, 'ops_read', 'field_tray'); return true; }
    if (scope === 'owner-handoff') {
      if (view) { await rpc('server_owner_handoffs' as never, { p_by: userId, p_vehicle: id } as never, SR); return true; }
      await door(userId, 'ops_read', 'owner_handoffs', { vehicle: id }); return true;
    }
  } catch { return false; }
  return false;
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const user = await realUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const form = await req.formData().catch(() => null);
  // a shot kept on a shared phone goes up only as the person who took it (REQ-953); it waits there until they sign in again
  const by = form?.get('by');
  if (by && by !== user.id) return NextResponse.json({ ok: false, code: 'other_person', message: 'Taken by somebody else: it is sent when they sign in on this phone.' }, { status: 409, headers: H });
  const scope = String(form?.get('scope') ?? '') as PhotoScope;
  const id = String(form?.get('id') ?? '');
  if (!['self-pickup', 'one-screen', 'owner-handoff', 'checkin', 'field-tray'].includes(scope) || !UUID.test(id)) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 400, headers: H });
  if (!(await allowed(user.id, scope, id))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const file = form?.get('file');
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_PHOTO_BYTES) return NextResponse.json({ ok: false, message: 'Each photo must be under 8 MB.' }, { status: 400, headers: H });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { jpg, png } = imageSniff(bytes);
  if (!jpg && !png) return NextResponse.json({ ok: false, message: 'That file is not a photo.' }, { status: 400, headers: H });
  const key = photoKey(scope, id, crypto.randomUUID(), png);
  const st = await storage();
  await st.put('condition-photos', key, bytes, png ? 'image/png' : 'image/jpeg');
  if (scope === 'field-tray') {
    const drop = () => st.remove('condition-photos', key).catch(() => undefined);
    try {
      const r = await door<{ duplicate: boolean }>(user.id, 'ops_do', 'field_tray_add', { key: id, path: key, angle: String(form?.get('angle') ?? '') || null, taken_at: String(form?.get('taken_at') ?? '') || null });
      if (r.duplicate) await drop();
    } catch { await drop(); return NextResponse.json({ ok: false, code: 'server', message: 'The photo could not be saved.' }, { status: 500, headers: H }); }
    // no address: the tray hands out short-lived links
    return NextResponse.json({ ok: true }, { headers: H });
  }
  return NextResponse.json({ ok: true, bucket: 'condition-photos', path: key }, { headers: H });
}

/** A photo of an owner pickup or return, to see (staff, or the car's owner): ?vehicle=<id>&path=<key>. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get('vehicle') ?? '';
  const path = u.searchParams.get('path') ?? '';
  if (!UUID.test(id) || !new RegExp(`^vehicles/${id}/owner-handoff/[0-9a-f-]{36}\\.(jpg|png)$`).test(path)) return new Response('Not found', { status: 404 });
  const user = await realUser();
  if (!user || !(await allowed(user.id, 'owner-handoff', id, true))) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get('condition-photos', path);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': path.endsWith('.png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, max-age=300' } });
}
