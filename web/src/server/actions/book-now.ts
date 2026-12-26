'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { BOOK_NOW, type InstantPath } from '@/features/booking/book-now';
import { bookingPath } from '@/features/portal/status';
import { findBooking, realUser, requireUser } from '@/server/portal/data';
import { pendingToken, visitorCookie } from '@/server/capture';
import { instantPath } from '@/server/portal/book-now';

/** The page after a request (a cached public page) asks once: the signed-in renter, or the browser that sent the request. */
export async function sentPath(number: string): Promise<{ path: InstantPath | null; signedIn: boolean }> {
  const n = String(number ?? '').slice(0, 30);
  const user = await realUser().catch(() => null);
  const path = user ? await instantPath(n, user.id) : await instantPath(n, null, await pendingToken(), await visitorCookie());
  return { path, signedIn: !!user };
}

/** Nothing left to send: the request turns into an offer now, for the renter to approve (never accepted for them, REQ-128). */
export async function requestBookNow(number: string): Promise<ActionResult<{ offer: boolean }>> {
  let ok = false;
  try {
    const user = await requireUser(bookingPath(number));
    const b = await findBooking(user, number);
    if (!b) return { ok: false, code: 'not_found', message: 'Booking not found' };
    ok = ((await rpc('renter_request_book_now', { p_booking: b.id, p_by: user.id }, { role: 'service_role' })) as unknown as { instant: boolean }).instant;
    revalidatePath(bookingPath(number)); revalidatePath('/account');
  } catch (e) {
    if (!(e instanceof DbError)) throw e;
    return { ok: false, code: 'failed', message: e.message };
  }
  if (ok) redirect(bookingPath(number, 'offer'));
  return { ok: false, code: 'person', message: BOOK_NOW.person };
}
