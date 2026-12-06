import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Intent } from '@/integrations/payments';
import type { AirwallexAdapter } from '@/integrations/payments/airwallex';

// REQ-741 and REQ-580: an Airwallex payment the site did not start (an Airwallex payment link, the dashboard). A link the
// connector made for a booking (airwallex_payment_link) carries the booking and the Admin who asked for it: its payment is
// recorded on that booking at once, as Link a Stripe payment does (the database checks the amount against what is open,
// that nothing else knows the payment, and audits it). Any other is put in front of Finance and the Admins as a To do to
// pair it (airwallex_record_paid). Nothing here charges, captures or refunds.
const SR = { role: 'service_role' as const };

export const verifiedOf = (i: Intent) => ({ intent_id: i.id, charge_id: i.chargeId, status: i.status, amount_cents: i.amountCents, capturable_cents: i.amountCapturableCents,
  currency: i.currency, last4: i.card?.last4 ?? null, brand: i.card?.brand ?? null, fingerprint: i.card?.fingerprint ?? null, capture_before: i.captureBefore ?? null });

export async function recordAirwallexUntied(a: AirwallexAdapter, i: Intent, linkId: string | null): Promise<unknown> {
  if (i.status !== 'succeeded') return { ignored: `untied payment ${i.status}` };
  let md: Record<string, string> = {};
  let title: string | null = null;
  if (linkId) {
    const link = await a.api.paymentLink(linkId).catch(() => null);
    md = { ...(link?.metadata ?? {}) };
    title = link?.title ?? link?.reference ?? null;
  }
  if (md.booking_id && md.created_by) {
    try {
      const out = await rpc('server_stripe_link_untied' as never, { p_by: md.created_by, p_booking: md.booking_id, p_verified: verifiedOf(i) } as never, SR);
      return { recorded: i.id, booking_number: md.booking_number ?? null, link: linkId, out };
    } catch (e) {
      const why = e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 300) : 'not recorded';
      return rpc('server_airwallex_untied' as never, { p: { intent_id: i.id, amount_cents: i.amountCents, link_id: linkId, title, booking_id: md.booking_id, why,
        card: i.card ? `${i.card.brand} ${i.card.last4}` : null } } as never, SR);
    }
  }
  return rpc('server_airwallex_untied' as never, { p: { intent_id: i.id, amount_cents: i.amountCents, link_id: linkId, title, booking_id: md.booking_id ?? null, why: null,
    card: i.card ? `${i.card.brand} ${i.card.last4}` : null } } as never, SR);
}
