import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { RenterEtransfer } from '@/features/money/card-pay';
import { etransferSent, signPayOf } from '@/features/portal/sign-pay';
import { bookingPath, nextStep, type NextStep } from '@/features/portal/status';
import type { MyBooking } from '@/features/portal/types';

/** The booking's next step (status.ts nextStep) with what only the database knows: an e-Transfer the renter already sent. */
export async function renterStep(b: MyBooking, userId: string): Promise<NextStep> {
  const s = signPayOf(b);
  if (s.step === 'pay' && s.pay_after) {
    const et = (await rpc('server_renter_etransfer_state', { p_booking: b.id, p_user: userId }, { role: 'service_role' }).catch(() => null)) as unknown as RenterEtransfer | null;
    const w = etransferSent(s, et);
    if (w) return { title: w.title, note: w.left, href: bookingPath(b.booking_number, 'checkout'), cta: w.cta };
  }
  return nextStep(b);
}
