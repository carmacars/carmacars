import 'server-only';
import { env, required } from '@/lib/env';
import type { PaymentsAdapter } from './types';
import type { FakePayments } from './fake';
import type { AirwallexAdapter, AwxRisk } from './airwallex';
import { payRefusal } from '@/server/portal/intent-key';
import { cardProvider, CardsOffError, type CardProvider } from './provider';

/** The card processor in use (provider.ts): airwallex, off or fake (REQ-689: the old processors removed). */
export const provider = (): CardProvider => cardProvider(env());

/** Cards off (PAYMENTS_PROVIDER=off, or a processor with no key): every card call says so; the pages offer e-Transfer. */
function offAdapter(): PaymentsAdapter {
  const off = async (): Promise<never> => { throw new CardsOffError(); };
  return new Proxy({ name: 'off' } as PaymentsAdapter, { get: (t, k) => (k === 'name' ? 'off' : k === 'then' ? undefined : (t as unknown as Record<string, unknown>)[k as string] ?? off) });
}

let cached: PaymentsAdapter | undefined;
export async function payments(): Promise<PaymentsAdapter> {
  if (cached) return cached;
  const p = provider();
  if (p === 'airwallex') {
    const [{ airwallexAdapter }, { airwallexApi }] = await Promise.all([import('./airwallex'), import('./airwallex-api')]);
    const e = env();
    cached = airwallexAdapter(airwallexApi({ clientId: required('AIRWALLEX_CLIENT_ID'), apiKey: required('AIRWALLEX_API_KEY'), env: e.AIRWALLEX_ENV }), { env: e.AIRWALLEX_ENV,
      // REQ-812 (6130): the booking's facts for Airwallex's fraud checks
      riskOf: async (bookingId) => (await (await import('@/lib/db/repo')).rpc('server_airwallex_risk' as never, { p_booking: bookingId } as never, { role: 'service_role' })) as unknown as AwxRisk | null,
      onRefused: async (bookingId, e) => { await (await import('@/lib/db/repo')).rpc('server_card_payment_refused' as never, { p_booking: bookingId, p_reason: payRefusal(e) } as never, { role: 'service_role' }); } });
  } else if (p === 'off') {
    cached = offAdapter();
  } else {
    // r35: loaded only where it is used (local and tests): imported at the top, its test-card table was compiled into 63
    // route chunks of the Worker (about 0.4 MiB)
    const { fakePayments } = await import('./fake');
    cached = fakePayments();
  }
  return cached;
}

/** REQ-741: the Airwallex adapter, only when Airwallex is the processor (the webhook, the connector, the account check). */
export async function airwallexOnly(): Promise<AirwallexAdapter | null> {
  const p = await payments();
  return p.name === 'airwallex' ? (p as AirwallexAdapter) : null;
}

/** REQ-741: Airwallex's account as the card-off seam reads a processor: a sign-in that works counts as taking charges (the
 *  account's own state is in the dashboard); refused credentials as not. */
export async function airwallexAccount(): Promise<{ charges: boolean; payouts: boolean; reason: string | null } | null> {
  const a = await airwallexOnly();
  if (!a) return null;
  try { await a.api.login(); return { charges: true, payouts: true, reason: null }; }
  catch (e) {
    const status = (e as { status?: number }).status ?? 0;
    if (status === 401 || status === 403) return { charges: false, payouts: false, reason: `Airwallex refused the API key (${status})` };
    throw e;
  }
}

/** The fake adapter, only when it is the one in use (local and tests). */
export async function fakeOnly(): Promise<FakePayments | null> {
  const p = await payments();
  return p.name === 'fake' ? (p as FakePayments) : null;
}

export type * from './types';
export { CardsOffError, type CardProvider } from './provider';
