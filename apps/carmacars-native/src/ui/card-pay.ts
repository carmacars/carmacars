// REQ-844: paying by card in the app, in Airwallex's own native card sheet (airwallex-payment-react-native). The card number,
// expiry and CVC are typed into Airwallex's component and go straight to Airwallex: they never pass through this app's code
// or our server. Build once (REQ-791): every in-app card payment (Sign and pay, an owner invoice) goes through payByCard.
//
// The server starts the payment exactly as for the website (its own checks first) and returns the same token the site's
// Drop-in gets (web/src/integrations/payments/airwallex-token.ts): the intent, its client secret, the currency, how it is
// captured and whether the card is saved. After the sheet, the screen calls its finish route, which reads the intent again
// from Airwallex on the server before anything is recorded (the result here is never trusted on its own).
//
// The one case the native sheet cannot do: a 30-day deposit hold (pre_auth). The website's Drop-in asks for it in the
// browser, the native SDK has no such option, and a standard hold lapses after 7 days. Those payments open the website's
// pay page instead (kind 'site').
import { Platform } from 'react-native';
import { initialize, presentCardPaymentFlow, presentEntirePaymentFlow } from 'airwallex-payment-react-native';
import { sessionOf } from '@/logic/card-session';

export type CardPayResult =
  | { kind: 'paid'; intentId: string } // Airwallex says it went through (or is in progress): the screen finishes it
  | { kind: 'processing' } // submitted but not final (the bank is still deciding): the webhook settles it, never the app
  | { kind: 'cancelled' } // the person closed the sheet: nothing was charged
  | { kind: 'site' } // a 30-day hold: the website's pay page takes it
  | { kind: 'error'; message: string };

let ready: string | null = null;

/** REQ-1122: Apple Pay or Google Pay beside the card when the server says it is set up (AppConfig.card_wallets). */
export async function payByCard(token: string, amountCents: number, wallets?: { apple: string | null; google: boolean } | null): Promise<CardPayResult> {
  const s = sessionOf(token, amountCents, wallets ? { ...wallets, platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web' } : undefined);
  if (s === 'site') return { kind: 'site' };
  if (!s) return { kind: 'error', message: 'The payment form did not load. Try again: nothing was charged.' };
  try {
    if (ready !== s.env) { initialize(s.env, false); ready = s.env; }
    const r = s.wallets ? await presentEntirePaymentFlow(s.session) : await presentCardPaymentFlow(s.session);
    if (r.status === 'cancelled') return { kind: 'cancelled' };
    if (r.status === 'inProgress') return { kind: 'processing' };
    return { kind: 'paid', intentId: s.intent };
  } catch (e) {
    const msg = String((e as { message?: string })?.message ?? '');
    // only a timed-out form is known to have charged nothing; any other failure may come after the card was submitted
    return { kind: 'error', message: /secret|expired/i.test(msg) ? 'The payment form timed out. Start the payment again: nothing was charged.' : 'We could not confirm your payment. Check your email for a receipt before you try again.' };
  }
}
