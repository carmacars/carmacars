import 'server-only';
import { rpc } from '@/lib/db/repo';
import { settleIntent } from '@/server/portal/payment';
import { settleAddonIntent } from '@/server/portal/addon-payment';
import { settleInvoiceIntent } from '@/server/owner/payment';
import { settleDebitIntent } from '@/server/owner/debit';
import { settlePayreq } from '@/server/paylink';
import { settleGiftIntent } from '@/server/gift-cards';
import { settleGeneralInvoiceIntent } from '@/server/general-invoice';
import { isHoldLapse } from '@/server/money-steps';
import { runMoneyAction } from '@/server/deposit-guard';

// What a processor's event about one payment does, by the payment's purpose (its metadata): the booking's payment, a pay
// link, a gift card, add-ons or an owner invoice. The Airwallex webhook calls it with the event named in Stripe's words
// (airwallex-events.ts); each step reads the payment again from the processor (never the event body) and the database
// makes a second call a repeat. REQ-792: an owner debit (its metadata names the attempt) settles through its attempt, not as a card payment.
const SR = { role: 'service_role' as const };

export async function settleIntentEvent(eventId: string, type: string, obj: { id?: string; object?: string; metadata?: Record<string, string> } & Record<string, unknown>): Promise<unknown> {
  let result: unknown = { ignored: type };
  if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'booking_total') {
    if (type === 'payment_intent.amount_capturable_updated' || type === 'payment_intent.succeeded') {
      // the PaymentIntent is read again from the processor: the event body is never trusted for money
      result = await settleIntent(obj.id, null, eventId);
    } else if (type === 'payment_intent.payment_failed' || type === 'payment_intent.canceled') {
      result = { noted: type };
    }
  } else if ((obj.object === 'payment_intent' || obj.object === 'setup_intent') && obj.id && obj.metadata?.purpose === 'staff_request' && obj.metadata?.payment_request_id) {
    // a card payment, deposit hold or saved card staff started from a booking (0129), when the pay page did not finish
    if (['payment_intent.succeeded', 'payment_intent.amount_capturable_updated', 'setup_intent.succeeded'].includes(type)) {
      result = await settlePayreq(obj.metadata.payment_request_id, obj.id, obj.object === 'setup_intent' ? 'setup' : obj.metadata.covers === 'deposit' ? 'hold' : 'charge');
    } else if (isHoldLapse(type, obj as Record<string, unknown>)) {
      // a deposit hold lapsed at the bank (0155): recorded, and on a rental on the road or after it the deposit is
      // charged to the saved card (the database says so and gives the payment)
      const lapsed = (await rpc('server_deposit_hold_lapsed', { p_intent: obj.id }, SR)) as unknown as { next?: { payment_id?: string } | null };
      if (lapsed?.next?.payment_id) await runMoneyAction(lapsed.next.payment_id);
      result = lapsed;
    }
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'gift_card') {
    // a gift card bought on /gift-cards (3600), when the browser did not finish
    if (type === 'payment_intent.succeeded') result = await settleGiftIntent(obj.id);
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'addon_unpaid') {
    // add-ons paid on the booking's add-on pay page (0079), when the browser did not finish
    if (type === 'payment_intent.succeeded') result = await settleAddonIntent(obj.id, null);
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'general_invoice') {
    // an invoice to anyone paid on /pay/invoice/<token> (REQ-978), when the browser did not finish
    if (type === 'payment_intent.succeeded') result = await settleGeneralInvoiceIntent(obj.id);
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'owner_card_setup') {
    // REQ-928: the owner saved a card on Banking and the browser did not finish
    if (type === 'payment_intent.succeeded') result = await (await import('@/server/owner/card')).settleOwnerCardSave(obj.id, null);
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'owner_card_charge') {
    // REQ-928: an Admin's charge of an owner invoice to the card on file (recorded once, the tap or this)
    if (['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled'].includes(type)) result = await (await import('@/server/owner/card')).settleOwnerCardCharge(obj.id);
  } else if (obj.object === 'payment_intent' && obj.id && obj.metadata?.purpose === 'owner_invoice') {
    // an owner invoice paid by card, or (debit_attempt_id) by the automatic bank debit (REQ-792): the debit settles through its attempt
    if (['payment_intent.succeeded', 'payment_intent.processing', 'payment_intent.payment_failed', 'payment_intent.canceled'].includes(type) && obj.metadata?.debit_attempt_id) {
      result = await settleDebitIntent(obj.id);
    } else if (['payment_intent.succeeded', 'payment_intent.processing', 'payment_intent.payment_failed', 'payment_intent.canceled'].includes(type)) {
      result = await settleInvoiceIntent(obj.id, null, { failedEvent: type === 'payment_intent.payment_failed' || type === 'payment_intent.canceled' });
    }
  }
  return result;
}
