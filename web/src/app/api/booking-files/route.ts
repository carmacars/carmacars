import { NextResponse } from 'next/server';
import { storage } from '@/integrations/storage';
import { DbError, rpc } from '@/lib/db/repo';
import { realUser } from '@/server/portal/data';
import { sha256Hex } from '@/server/links';
import { onceFor } from '@/server/once';
import { mediaKind } from '@/features/accident-card/report';
import { foreignOrigin } from '@/lib/security/same-origin';

// REQ-987 (co-owner edit 17): the files on a booking, for the renter's page and the Admin and staff pages alike.
// POST adds one file (a photo made smaller on the phone first, or a PDF; up to 10 MB; its real type is read from its first bytes).
// GET opens one: the database checks who the person is on this booking, logs the view, and the browser goes to a short-lived
// private link. The renter's page and the staff pages both call this; who sees what is decided in the database (6432).
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const MAX = 10 * 1024 * 1024;
const SR = { role: 'service_role' as const };
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

function pdf(b: Uint8Array): boolean { return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; }
const msg = (e: unknown) => (e instanceof DbError ? e.message : 'Something went wrong. Please try again or call us.');

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const user = await realUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const form = await req.formData().catch(() => null);
  const booking = String(form?.get('booking') ?? '');
  const file = form?.get('file');
  if (!/^[0-9a-f-]{36}$/.test(booking)) return NextResponse.json({ ok: false, message: 'Booking not found.' }, { status: 400, headers: H });
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX) return NextResponse.json({ ok: false, message: 'Each file must be under 10 MB.' }, { status: 400, headers: H });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const k = mediaKind(bytes);
  const mime = k && !k.video ? k.mime : pdf(bytes) ? 'application/pdf' : null;
  if (!mime) return NextResponse.json({ ok: false, message: 'That file is not a photo or a PDF we can read.' }, { status: 400, headers: H });
  const amount = String(form?.get('amount') ?? '').trim();
  const cents = amount === '' ? null : Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100);
  if (cents !== null && !(Number.isFinite(cents) && cents >= 0)) return NextResponse.json({ ok: false, message: 'Enter the amount as a number, for example 24.50.' }, { status: 400, headers: H });
  const key = `bookings/${booking}/files/${crypto.randomUUID()}.${EXT[mime]}`;
  const s = await storage();
  try {
    const added = await onceFor(user.id, form?.get('once'), async () => {
      // the database first: it says whether this person may add here, so nothing is stored for a stranger
      const r = (await rpc('booking_file_add', {
        p_by: user.id, p_booking: booking,
        p: { kind: String(form?.get('kind') ?? ''), amount_cents: cents, note: String(form?.get('note') ?? '').slice(0, 500), batch: String(form?.get('batch') ?? '') || undefined,
          storage_bucket: 'documents', storage_path: key, mime_type: mime, sha256: await sha256Hex(bytes) },
      }, SR)) as unknown as { id: string; batch: string };
      try { await s.put('documents', key, bytes, mime); } catch { await rpc('booking_file_delete', { p_by: user.id, p_booking: booking, p_id: r.id }, SR).catch(() => undefined); throw new Error('The upload did not finish. Try again.'); }
      return { ok: true, id: r.id, batch: r.batch };
    });
    return NextResponse.json(added, { status: added.ok ? 200 : 503, headers: H });
  } catch (e) {
    return NextResponse.json({ ok: false, message: e instanceof Error && !(e instanceof DbError) ? e.message : msg(e) }, { status: e instanceof DbError ? 403 : 500, headers: H });
  }
}

export async function GET(req: Request) {
  const user = await realUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const u = new URL(req.url);
  const booking = u.searchParams.get('booking') ?? '';
  const source = u.searchParams.get('source') ?? '';
  const id = u.searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(booking) || !/^[0-9a-f-]{36}$/.test(id) || !['upload', 'report'].includes(source)) return NextResponse.json({ ok: false, message: 'File not found.' }, { status: 404, headers: H });
  try {
    const f = (await rpc('booking_file_open', { p_by: user.id, p_booking: booking, p_source: source, p_id: id }, SR)) as unknown as { bucket: 'documents' | 'condition-photos'; path: string; mime_type: string };
    const url = await (await storage()).signedDownloadUrl(f.bucket, f.path, 120, u.searchParams.get('download') ? `booking-file.${EXT[f.mime_type] ?? 'jpg'}` : undefined);
    return NextResponse.redirect(url, { status: 302, headers: H });
  } catch (e) {
    return NextResponse.json({ ok: false, message: msg(e) }, { status: 404, headers: H });
  }
}
