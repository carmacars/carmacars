import type { AwxIntent } from '../../integrations/payments/airwallex-api.ts';

/** REQ-580: which succeeded Airwallex payments the sweep records, and which it hands to recordAirwallexUntied. A payment
 *  the site knows is left alone; one the site started (purpose in its metadata) is settled as its webhook would; any
 *  other (a payment link, the dashboard, a reader) is untied. */
export function sweepPlan(all: AwxIntent[], known: Record<string, unknown>): { settle: AwxIntent[]; untied: AwxIntent[] } {
  const fresh = all.filter((i) => String(i.status) === 'SUCCEEDED' && !known[i.id]);
  return { settle: fresh.filter((i) => !!i.metadata?.purpose), untied: fresh.filter((i) => !i.metadata?.purpose) };
}
