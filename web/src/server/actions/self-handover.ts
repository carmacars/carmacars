'use server';
import { after } from 'next/server';
import { sortHandover } from '@/server/handover-sort';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import { bookingPath } from '@/features/portal/status';
import { findBooking, requireUser } from '@/server/portal/data';
import { cookies } from 'next/headers';
import { fieldAct } from '@/server/actions/field';
import { staffDo } from '@/server/actions/staff-tools';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal, VA_FN_COOKIE } from '@/server/door';
import { inTurnFor, savesOf } from '@/server/once';
import { serverReadingProblem } from '@/features/handover/reading';
import { reuseFuel, reuseNote, type ReuseSource } from '@/features/handover/reuse';
import { shortDate, torontoParts } from '@/lib/dates';
import { storage } from '@/integrations/storage';
import { photoKey, type PickedPhoto } from '@/features/handover/angles';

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

// REQ-1370: a queued save whose answer was lost is sent again with the same key; it answers as before, never twice
const seen = async (user: string, key?: string) => (key ? savesOf(user).seen(key) : null);
const record = async (user: string, key: string | undefined, result: unknown) => {
  if (key) await savesOf(user).record(key, result);
};

export async function ownerHandoffOnce(payload: Record<string, unknown>, refresh: string[], key: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { user } = await me();
  if (await seen(user.id, key)) return { ok: true };
  return inTurnFor(user.id, key, async () => {
    const r = await staffDo('owner_handoff_save', payload, refresh);
    if (!r.ok) return { ok: false, message: r.message };
    await record(user.id, key, {});
    return { ok: true };
  });
}

/** The field checklist's completion, queued behind its photos (REQ-1370): sent twice, it completes once. */
export async function fieldCompleteOnce(action: 'complete_handover' | 'complete_return', payload: Record<string, unknown>, key: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { user } = await me();
  if (await seen(user.id, key)) return { ok: true };
  return inTurnFor(user.id, key, async () => {
    const r = await fieldAct(action, payload);
    if (!r.ok) return { ok: false, message: r.message };
    await record(user.id, key, {});
    return { ok: true };
  });
}

export async function selfPickup(p: { number: string; at?: string; odometer_km?: string; fuel_pct?: string; note?: string; photos: Array<{ bucket: string; path: string; angle: string | null }>;
  reading?: Record<string, unknown>; save_key?: string;
  /** REQ-1433: the renter said the car's last check-out is accurate: its photos and readings, no new selfie */
  reused?: boolean }): Promise<R<{ status: string; reason?: string }>> {
  try {
    // 0910: the dashboard photo, the odometer, the fuel in eighths and the live selfie are required
    const problem = serverReadingProblem({ ...p, reused: !!p.reused });
    if (problem) return { ok: false, message: problem };
    const user = await requireUser(bookingPath(p.number));
    const b = await findBooking(user, p.number);
    if (!b) return { ok: false, message: 'Booking not found.' };
    let confirmed = '';
    let on = '';
    if (p.reused) {
      const src = await rpc('server_renter_carry_source' as never, { p_by: user.id, p_booking: b.id } as never, SR) as unknown as ReuseSource;
      if (!src.found || typeof src.odometer_km !== 'number' || typeof src.fuel_pct !== 'number') return { ok: false, message: src.why ?? 'Upload your own check-in.' };
      // the readings are the report's own, never the browser's
      p = { ...p, odometer_km: String(src.odometer_km), fuel_pct: reuseFuel(src.fuel_pct) };
      on = shortDate(torontoParts(src.completed_at!).date);
      confirmed = `The renter confirmed the photos and readings of the last check-out of ${on} are accurate.`;
    }
    const before = await seen(user.id, p.save_key);
    if (before) return { ok: true, data: before.result as { status: string; reason?: string } };
    const km = (p.odometer_km ?? '').replace(/[\s,]/g, '');
    if (km && !/^\d{1,7}$/.test(km)) return { ok: false, message: 'Enter the odometer in whole kilometres.' };
    return await inTurnFor(user.id, p.save_key, async () => {
    const out = (await rpc('server_self_handover_submit' as never, { p_user: user.id, p: { booking: b.id, kind: 'pickup', at: p.at || null, odometer_km: km || null,
      fuel_pct: p.fuel_pct || null, note: [p.note, confirmed].filter(Boolean).join(' '), photos: p.photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), reading: p.reading ?? null } } as never, SR)) as unknown as { status: string; reason?: string };
    if (on) await rpc('server_renter_carried_note' as never, { p_by: user.id, p_booking: b.id, p_on: on } as never, SR);
    await record(user.id, p.save_key, out);
    revalidatePath(bookingPath(p.number));
    after(() => sortHandover(b.id));
    return { ok: true, data: out };
    });
  } catch (e) { return { ok: false, message: msg(e) }; }
}

