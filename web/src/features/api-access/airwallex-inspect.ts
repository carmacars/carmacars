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
}

export type AirwallexSuggest = (q: { fingerprint: string | null; card_name: string | null; amount_cents: number }) => Promise<Array<{ booking_number: string; why: string }>>;

const WANTED = new Set(['succeeded', 'requires_capture']);

/** airwallex_find_payments: the payments that succeeded or are held in the window (optionally one amount), newest first,
 *  each with whether the site recorded it. Every page of Airwallex's list is read (100 a page, 50 pages at most). */
export async function findAirwallexPayments(list: (q: { from_created_at: string; to_created_at: string; page_num: number; page_size: number }) => Promise<AwxList<AwxIntent>>,
  q: { from: Date; to: Date; amount_cents: number | null }, known: (ids: string[]) => Promise<AirwallexKnown>, suggest?: AirwallexSuggest): Promise<{ count: number; payments: AirwallexPaymentView[]; untied: number; truncated: boolean }> {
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
      const c = cardOf(byId.get(p.payment_intent)!);
      p.likely_bookings = await suggest({ fingerprint: c?.fingerprint ?? null, card_name: c?.name ?? null, amount_cents: p.amount_cents }).catch(() => []);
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

/** airwallex_account: whether the key works, the webhook secret is set, and the last day's payments. */
export function accountView(ok: boolean, error: string | null, env: string, webhook: boolean, last: AwxIntent[], disputes: number | null, settlements: AwxSettlement[], wallet: { balances: AwxBalance[] | null; error: string | null } = { balances: null, error: null }) {
  const by = (s: string) => last.filter((i) => statusOf(i.status) === s);
  const sum = (xs: AwxIntent[]) => xs.reduce((t, i) => t + cents(i.amount), 0);
  return {
    processor: 'airwallex', connected: ok, error, environment: env, webhook_secret_set: webhook,
    last_24_hours: { succeeded: by('succeeded').length, succeeded_cents: sum(by('succeeded')), held: by('requires_capture').length, held_cents: sum(by('requires_capture')),
      open_or_failed: by('requires_payment_method').length, cancelled: by('canceled').length },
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
