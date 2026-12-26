import 'server-only';
import { bookNowWords } from '@/features/booking/book-now';
import { instantPath } from './book-now';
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
  // REQ-1420: an open request that can become an offer by itself: finishing the profile is the next step (a question from our team first)
  if (b.status === 'requested' && !b.info_requests.some((q) => q.status === 'open')) {
    const p = await instantPath(b.booking_number, userId);
    const w = bookNowWords(p);
    if (w) return w.cta ? { title: w.title, note: w.text, href: bookingPath(b.booking_number, 'verify'), cta: w.cta, urgent: true } : { title: w.title, note: w.text, href: bookingPath(b.booking_number), cta: 'View request' };
  }
  return nextStep(b);
}
