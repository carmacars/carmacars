'use server';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { bookingPath } from '@/features/portal/status';
import { findBooking, requireUser } from '@/server/portal/data';
import { withEtransferProof } from '@/server/etransfer-proof';
import { MAX_ETRANSFER_CENTS, MAX_PROOF_BYTES, cents } from '@/features/money/etransfer';
import type { PayChoiceState, PayMethod } from '@/features/money/pay-choice';

// Hotfix 3650: the renter says they sent an e-Transfer, with the screenshot (Sign and pay, the booking page). The same
// Check e-Transfer item as Sales (3610): nothing is recorded until Finance or an Admin confirms it in one tap. The
// database checks the booking is the renter's, what is owed and the proof's path again.
type R<T = unknown> = ActionResult<T>;
const SR = { role: 'service_role' as const };
const fail = (message: string, code = 'refused'): R<never> => ({ ok: false, code, message });
const invalid = (fieldErrors: Record<string, string>, message = 'Check the highlighted fields.'): R<never> => ({ ok: false, code: 'invalid', message, fieldErrors });

export async function renterReportEtransfer(form: FormData): Promise<R<{ report_number: string }>> {
  const number = String(form.get('booking_number') ?? '');
  const amount = cents(String(form.get('amount') ?? ''));
  const covers = String(form.get('covers') ?? '');
  const sender = String(form.get('sender_name') ?? '').trim().slice(0, 120);
  const fe: Record<string, string> = {};
  if (amount === null || amount <= 0 || amount > MAX_ETRANSFER_CENTS) fe.amount = 'Enter the amount you sent.';
  if (!['rental', 'deposit', 'both'].includes(covers)) fe.covers = 'Choose what it pays.';
  const file = form.get('proof');
  if (!(file instanceof File) || file.size === 0) fe.proof = 'Add the screenshot of your e-Transfer.';
  else if (file.size > MAX_PROOF_BYTES) fe.proof = 'The screenshot must be under 10 MB.';
  if (Object.keys(fe).length) return invalid(fe);
  try {
    const user = await requireUser(bookingPath(number));
    const b = await findBooking(user, number);
    if (!b) return fail('Booking not found.');
    const r = await withEtransferProof(b.id, file as File, async (proof) => (await rpc('server_renter_etransfer_report', { p_user: user.id,
      p: { booking: b.id, amount_cents: amount, covers, sender_name: sender || null, proof } }, SR)) as unknown as { report_number: string });
    if (!r) return invalid({ proof: 'Add a screenshot (JPG or PNG) or a PDF.' });
    revalidatePath(bookingPath(b.booking_number)); revalidatePath(bookingPath(b.booking_number, 'checkout')); revalidatePath('/account');
    return { ok: true, data: { report_number: r.report_number } };
  } catch (e) { return fail(e instanceof DbError ? e.message : 'Something went wrong. Please try again or call us.'); }
}

/** REQ-1107 (6715): the renter chooses credit card, debit card or e-Transfer on Sign and pay (website and app). e-Transfer
 *  emails the request (5350) for the rental and the deposit; debit adds the debit deposit's processing fee to the rental. */
export async function renterChoosePay(number: string, method: string, toPlan = false, shownTotalCents?: number): Promise<R<PayChoiceState>> {
  if (!['credit', 'debit', 'e_transfer'].includes(method)) return fail('Choose credit card, debit card or e-Transfer.', 'invalid');
  try {
    const user = await requireUser(bookingPath(number, 'checkout'));
    const b = await findBooking(user, number);
    if (!b) return fail('Booking not found.');
    const r = (await rpc('server_renter_pay_choose', { p_user: user.id, p: { booking: b.id, method: method as PayMethod, to_plan: toPlan === true, shown_total_cents: shownTotalCents ?? null } }, SR)) as unknown as PayChoiceState;
    revalidatePath(bookingPath(b.booking_number)); revalidatePath(bookingPath(b.booking_number, 'checkout'));
    return { ok: true, data: r };
  } catch (e) { return fail(e instanceof DbError ? e.message : 'Something went wrong. Please try again or call us.'); }
}
