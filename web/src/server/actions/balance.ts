'use server';
import { redirect } from 'next/navigation';
import { rpc } from '@/lib/db/repo';
import { currentUser } from '@/server/portal/data';
import { payments } from '@/integrations/payments';
import { renterCustomer } from '@/integrations/payments/renter-customer';
import { newPayToken, payTokenHash } from '@/server/pay-token';

// The renter pays the balance of their booking from its page (migration 0132): a pay link for exactly what is open,
// opened at once on their own device (Stripe's form on /pay/<token>; the card number never reaches the site).
const SR = { role: 'service_role' as const };
interface Req { id: string; amount_cents: number; covers: string; booking_id: string; booking_number: string; renter: { id: string; legal_name: string; email: string | null; customer_id: string | null } }

export async function renterPayBalance(form: FormData): Promise<void> {
  const user = await currentUser();
  if (!user) redirect('/sign-in');
  const bookingId = String(form.get('booking') ?? '');
  const token = newPayToken();
  // 7526 (REQ-1346): the charges after the return, on their own link; the amount is always the database's
  const later = form.get('covers') === 'later';
  const q = (await rpc((later ? 'renter_later_payreq' : 'renter_balance_payreq') as 'renter_balance_payreq', { p_booking: bookingId, p_by: user.id, p_token_sha256: await payTokenHash(token) }, SR)) as unknown as Req;
  const pay = await payments();
  const customerId = await renterCustomer(pay, q.renter);
  const intent = await pay.createStaffIntent({ amountCents: q.amount_cents, customerId, capture: 'manual', description: `CarmaCars booking ${q.booking_number}: ${later ? 'charges after the rental' : 'the balance'}`,
    metadata: { booking_id: q.booking_id, booking_number: q.booking_number, purpose: 'staff_request', payment_request_id: q.id, covers: later ? 'later' : 'balance' }, idempotencyKey: `payreq:${q.id}` });
  await rpc('server_payreq_attach', { p_id: q.id, p_intent: intent.id }, SR);
  redirect(`/pay/${token}?back=${encodeURIComponent(`/account/bookings/${q.booking_number}`)}`);
}
