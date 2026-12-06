'use server';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import { bookingPath } from '@/features/portal/status';
import { findBooking, requireUser } from '@/server/portal/data';
import { cookies } from 'next/headers';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal, VA_FN_COOKIE } from '@/server/door';
import { serverReadingProblem } from '@/features/handover/reading';

// 0545: the renter's own check-in at pickup (one screen), and staff's check-out or check-in on one screen.
type R<T> = { ok: true; data: T } | { ok: false; message: string };
const SR = { role: 'service_role' as const, skipViewAs: true };
async function me() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  let va: string | null = null;
  try { va = (await cookies()).get(VA_FN_COOKIE)?.value ?? null; } catch { va = null; }
  return { user, aal: await sessionAal(), va };
}
const msg = (e: unknown) => (e instanceof DbError ? e.message : e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Something went wrong. Please try again or call us.');

export async function selfPickup(p: { number: string; at?: string; odometer_km?: string; fuel_pct?: string; note?: string; photos: Array<{ bucket: string; path: string; angle: string | null }>;
  reading?: Record<string, unknown> }): Promise<R<{ status: string; reason?: string }>> {
  try {
    // 0910: the dashboard photo, the odometer, the fuel in eighths and the live selfie are required
    const problem = serverReadingProblem(p);
    if (problem) return { ok: false, message: problem };
    const user = await requireUser(bookingPath(p.number));
    const b = await findBooking(user, p.number);
    if (!b) return { ok: false, message: 'Booking not found.' };
    const km = (p.odometer_km ?? '').replace(/[\s,]/g, '');
    if (km && !/^\d{1,7}$/.test(km)) return { ok: false, message: 'Enter the odometer in whole kilometres.' };
    const out = (await rpc('server_self_handover_submit' as never, { p_user: user.id, p: { booking: b.id, kind: 'pickup', at: p.at || null, odometer_km: km || null,
      fuel_pct: p.fuel_pct || null, note: p.note ?? '', photos: p.photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), reading: p.reading ?? null } } as never, SR)) as unknown as { status: string; reason?: string };
    revalidatePath(bookingPath(p.number));
    return { ok: true, data: out };
  } catch (e) { return { ok: false, message: msg(e) }; }
}

export async function oneScreenHandover(p: { booking: string; kind: 'pickup' | 'return'; at?: string; odometer_km?: string; fuel_pct?: string; note?: string;
  photos: Array<{ bucket: string; path: string; angle: string | null }>; reading?: Record<string, unknown>; deposit_waiver_reason?: string; deposit_pending_reason?: string; signature_override_reason?: string; on_behalf_of?: string; refresh?: string[] }): Promise<R<{ report_id?: string; booking_status?: string }>> {
  try {
    const problem = serverReadingProblem(p);
    if (problem) return { ok: false, message: problem };
    const { user, aal, va } = await me();
    const km = (p.odometer_km ?? '').replace(/[\s,]/g, '');
    const r = await door<{ report_id?: string; booking_status?: string }>(user.id, 'ops_do', 'handover_one_screen', {
      booking: p.booking, kind: p.kind, at: p.at ? new Date(p.at).toISOString() : null, odometer_km: km || null, fuel_pct: p.fuel_pct || null, note: p.note ?? '',
      photos: p.photos, reading: p.reading ?? null, deposit_waiver_reason: p.deposit_waiver_reason || null, deposit_pending_reason: p.deposit_pending_reason || null, signature_override_reason: p.signature_override_reason || null, on_behalf_of: p.on_behalf_of || null, ...(va ? { _va: va } : {})
    }, aal);
    for (const x of p.refresh ?? []) revalidatePath(x);
    return { ok: true, data: r };
  } catch (e) { return { ok: false, message: msg(e) }; }
}

// 6080 (REQ-802): the field people a fleet role may enter a check-in or check-out for (empty for anyone else).
export async function handoverFieldPeople(): Promise<Array<{ id: string; name: string }>> {
  try {
    const { user } = await me();
    const r = (await rpc('server_handover_field_people' as never, { p_user: user.id } as never, SR)) as unknown as Array<{ id: string; name: string }> | null;
    return Array.isArray(r) ? r : [];
  } catch { return []; }
}
