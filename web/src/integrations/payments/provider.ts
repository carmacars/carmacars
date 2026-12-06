// The card provider seam (r50, REQ-741, REQ-689). Airwallex takes cards; "off" takes no card at all (the e-Transfer fallback
// of hotfix-nocard); the fake is for local work and tests. the old card processors are removed; their
// past payments stay readable in the database. One switch, PAYMENTS_PROVIDER, read here only: every card form, the webhook
// route and the connector ask cardProvider(). Pure (no server-only import) so the unit tests and the e-Transfer fallback can
// share it.

export type CardProvider = 'airwallex' | 'off' | 'fake';

export interface ProviderEnv {
  PAYMENTS_PROVIDER?: string;
  APP_ENV?: string;
  AIRWALLEX_CLIENT_ID?: string;
  AIRWALLEX_API_KEY?: string;
}

/** Which processor takes cards. Airwallex with no keys is off (never a half-configured processor). The fake is for local
 *  work and tests and never in production. */
export function cardProvider(e: ProviderEnv): CardProvider {
  const p = e.PAYMENTS_PROVIDER ?? 'fake';
  if (p === 'airwallex') return e.AIRWALLEX_CLIENT_ID && e.AIRWALLEX_API_KEY ? 'airwallex' : 'off';
  if (p === 'off') return 'off';
  return e.APP_ENV === 'production' ? 'off' : 'fake';
}

/** Whether cards can be taken at all (the e-Transfer fallback shows instead when not). */
export const cardsOn = (p: CardProvider): boolean => p !== 'off';

/** The hold window of each processor, in days: how long an authorization can wait for its capture. Airwallex: 7 days, or 30
 *  with a pre_auth (Visa and Mastercard, vehicle rental: docs place-a-hold-on-a-payment-method). The fake follows it. */
export function holdWindowDays(_p: CardProvider, extended = false): number {
  return extended ? 30 : 7;
}

/** The error a card call throws when cards are off: the pages say "pay by e-Transfer" instead of failing. */
export class CardsOffError extends Error {
  readonly code = 'cards_off';
  constructor() { super('Card payments are not available right now. Pay by Interac e-Transfer instead: the booking page shows how.'); }
}
