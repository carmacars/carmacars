// The Airwallex native sheet's session for the website's Drop-in token (REQ-844; used by src/ui/card-pay.ts). Pure.
import type { PaymentSession } from 'airwallex-payment-react-native';
import { readDropInToken } from '../../../../web/src/integrations/payments/airwallex-token.ts';

/** The native session for a website Drop-in token (pure: tested in card-session.test.ts). */
export function sessionOf(token: string, amountCents: number): { session: PaymentSession; env: 'production' | 'demo'; intent: string } | 'site' | null {
  const t = readDropInToken(token);
  if (!t) return null;
  if (t.mode === 'preauth') return 'site';
  const base = { currency: t.currency, countryCode: 'CA', amount: Math.round(amountCents) / 100, clientSecret: t.secret, paymentMethods: ['card'], isBillingRequired: false,
    paymentIntentId: t.intent, autoCapture: t.mode === 'auto' };
  const session: PaymentSession = t.save && t.customer
    ? { ...base, type: 'RecurringWithIntent', customerId: t.customer, nextTriggeredBy: 'merchant' as never, merchantTriggerReason: 'unscheduled' as never }
    : { ...base, type: 'OneOff' }; // a customer only with a saved card, as the website's Drop-in (lib/card-js.ts)
  return { session, env: t.env === 'prod' ? 'production' : 'demo', intent: t.intent };
}

