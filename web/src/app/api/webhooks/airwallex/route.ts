import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { airwallexOnly } from '@/integrations/payments';
import { verifyAirwallexWebhook } from '@/integrations/payments/airwallex-api';
import { airwallexStep } from '@/server/airwallex-events';
import { recordAirwallexUntied } from '@/server/airwallex-untied';
import { settleIntentEvent } from '@/server/intent-events';
import { runMoneyAction } from '@/server/deposit-guard';
import { settleDebitConsent } from '@/server/owner/debit';

// REQ-741: Airwallex's webhook (Airwallex > Settings > Developer > Webhooks, notification URL
// https://carmacars.ca/api/webhooks/airwallex; docs/ops/airwallex-setup.md). The signature is checked on the raw body
// (x-timestamp and x-signature, HMAC-SHA256 with the URL's secret), the event id is claimed in webhook_events first so a
// retry returns the first result, then the step airwallex-events.ts names runs: a payment is read again from Airwallex and
// settled through the same steps as Stripe's webhook; refunds and disputes are recorded by the database once each; a
// payment no booking started (an Airwallex payment link) is recorded on its booking or put in front of Finance.
// 200 only once the event is stored; a failure answers 500 so Airwallex retries.
export const dynamic = 'force-dynamic';

const SR = { role: 'service_role' as const };

export async function POST(req: Request): Promise<Response> {
  const a = await airwallexOnly();
  const secret = env().AIRWALLEX_WEBHOOK_SECRET ?? '';
  if (!a || !secret) return Response.json({ error: 'Airwallex is not connected' }, { status: 503 });
  const raw = await req.text();
  let event;
  try { event = await verifyAirwallexWebhook(raw, { timestamp: req.headers.get('x-timestamp'), signature: req.headers.get('x-signature') }, secret); }
  catch { return Response.json({ error: 'invalid signature' }, { status: 400 }); }
  const obj = event.data.object;
  const md = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, string>;
  const claim = (await rpc('server_webhook_event_claim', { p_provider: 'airwallex', p_event_id: event.id, p_event_type: event.name, p_booking: md.booking_id || undefined,
    p_summary: { object: event.name.split('.')[0] ?? null, id: typeof obj.id === 'string' ? obj.id : null } }, SR)) as unknown as { first: boolean; processed: boolean; result: unknown };
  if (!claim.first && claim.processed) return Response.json({ received: true, replay: true, result: claim.result });
  try {
    const step = airwallexStep(event.name, obj);
    let result: unknown = { ignored: event.name };
    if (step.do === 'intent') {
      // never the event body: the payment as Airwallex has it now
      const { intent: i, raw: x } = await a.lookup(step.intent);
      if (step.stripeType === 'payment_intent.canceled' && String(x.cancellation_reason ?? '').startsWith('Renewed:')) {
        // REQ-1309: our own renewal of a payment page past its hour is not a failed payment
        result = { noted: 'renewed' };
      } else if (i.metadata.purpose) {
        result = await settleIntentEvent(event.id, step.stripeType, { id: i.id, object: 'payment_intent', metadata: i.metadata });
        if (step.stripeType === 'payment_intent.requires_action' && i.metadata.purpose === 'staff_charge') result = await rpc('server_stripe_requires_action', { p: { intent_id: i.id, payment_id: i.metadata.payment_id ?? null } as never }, SR);
      } else if (step.stripeType === 'payment_intent.succeeded') {
        result = await recordAirwallexUntied(a, i, x.payment_link_id ?? null);
      }
    } else if (step.do === 'hold_lapsed') {
      // a deposit hold lapsed at the bank: recorded, and on a rental on the road or after it the deposit is charged to the
      // saved card (the database says so and gives the payment)
      const { intent: i } = await a.lookup(step.intent);
      if (i.status === 'requires_capture' || i.status === 'canceled') {
        const lapsed = (await rpc('server_deposit_hold_lapsed', { p_intent: step.intent }, SR)) as unknown as { next?: { payment_id?: string } | null };
        if (lapsed?.next?.payment_id) await runMoneyAction(lapsed.next.payment_id);
        result = lapsed;
      }
    } else if (step.do === 'refund') {
      result = await rpc('server_airwallex_refund_event' as never, { p: step.p } as never, SR);
    } else if (step.do === 'dispute') {
      result = await rpc('server_airwallex_dispute_event' as never, { p: step.p } as never, SR);
    } else if (step.do === 'consent') {
      result = await settleDebitConsent(step.consent);
    } else if (step.do === 'link_paid') {
      // payment_intent.succeeded of the same payment records it; this only notes the link
      result = { link_paid: step.link, intent: step.intent };
    }
    await rpc('server_webhook_event_finish', { p_provider: 'airwallex', p_event_id: event.id, p_result: result as never }, SR);
    return Response.json({ received: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await rpc('server_webhook_event_finish', { p_provider: 'airwallex', p_event_id: event.id, p_error: message }, SR).catch(() => undefined);
    return Response.json({ error: 'processing failed' }, { status: 500 });
  }
}
