'use server';
import type { ActionResult } from '@/features/forms/schemas';
import { rpc } from '@/lib/db/repo';
import { storage } from '@/integrations/storage';
import { fail, me } from './common';

// REQ-987 (co-owner edit 17): remove a file, tie it to a cost line, a toll or a claim, and list what it can be tied to. The upload and
// the opening of a file are the /api/booking-files route. The database decides who may do what on this booking (6432).
const SR = { role: 'service_role' as const };
const uuid = (s: string) => /^[0-9a-f-]{36}$/.test(s);
type R<T = null> = ActionResult<T>;

export async function removeBookingFile(booking: string, id: string): Promise<R> {
  try {
    const { user } = await me();
    if (!uuid(booking) || !uuid(id)) return { ok: false, code: 'refused', message: 'File not found.' };
    const f = (await rpc('booking_file_delete', { p_by: user.id, p_booking: booking, p_id: id }, SR)) as unknown as { bucket: 'documents'; path: string };
    await (await storage()).remove(f.bucket, f.path).catch(() => undefined);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

export async function attachBookingFile(booking: string, id: string, table: string, target: string): Promise<R> {
  try {
    const { user } = await me();
    if (!uuid(booking) || !uuid(id) || !uuid(target)) return { ok: false, code: 'refused', message: 'Pick what to attach it to.' };
    await rpc('booking_file_attach', { p_by: user.id, p_booking: booking, p_id: id, p_table: table, p_target: target }, SR);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

export interface FileTargets { toll_tickets: Array<{ id: string; label: string }>; claims: Array<{ id: string; label: string }>; expense_entries: Array<{ id: string; label: string }> }

export async function bookingFileTargets(booking: string): Promise<R<FileTargets>> {
  try {
    const { user } = await me();
    if (!uuid(booking)) return { ok: false, code: 'refused', message: 'Booking not found.' };
    return { ok: true, data: (await rpc('booking_file_targets', { p_by: user.id, p_booking: booking }, SR)) as unknown as FileTargets };
  } catch (e) { return fail(e); }
}
