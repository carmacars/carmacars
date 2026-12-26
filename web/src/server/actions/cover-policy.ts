'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { fail, me } from './common';

/** REQ-1447: an Admin records the RentalCover policy of a booking; the database checks the Admin and closes the To dos. */
export async function recordCoverPolicy(bookingId: string, number: string, path: string): Promise<ActionResult<null>> {
  try {
    const { user } = await me();
    await rpc('cover_policy_record' as never, { p_by: user.id, p_booking: bookingId, p_number: number } as never, { role: 'service_role' });
    revalidatePath(path.split('?')[0]!);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
