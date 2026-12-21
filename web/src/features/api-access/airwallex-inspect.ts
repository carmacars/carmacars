// REQ-741: the connector's Airwallex reads, beside what the site recorded (beside the site's own records). Read only: nothing
// here charges, captures or refunds. Only a card's brand and last four digits are returned, never a token or a secret.
// Pure apart from the reads given to it (unit tested with a faked Airwallex: airwallex.test.ts).
import type { AwxBalance, AwxIntent, AwxList, AwxSettlement, AwxSettlementRecord } from '../../integrations/payments/airwallex-api.ts';
import { cents } from '../../integrations/payments/airwallex-api.ts';
import { cardOf, statusOf } from '../../integrations/payments/airwallex.ts';

export interface AirwallexKnown { [intent: string]: { booking_number: string | null; recorded: boolean; status: string } }

export interface AirwallexPaymentView {
  payment_intent: string; status: string; amount_cents: number; currency: string; when: string | null; card: string | null; wallet: string | null;
  purpose: string | null; booking_number: string | null; payment_link: string | null; recorded: boolean; untied: boolean;
  /** REQ-297: for an untied payment, the bookings it most likely belongs to (same saved card, or the cardholder's name and the amount owed) */
  likely_bookings?: Array<{ booking_number: string; why: string }>;
  /** REQ-297 (Dec 19): the payment link's title or reference, read from Airwallex for an untied payment */
  link_title?: string | null;
  /** REQ-297 (Dec 19): why no booking could be suggested, so every untied payment is attributed or listed with a reason */
  reason?: string;
}

/** REQ-297 (Dec 19): the full payment (the list leaves the card out) and its payment link, read for an untied payment only. */
export type AirwallexDetail = (intentId: string, linkId: string | null) => Promise<{ intent?: AwxIntent | null; link?: { title?: string; reference?: string } | null }>;

/** Why an untied payment has no likely booking: what there was to match on. */
export function untiedReason(card: { name: string | null; fingerprint: string | null } | null, linkTitle: string | null): string {
  const had = [card?.fingerprint ? 'its card' : null, card?.name ? `the cardholder "${card.name}"` : null, linkTitle ? `the link title "${linkTitle}"` : null].filter(Boolean);
  return had.length
    ? `No booking matches ${had.join(', ')} with this amount owed: find the renter by name or date in Bookings, then link it with airwallex_record_paid.`
    : 'Airwallex holds no card, cardholder name or link title for this payment: find who paid in the Airwallex dashboard (payment link page), then link it with airwallex_record_paid.';
}

export type AirwallexSuggest = (q: { fingerprint: string | null; card_name: string | null; amount_cents: number }) => Promise<Array<{ booking_number: string; why: string }>>;

const WANTED = new Set(['succeeded', 'requires_capture']);

/** airwallex_find_payments: the payments that succeeded or are held in the window (optionally one amount), newest first,
 *  each with whether the site recorded it. Every page of Airwallex's list is read (100 a page, 50 pages at most). */
