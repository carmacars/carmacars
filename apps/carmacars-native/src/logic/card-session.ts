// The Airwallex native sheet's session for the website's Drop-in token (REQ-844; used by src/ui/card-pay.ts). Pure.
import type { PaymentSession } from 'airwallex-payment-react-native';
import { readDropInToken } from '../../../../web/src/integrations/payments/airwallex-token.ts';

/** The native session for a website Drop-in token (pure: tested in card-session.test.ts). */
/** REQ-1122: Apple Pay and Google Pay beside the card, once set up (AppConfig.card_wallets); never for a card being saved. */
export type CardWallets = { apple: string | null; google: boolean; platform: 'ios' | 'android' | 'web' };

export function sessionOf(token: string, amountCents: number, w?: CardWallets): { session: PaymentSession; env: 'production' | 'demo'; intent: string; wallets: boolean } | 'site' | null {
  const t = readDropInToken(token);
  if (!t) return null;
  if (t.mode === 'preauth') return 'site';
  const apple = !t.save && w?.platform === 'ios' && w.apple ? w.apple : null;
  const google = !t.save && w?.platform === 'android' && w.google;
  const base = { currency: t.currency, countryCode: 'CA', amount: Math.round(amountCents) / 100, clientSecret: t.secret, isBillingRequired: false,
    paymentMethods: apple ? ['card', 'applepay'] : google ? ['card', 'googlepay'] : ['card'],
    ...(apple ? { applePayOptions: { merchantIdentifier: apple, totalPriceLabel: 'CarmaCars', supportedNetworks: ['visa', 'masterCard', 'amex'] as never, merchantCapabilities: ['supports3DS'] as never } } : {}),
    ...(google ? { googlePayOptions: { merchantName: 'CarmaCars', allowedCardNetworks: ['VISA', 'MASTERCARD', 'AMEX'], totalPriceLabel: 'CarmaCars' } } : {}),
    paymentIntentId: t.intent, autoCapture: t.mode === 'auto' };
  const session: PaymentSession = t.save && t.customer
    ? { ...base, type: 'RecurringWithIntent', customerId: t.customer, nextTriggeredBy: 'merchant' as never, merchantTriggerReason: 'unscheduled' as never }
    : { ...base, type: 'OneOff' }; // a customer only with a saved card, as the website's Drop-in (lib/card-js.ts)
  return { session, env: t.env === 'prod' ? 'production' : 'demo', intent: t.intent, wallets: !!(apple || google) };
}

