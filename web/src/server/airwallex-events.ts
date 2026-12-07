// REQ-741: what an Airwallex webhook event does on the site. Pure: the route (api/webhooks/airwallex) runs the step this
// names; the unit test checks the mapping. Payment events are never taken from the event body for money: the route reads
// the payment again from Airwallex and settles it through the same steps as Stripe's webhook (intent-events.ts).
// Names are the ones the Airwallex dashboard offers (Developer > Webhooks, API version 2021-02-28, checked Dec 6 2026);
// the older names in the API reference are kept so either spelling works.
//   payment_intent.capture_required / succeeded / cancelled / payment_failed / customer_action_required -> settle
//   payment_attempt.expired                                                   -> a deposit hold lapsed at the bank
//   refund.succeeded / failed (received and processing wait for these)       -> the refund settles or fails
//   dispute.* (object: dispute_id, dispute_amount, status, stage)             -> the dispute is recorded and kept current
//   payment_link.paid                                                         -> the payment of an Airwallex payment link
//   payment_consent.verified / verification_failed / disabled                 -> the owner's pre-authorized debit (REQ-792)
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
  | { do: 'consent'; consent: string }
  | { do: 'ignore' };

const INTENT_TYPES: Record<string, string> = {
  'payment_intent.requires_capture': 'payment_intent.amount_capturable_updated',
  'payment_intent.succeeded': 'payment_intent.succeeded',
  'payment_intent.cancelled': 'payment_intent.canceled',
  'payment_intent.payment_failed': 'payment_intent.payment_failed',
  'payment_intent.requires_customer_action': 'payment_intent.requires_action',
  'payment_intent.capture_required': 'payment_intent.amount_capturable_updated',
  'payment_intent.customer_action_required': 'payment_intent.requires_action'
};

/** dispute.<event> in the words of the disputes table; the event name says the outcome more surely than the status. */
const DISPUTE_BY_EVENT: Record<string, 'open' | 'evidence_submitted' | 'won' | 'lost'> = {
  won: 'won', dispute_reversed: 'won', lost: 'lost', accepted: 'lost', pre_chargeback_accepted: 'lost',
  dispute_responded_by_merchant: 'evidence_submitted', rfi_responded_by_merchant: 'evidence_submitted'
};

/** Airwallex's dispute status in the words of the site's disputes table (open, evidence_submitted, won, lost). */
export function disputeStatus(status: string | null): 'open' | 'evidence_submitted' | 'won' | 'lost' {
  const x = String(status ?? '').toUpperCase();
  if (x === 'WON' || x === 'REVERSED') return 'won';
  if (x === 'LOST' || x === 'ACCEPTED' || x === 'EXPIRED') return 'lost';
  if (x === 'CHALLENGED' || x === 'RESPONDED' || x === 'PENDING_DECISION' || x === 'PENDING_CLOSURE') return 'evidence_submitted';
  return 'open';
}

export function airwallexStep(name: string, o: Obj): AirwallexStep {
  if (INTENT_TYPES[name] && s(o.id)) return { do: 'intent', intent: String(o.id), stripeType: INTENT_TYPES[name]! };
  if (name === 'payment_attempt.expired' && s(o.payment_intent_id)) return { do: 'hold_lapsed', intent: String(o.payment_intent_id) };
  if (name === 'refund.accepted' || name === 'refund.settled' || name === 'refund.succeeded' || name === 'refund.failed') {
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
  if (name.startsWith('dispute.')) {
    const ev = name.slice('dispute.'.length);
    return { do: 'dispute', p: { dispute_id: s(o.dispute_id) ?? s(o.id), status: DISPUTE_BY_EVENT[ev] ?? disputeStatus(s(o.status)), amount_cents: centsOf(o.dispute_amount ?? o.amount),
      reason: s(o.dispute_reason_type) ?? s(o.dispute_original_reason_code), intent_id: s(o.payment_intent_id), evidence_due_at: s(o.due_at) ?? s(o.respond_by) } };
  }
  // REQ-792: the owner's debit consent was verified, failed its verification or was disabled: the consent is read again
  if (/^payment_consent\.(verified|verification_failed|disabled)$/.test(name) && s(o.id)) return { do: 'consent', consent: String(o.id) };
  if (name === 'payment_link.paid' && s(o.id)) return { do: 'link_paid', link: String(o.id), intent: s(o.latest_successful_payment_intent_id) };
  return { do: 'ignore' };
}

/** The events the notification URL subscribes to (docs/ops/airwallex-setup.md lists the same). */
export const AIRWALLEX_EVENTS = ['payment_intent.capture_required', 'payment_intent.succeeded', 'payment_intent.cancelled', 'payment_intent.payment_failed',
  'payment_intent.customer_action_required', 'payment_attempt.expired', 'refund.received', 'refund.processing', 'refund.succeeded', 'refund.failed',
  'dispute.accepted', 'dispute.dispute_received_by_merchant', 'dispute.dispute_responded_by_merchant', 'dispute.dispute_reversed', 'dispute.lost',
  'dispute.pre_chargeback_accepted', 'dispute.pre_chargeback_received_by_merchant', 'dispute.rfi_received_by_merchant', 'dispute.rfi_responded_by_merchant',
  'dispute.won', 'dispute.pre_arbitration_received_by_merchant', 'dispute.arbitration_escalate_received_by_merchant', 'payment_link.paid',
  'payment_consent.verified', 'payment_consent.verification_failed', 'payment_consent.disabled'] as const;