export async function findAirwallexPayments(list: (q: { from_created_at: string; to_created_at: string; page_num: number; page_size: number }) => Promise<AwxList<AwxIntent>>,
  q: { from: Date; to: Date; amount_cents: number | null }, known: (ids: string[]) => Promise<AirwallexKnown>, suggest?: AirwallexSuggest, detail?: AirwallexDetail): Promise<{ count: number; payments: AirwallexPaymentView[]; untied: number; truncated: boolean }> {
  const all: AwxIntent[] = [];
  let page = 0;
  let more = true;
  while (more && page < 50) {
    const l = await list({ from_created_at: q.from.toISOString(), to_created_at: q.to.toISOString(), page_num: page, page_size: 100 });
    all.push(...l.items);
    more = l.has_more;
    page++;
  }
  const hits = all.filter((i) => WANTED.has(statusOf(i.status)) && (q.amount_cents === null || cents(i.amount) === q.amount_cents));
  const k = hits.length ? await known(hits.map((i) => i.id)) : {};
  const payments = hits.map((i): AirwallexPaymentView => {
    const c = cardOf(i);
    const hit = k[i.id];
    const pm = i.latest_payment_attempt?.payment_method;
    return { payment_intent: i.id, status: statusOf(i.status), amount_cents: cents(i.amount), currency: String(i.currency ?? 'CAD'), when: i.created_at ?? null,
      card: c ? `${c.brand} ${c.last4}` : null, wallet: pm?.applepay ? 'apple_pay' : pm?.googlepay ? 'google_pay' : null, purpose: i.metadata?.purpose ?? null,
      booking_number: hit?.booking_number ?? i.metadata?.booking_number ?? null, payment_link: i.payment_link_id ?? null, recorded: hit?.recorded ?? false, untied: !hit && !i.metadata?.booking_id };
  }).sort((a, b) => String(b.when ?? '').localeCompare(String(a.when ?? '')));
  if (suggest) {
    const byId = new Map(hits.map((i) => [i.id, i]));
    for (const p of payments.filter((x) => x.untied)) {
      let c = cardOf(byId.get(p.payment_intent)!);
      let title: string | null = null;
      if (detail) {
        const d = await detail(p.payment_intent, p.payment_link).catch(() => ({ intent: null, link: null }));
        if (!c && d.intent) { c = cardOf(d.intent); if (c) p.card = `${c.brand} ${c.last4}`; }
        title = (d.link?.title || d.link?.reference || '').trim() || null;
        p.link_title = title;
      }
      // the link's title often carries the renter's name when no cardholder name came with the payment
      p.likely_bookings = await suggest({ fingerprint: c?.fingerprint ?? null, card_name: c?.name ?? title, amount_cents: p.amount_cents }).catch(() => []);
      if (!p.likely_bookings.length) p.reason = untiedReason(c ? { name: c.name ?? null, fingerprint: c.fingerprint ?? null } : null, title);
    }
  }
  return { count: payments.length, payments, untied: payments.filter((p) => p.untied).length, truncated: more };
}

/** The wallet per currency in cents: available (can be sent now), pending (not yet usable) and the total. */
export function walletView(b: AwxBalance[]) {
  return b.map((x) => ({ currency: String(x.currency ?? '').toUpperCase(), available_cents: cents(x.available_amount), pending_cents: cents(x.pending_amount), reserved_cents: cents(x.reserved_amount), total_cents: cents(x.total_amount) }));
}
/** The CAD cents that can be sent now (null when the wallet has no CAD line). */
export const cadAvailableCents = (b: AwxBalance[]): number | null => { const c = b.find((x) => String(x.currency).toUpperCase() === 'CAD'); return c ? cents(c.available_amount) : null; };

/** REQ-1237: why the day's card attempts did not pay. Per open attempt: what Airwallex last saw (declined with its code, or
 *  nothing tried: the person left the form). Counts only, no card data. */
export function notPaidView(last: AwxIntent[]) {
  const out: Record<string, number> = {};
  for (const i of last.filter((x) => statusOf(x.status) === 'requires_payment_method')) {
    const a = i.latest_payment_attempt;
    const why = !a ? 'no card tried (left the form)' : `${String(a.status ?? 'FAILED').toLowerCase()}${a.failure_code ? `: ${a.failure_code}` : ''}`;
    out[why] = (out[why] ?? 0) + 1;
  }
  return out;
}

