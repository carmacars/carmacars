import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { storage, type Bucket } from '@/integrations/storage';
import { foreignOrigin } from '@/lib/security/same-origin';
import { matchShots, reuseNote, type ReuseSource } from '@/features/handover/reuse';
import { shortDate, torontoParts } from '@/lib/dates';

// REQ-684 (5520): the field checklist's "use the other side's photos". The check-out takes this booking's check-in photos, the
// check-in the car's last check-out photos, each into the checklist's shot of the same name; a shot already on the report is
// kept (a reuse never replaces a photo taken now). The files are copied under this booking like an upload and registered on
// the report (save_report). The odometer, the fuel and the note that marks where they came from go back to the checklist,
// which fills only what is still blank.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
type Job = {
  job: { id: string; booking_id: string | null }; report_kind: string | null; shots: Array<{ seq: number; shot: string }>;
  booking: { id: string } | null; report?: { photos?: Array<{ seq: number }> } | null;
};

async function plan(req: Request, jobId: string) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return { err: NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H }) };
  const user = await currentUser();
  if (!user) return { err: NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H }) };
  const roles = await rolesOf(user.id);
  if (!roles.field && !roles.admin && !roles.va) return { err: NextResponse.json({ ok: false, message: 'Only staff may do this.' }, { status: 403, headers: H }) };
  const aal = await sessionAal();
  if (!/^[0-9a-f-]{36}$/.test(jobId)) return { err: NextResponse.json({ ok: false, message: 'Unknown job.' }, { status: 400, headers: H }) };
  const j = await door<Job | null>(user.id, 'field_read', 'job', { id: jobId }, aal).catch(() => null);
  if (!j) return { err: NextResponse.json({ ok: false, message: 'That job is not one of yours.' }, { status: 404, headers: H }) };
  const kind = j.report_kind === 'pickup' || j.report_kind === 'return' ? j.report_kind : null;
  if (!kind || !j.booking) return { err: NextResponse.json({ ok: false, message: 'There is no check-in or check-out to fill here.' }, { status: 400, headers: H }) };
  let src: ReuseSource;
  try { src = await door<ReuseSource>(user.id, 'ops_read', 'handover_reuse_source', { booking: j.booking.id, kind }, aal); }
  catch (e) { return { err: NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not permitted.' }, { status: 403, headers: H }) }; }
  if (!src.found) return { err: NextResponse.json({ ok: false, message: src.why ?? 'Nothing to reuse.' }, { status: 404, headers: H }) };
  const have = new Set((j.report?.photos ?? []).map((p) => p.seq));
  const slots = j.shots.filter((s) => !have.has(s.seq));
  return { user, aal, j, kind: kind as 'pickup' | 'return', src, slots, matches: matchShots(slots, src.photos ?? []), booking: j.booking.id };
}

/** One photo of what would be reused, to look at first: ?job=<id>&i=<n> (n counts the shots that would be filled). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const r = await plan(req, u.searchParams.get('job') ?? '');
  if (r.err) return r.err;
  const m = r.matches[Number(u.searchParams.get('i'))];
  if (!m) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get(m.photo.bucket as Bucket, m.photo.path).catch(() => null);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': m.photo.path.endsWith('.png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, no-store' } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { job?: unknown; preview?: unknown };
  const jobId = String(body.job ?? '');
  const r = await plan(req, jobId);
  if (r.err) return r.err;
  const { user, aal, kind, src, slots, matches } = r;
  const st = await storage();
  if (body.preview === true) {
    const items = await Promise.all(matches.map(async (m, i) => ({ i, shot: m.shot, ok: Boolean(await st.get(m.photo.bucket as Bucket, m.photo.path).catch(() => null)),
      url: await st.signedDownloadUrl(m.photo.bucket as Bucket, m.photo.path, 600).catch(() => null) })));
    const ok = items.filter((x) => x.ok).length;
    if (!ok) return NextResponse.json({ ok: false, message: 'None of the earlier photos fit the shots still to take, or they could not be found. Take them now.' }, { status: 404, headers: H });
    return NextResponse.json({ ok: true, preview: true, booking_number: src.booking_number, completed_at: src.completed_at, odometer_km: src.odometer_km ?? null, fuel_pct: src.fuel_pct ?? null,
      items, usable: ok, left: slots.length - ok }, { headers: H });
  }
  const photos: Array<{ seq: number; shot: string; storage_path: string; storage_bucket: string }> = [];
  for (const m of matches) {
    const bytes = await st.get(m.photo.bucket as Bucket, m.photo.path).catch(() => null);
    if (!bytes) continue;
    const key = `bookings/${r.booking}/${kind}/${m.seq}-${m.shot}-${crypto.randomUUID().slice(0, 8)}.${m.photo.path.endsWith('.png') ? 'png' : 'jpg'}`;
    try { await st.put('condition-photos', key, bytes, key.endsWith('.png') ? 'image/png' : 'image/jpeg'); } catch { continue; }
    photos.push({ seq: m.seq, shot: m.shot, storage_path: key, storage_bucket: 'condition-photos' });
  }
  if (!photos.length) return NextResponse.json({ ok: false, message: 'None of the earlier photos fit the shots still to take. Take them now.' }, { status: 404, headers: H });
  try { await door(user.id, 'field_do', 'save_report', { job: jobId, report: { photos } }, aal); }
  catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The photos could not be saved.' }, { status: 422, headers: H }); }
  return NextResponse.json({ ok: true, added: photos.length, left: slots.length - photos.length, odometer_km: src.odometer_km ?? null, fuel_pct: src.fuel_pct ?? null,
    note: reuseNote(kind, src, (iso) => shortDate(torontoParts(iso).date)) }, { headers: H });
}
