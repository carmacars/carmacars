// REQ-741: what an Airwallex webhook event does on the site. Pure: the route (api/webhooks/airwallex) runs the step this
// names; the unit test checks the mapping. Payment events are never taken from the event body for money: the route reads
// the payment again from Airwallex and settles it through the same steps as Stripe's webhook (intent-events.ts).
//   payment_intent.requires_capture / succeeded / cancelled / payment_failed  -> settle (Stripe's event names)
//   payment_attempt.expired                                                   -> a deposit hold lapsed at the bank
//   refund.accepted / settled / failed                                        -> the refund settles or fails
//   payment_dispute.*                                                         -> the dispute is recorded and kept current
//   payment_link.paid                                                         -> the payment of an Airwallex payment link
type Obj = Record<string, unknown>;
const s = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const centsOf = (v: unknown): number | null => { const x = n(v); return x === null ? null : Math.round(x * 100); };

export type AirwallexStep =
  | { do: 'intent'; intent: string; stripeType: string }
  | { do: 'hold_lapsed'; intent: string }
  | { do: 'refund'; p: { refund_id: string | null; status: 'succeeded' | 'failed' | 'pending'; amount_cents: number | null; intent_id: string | null; site_refund_id: string | null; failure_reason: string | null } }
  | { do: 'dispute'; p: { dispute_id: string | null; status: string; amount_cents: number | null; reason: string | null; intent_id: string | null; evidence_due_at: string | null } }
  | { do: 'link_paid'; link: string; intent: string | null }
  | { do: 'ignore' };

const INTENT_TYPES: Record<string, string> = {
  'payment_intent.requires_capture': 'payment_intent.amount_capturable_updated',
  'payment_intent.succeeded': 'payment_intent.succeeded',
  'payment_intent.cancelled': 'payment_intent.canceled',
  'payment_intent.payment_failed': 'payment_intent.payment_failed',
  'payment_intent.requires_customer_action': 'payment_intent.requires_action'
};

/** Airwallex's dispute status in the words of the site's disputes table (open, evidence_submitted, won, lost). */
export function disputeStatus(status: string | null): 'open' | 'evidence_submitted' | 'won' | 'lost' {
  const x = String(status ?? '').toUpperCase();
  if (x === 'WON' || x === 'REVERSED') return 'won';
  if (x === 'LOST' || x === 'ACCEPTED' || x === 'EXPIRED') return 'lost';
  if (x === 'CHALLENGED' || x === 'PENDING_DECISION' || x === 'PENDING_CLOSURE') return 'evidence_submitted';
  return 'open';
}

export function airwallexStep(name: string, o: Obj): AirwallexStep {
  if (INTENT_TYPES[name] && s(o.id)) return { do: 'intent', intent: String(o.id), stripeType: INTENT_TYPES[name]! };
  if (name === 'payment_attempt.expired' && s(o.payment_intent_id)) return { do: 'hold_lapsed', intent: String(o.payment_intent_id) };
  if (name === 'refund.accepted' || name === 'refund.settled' || name === 'refund.failed') {
    const md = (o.metadata && typeof o.metadata === 'object' ? o.metadata : {}) as Record<string, string>;
    const fd = (o.failure_details && typeof o.failure_details === 'object' ? o.failure_details : {}) as Obj;
    return { do: 'refund', p: { refund_id: s(o.id), status: name === 'refund.failed' ? 'failed' : 'succeeded', amount_cents: centsOf(o.amount), intent_id: s(o.payment_intent_id),
      site_refund_id: md.refund_id ?? null, failure_reason: s(fd.message) } };
  }
  if (name.startsWith('payment_dispute.')) {
    const reason = (o.reason && typeof o.reason === 'object' ? o.reason : {}) as Obj;
    return { do: 'dispute', p: { dispute_id: s(o.id), status: disputeStatus(s(o.status) ?? name.slice('payment_dispute.'.length)), amount_cents: centsOf(o.amount),
      reason: s(reason.description) ?? s(reason.type), intent_id: s(o.payment_intent_id), evidence_due_at: s(o.due_at) } };
  }
  if (name === 'payment_link.paid' && s(o.id)) return { do: 'link_paid', link: String(o.id), intent: s(o.latest_successful_payment_intent_id) };
  return { do: 'ignore' };
}

/** The events the notification URL subscribes to (docs/ops/airwallex-setup.md lists the same). */
export const AIRWALLEX_EVENTS = [...Object.keys(INTENT_TYPES), 'payment_attempt.expired', 'refund.accepted', 'refund.settled', 'refund.failed',
  'payment_dispute.requires_response', 'payment_dispute.challenged', 'payment_dispute.accepted', 'payment_dispute.expired', 'payment_dispute.pending_closure',
  'payment_dispute.pending_decision', 'payment_dispute.won', 'payment_dispute.lost', 'payment_dispute.reversed', 'payment_link.paid'] as const;