export async function oneScreenHandover(p: { booking: string; kind: 'pickup' | 'return'; at?: string; odometer_km?: string; fuel_pct?: string; note?: string;
  photos: Array<{ bucket: string; path: string; angle: string | null }>; reading?: Record<string, unknown>; deposit_waiver_reason?: string; deposit_pending_reason?: string; signature_override_reason?: string; on_behalf_of?: string; refresh?: string[];
  /** REQ-684: the photos and readings were reused from the other side's report (staff only; no selfie then) */
  reused?: boolean;
  /** REQ-1300: a check-out reading far above the check-in's, checked on the dash */
  odometer_confirmed?: boolean;
  /** REQ-1546: a return a day or more from the booked end: the car is here and the time is right */
  return_confirmed?: boolean;
  /** 6415: what the staff member found at a check-out */
  condition?: { dirt?: boolean; scent?: boolean; smoke?: boolean; pet?: boolean; note?: string }; save_key?: string }): Promise<R<{ report_id?: string; booking_status?: string }>> {
  try {
    const problem = serverReadingProblem({ ...p, reused: !!p.reused });
    if (problem) return { ok: false, message: problem };
    const { user, aal, va } = await me();
    const before = await seen(user.id, p.save_key);
    if (before) return { ok: true, data: before.result as { report_id?: string; booking_status?: string } };
    // REQ-684: the selfie is waived only when the database has a report to reuse; the audit line is written here from it
    let reused = '';
    if (p.reused) {
      const src = await door<ReuseSource>(user.id, 'ops_read', 'handover_reuse_source', { booking: p.booking, kind: p.kind }, aal);
      if (!src.found) return { ok: false, message: src.why ?? 'Nothing to reuse: take the selfie in front of the car.' };
      reused = reuseNote(p.kind, src, (iso) => shortDate(torontoParts(iso).date));
    }
    const km = (p.odometer_km ?? '').replace(/[\s,]/g, '');
    return await inTurnFor(user.id, p.save_key, async () => {
    const r = await door<{ report_id?: string; booking_status?: string }>(user.id, 'ops_do', 'handover_one_screen', {
      booking: p.booking, kind: p.kind, at: p.at ? new Date(p.at).toISOString() : null, odometer_km: km || null, fuel_pct: p.fuel_pct || null, note: [reused, p.note ?? ''].filter(Boolean).join(' ').slice(0, 1000),
      photos: p.photos, reading: p.reading ?? null, odometer_confirmed: p.odometer_confirmed || null, return_confirmed: p.return_confirmed || null, deposit_waiver_reason: p.deposit_waiver_reason || null, deposit_pending_reason: p.deposit_pending_reason || null, signature_override_reason: p.signature_override_reason || null, on_behalf_of: p.on_behalf_of || null, condition: p.kind === 'return' ? p.condition ?? null : null, ...(va ? { _va: va } : {})
    }, aal);
    await record(user.id, p.save_key, r);
    for (const x of p.refresh ?? []) revalidatePath(x);
    after(() => sortHandover(p.booking));
    return { ok: true, data: r };
    });
  } catch (e) { return { ok: false, message: msg(e) }; }
}