/** airwallex_account: whether the key works, the webhook secret is set, and the last day's payments. */
export function accountView(ok: boolean, error: string | null, env: string, webhook: boolean, last: AwxIntent[], disputes: number | null, settlements: AwxSettlement[], wallet: { balances: AwxBalance[] | null; error: string | null } = { balances: null, error: null }, issuing: { enabled: boolean; error: string | null } | null = null) {
  const by = (s: string) => last.filter((i) => statusOf(i.status) === s);
  const sum = (xs: AwxIntent[]) => xs.reduce((t, i) => t + cents(i.amount), 0);
  return {
    processor: 'airwallex', connected: ok, error, environment: env, webhook_secret_set: webhook,
    last_24_hours: { succeeded: by('succeeded').length, succeeded_cents: sum(by('succeeded')), held: by('requires_capture').length, held_cents: sum(by('requires_capture')),
      open_or_failed: by('requires_payment_method').length, cancelled: by('canceled').length },
    not_paid: notPaidView(last),
    issuing: issuing ? { ...issuing, note: issuing.enabled ? 'Airwallex Issuing answers: the staff expense cards can be issued.' : 'Airwallex Issuing does not answer: it is not enabled on the account or the key lacks the Issuing permission, so no staff card can be issued yet.' } : null,
    wallet: wallet.balances ? walletView(wallet.balances) : null,
    wallet_error: wallet.error,
    open_disputes: disputes,
    last_settlements: settlements.slice(0, 5).map((s) => ({ id: s.id, status: s.status ?? null, amount_cents: cents(s.amount), fee_cents: cents(s.fee), currency: s.currency ?? null, settled_at: s.settled_at ?? s.estimated_settled_at ?? null })),
    note: 'wallet is the live Airwallex balance per currency (available is what a payout can use now; pending is not yet usable); wallet_error says why it could not be read (the key needs Balances read). Airwallex settles card payments into the Airwallex wallet; airwallex_import_payouts brings each settlement into Payout reconciliation.'
  };
}

/** One settlement as Payout reconciliation records it: its items (charges, refunds, fees) keyed by the payment's id. */
export function payoutOf(s: AwxSettlement, records: AwxSettlementRecord[]) {
  const items = records.map((r, n) => {
    const type = String(r.transaction_type ?? '').toUpperCase();
    const kind = type.includes('REFUND') ? 'refund' : type.includes('DISPUTE') || type.includes('CHARGEBACK') ? 'dispute' : type.includes('FEE') ? 'fee' : 'charge';
    const gross = cents(r.gross_amount ?? r.net_amount ?? 0);
    return { ref: r.transaction_id || `${s.id}:${n}`, payment_ref: r.payment_intent_id ?? null, kind, amount_cents: kind === 'refund' || kind === 'dispute' ? -Math.abs(gross) : gross,
      fee_cents: Math.abs(cents(r.fees ?? 0)), occurred_at: r.payment_created_time ?? r.settled_at ?? null };
  });
  const day = String(s.settled_at ?? s.estimated_settled_at ?? s.created_at ?? '').slice(0, 10);
  return { ref: s.id, paid_on: day, amount_cents: cents(s.amount), items };
}

/** The database's plan for a payment no booking started (the database's untied plan, shared by every processor). */
export interface PlanAnswer { ok: boolean; as?: 'rental' | 'deposit' | 'rental_deposit'; rental_cents?: number; deposit_cents?: number; reason?: string; booking_number?: string }
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;
/** airwallex_record_preview's words for an untied payment (a payment link or a dashboard charge). */
export function untiedWillDo(id: string, amountCents: number, bookingNumber: string, plan: PlanAnswer): string {
  const what = plan.as === 'rental' ? 'the rental and fees' : plan.as === 'deposit' ? 'the deposit (kept as captured)'
    : `the rental and fees (${dollars(plan.rental_cents ?? 0)}) and the deposit (${dollars(plan.deposit_cents ?? 0)}, kept as captured)`;
  return `${id} (${dollars(amountCents)}) is untied: Airwallex has no booking on it (a payment link or a charge in the Airwallex dashboard). It will be linked to ${bookingNumber} as ${what}, `
    + 'recorded as a card payment taken outside the site (Link a payment taken outside the platform), audited. Nothing is charged, captured or refunded.';
}
