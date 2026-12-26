'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { assertAdmin } from '@/server/admin/data';
import { fail } from './common';

/** REQ-1451: an Admin records the RentalCover policy of a booking; the database checks the Admin and closes the To dos. */
export async function recordCoverPolicy(bookingId: string, number: string, path: string): Promise<ActionResult<null>> {
  try {
    const user = await assertAdmin();
    await rpc('cover_policy_record' as never, { p_by: user.id, p_booking: bookingId, p_number: number } as never, { role: 'service_role' });
    revalidatePath(path.split('?')[0]!);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** REQ-1451: an Admin switches automatic buying on or off and sets the most it may spend in a day. */
export async function setCoverAutobuy(enabled: boolean, limitCents: number): Promise<ActionResult<null>> {
  try {
    const user = await assertAdmin();
    await rpc('cover_autobuy_set' as never, { p_by: user.id, p_enabled: enabled, p_limit_cents: limitCents } as never, { role: 'service_role' });
    revalidatePath('/admin/settings/coverage-affiliate');
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