/** The booking's id from its number, so a list that only has the number can open the one-screen check-out (photos need the id). */
export async function handoverBookingId(number: string): Promise<R<{ id: string }>> {
  try {
    const { user, aal } = await me();
    const r = await door<{ id: string | null }>(user.id, 'ops_read', 'handover_booking_id', { booking: number }, aal);
    return r.id ? { ok: true, data: { id: r.id } } : { ok: false, message: 'Booking not found.' };
  } catch (e) { return { ok: false, message: msg(e) }; }
}

// 6090 (REQ-804): the field people a fleet role may enter a check-in or check-out for (empty for anyone else).
export async function handoverFieldPeople(): Promise<Array<{ id: string; name: string }>> {
  try {
    const { user } = await me();
    const r = (await rpc('server_handover_field_people' as never, { p_user: user.id } as never, SR)) as unknown as Array<{ id: string; name: string }> | null;
    return Array.isArray(r) ? r : [];
  } catch { return []; }
}

// 7591 (REQ-953): the Unsorted tray of the Camera tab. The database says who may (field staff, Fleet, an Admin) and that the
// photo is still in the tray; the file is copied under the booking, then the photo is assigned and its first copy removed.
export async function trayAssign(p: { ids: string[]; booking: string; kind: 'pickup' | 'return'; angle?: string }): Promise<R<{ done: number; on_report: boolean }>> {
  let done = 0; let onReport = false;
  try {
    const { user, aal } = await me();
    const st = await storage();
    for (const id of p.ids.slice(0, 60)) {
      const gate = await door<{ path: string; booking_id: string }>(user.id, 'ops_read', 'field_tray_gate', { id, booking: p.booking, kind: p.kind }, aal);
      const bytes = await st.get('condition-photos', gate.path);
      if (!bytes) throw new Error('A photo could not be read from storage. Try again.');
      const png = gate.path.endsWith('.png');
      const path = photoKey('one-screen', gate.booking_id, crypto.randomUUID(), png);
      await st.put('condition-photos', path, bytes, png ? 'image/png' : 'image/jpeg');
      try { onReport = (await door<{ on_report: boolean }>(user.id, 'ops_do', 'field_tray_assign', { id, booking: p.booking, kind: p.kind, angle: p.angle || null, path }, aal)).on_report; }
      catch (e) { await st.remove('condition-photos', path).catch(() => undefined); throw e; }
      await st.remove('condition-photos', gate.path).catch(() => undefined);
      done++;
    }
    revalidatePath('/staff/field/camera');
    return { ok: true, data: { done, on_report: onReport } };
  } catch (e) {
    if (done) revalidatePath('/staff/field/camera');
    return { ok: false, message: `${done ? `${done} assigned. ` : ''}${msg(e)}` };
  }
}

/** The photos given to this booking from the tray whose check-in or check-out is not saved yet (none for anyone the tray is closed to). */
export async function trayWaiting(booking: string, kind: 'pickup' | 'return'): Promise<PickedPhoto[]> {
  try {
    const { user, aal } = await me();
    const r = await door<Array<{ path: string; angle: string | null }>>(user.id, 'ops_read', 'field_tray_waiting', { booking, kind }, aal);
    return r.map((x, i) => ({ bucket: 'condition-photos', path: x.path, angle: x.angle, name: `Camera tab ${i + 1}` }));
  } catch { return []; }
}

/** 6415: the tire size and season of a car (Admin or Fleet). */
export async function setVehicleTires(p: { vehicle_id: string; tire_size: string; tire_season: string }): Promise<R<{ tire_size: string | null; tire_season: string | null }>> {
  try {
    const { user, aal, va } = await me();
    const r = await door<{ tire_size: string | null; tire_season: string | null }>(user.id, 'ops_do', 'vehicle_set_tires', { ...p, ...(va ? { _va: va } : {}) }, aal);
    revalidatePath('/admin/vehicles'); revalidatePath('/staff/fleet');
    return { ok: true, data: r };
  } catch (e) { return { ok: false, message: msg(e) }; }
}
