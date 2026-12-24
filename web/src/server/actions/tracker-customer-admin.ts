'use server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/server/admin/data';
import { rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';

// REQ-1180: Admin frees a tracker a customer claimed by mistake (back to stock; the database checks the Admin role again).
export async function releaseCustomerTracker(deviceId: string): Promise<ActionResult<null>> {
  if (!/^[0-9a-f-]{36}$/.test(deviceId)) return { ok: false, code: 'invalid', message: 'Unknown tracker.' };
  const { user } = await requireAdmin('/admin/vehicles/tracking');
  try { await rpc('server_tracker_customer_release', { p_user: user.id, p_device: deviceId }, { role: 'service_role' }); }
  catch { return { ok: false, code: 'forbidden', message: 'The tracker could not be freed.' }; }
  revalidatePath('/admin/vehicles/tracking');
  return { ok: true, data: null };
}
