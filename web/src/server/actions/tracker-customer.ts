'use server';
import { revalidatePath } from 'next/cache';
import { currentUser } from '@/server/portal/data';
import { rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';

// REQ-1180: add a tracker to my account (the website's form; the app does the same through tracker.join). The serial number and
// the last 6 digits of the IMEI are on the box; a wrong pair and a tracker already taken give the same answer.
export async function joinTracker(serial: string, imei6: string, label: string, referral = ''): Promise<ActionResult<null>> {
  const u = await currentUser();
  if (!u) return { ok: false, code: 'auth', message: 'Sign in first.' };
  if (!/^[A-Za-z0-9._:-]{3,64}$/.test(serial.trim()) || !/^\d{6}$/.test(imei6.trim())) return { ok: false, code: 'invalid', message: 'Enter the serial number and the last 6 digits of the IMEI.' };
  try {
    await rpc('server_tracker_customer_join', { p_user: u.id, p_serial: serial.trim(), p_imei6: imei6.trim(), p_label: label.trim() || undefined, p_ref: referral.trim() || undefined }, { role: 'service_role' });
  } catch { return { ok: false, code: 'not_found', message: 'No tracker matches those numbers. Check the serial number and the last 6 digits of the IMEI on the box.' }; }
  revalidatePath('/account/trackers');
  return { ok: true, data: null };
}
