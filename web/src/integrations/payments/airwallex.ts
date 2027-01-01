import type { DebitConsent, Intent, IntentCard, IntentStatus, PaymentsAdapter, Refund } from './types';
import { AirwallexError, cents, dollars, requestId, type AirwallexApi, type AwxAttempt, type AwxCard, type AwxConsent, type AwxIntent, type AwxRefund } from './airwallex-api.ts';
import { holdWindowDays } from './provider.ts';
import { dropInToken, type CaptureMode } from './airwallex-token.ts';
export { dropInToken, readDropInToken, type CaptureMode, type DropInToken } from './airwallex-token.ts';

// REQ-741: the Airwallex adapter, behind the PaymentsAdapter the old processors used (REQ-689 removed them), so every money flow of the site
// (the booking's pay step, pay links, the offer pay box, add-ons, gift cards, owner invoices by card, deposit holds,
// later charges to the saved card, refunds) runs on Airwallex with no change to the callers:
//   - Airwallex keeps real PaymentIntents (ids int_...), with our metadata (booking, purpose), so the settle code, the
//     webhook and the Money tab read Airwallex as they read the old processor. Statuses keep the PaymentIntent words.
//   - The card form is Airwallex's Drop-in element (lib/card-js.ts): card, Apple Pay and Google Pay in Airwallex's own
//     frames. The browser gets one token (clientSecret here) holding the intent id, its client secret and how it is
//     captured; the result is always read again from Airwallex on our server before anything is recorded.
//   - Holds: auto_capture false. A deposit hold asks for a pre_auth (Visa and Mastercard: up to 30 days for a vehicle
//     rental; any other card falls back to a 7-day hold), so captureBefore says when the hold lapses.
//   - The saved card is an Airwallex payment consent (cst_...), made when the renter pays (next_triggered_by merchant):
//     later charges and holds confirm a new intent with it (merchant initiated). Apple Pay and Google Pay may not give a
//     consent; then later charges go by pay link, as with no card on file.
//   - A client secret lasts 60 minutes and cannot be renewed (Airwallex): a payment page opened later gets a new intent.
// Pure apart from its API client (injected: unit tested with airwallex-fake.ts).

const DAY = 86_400_000;
const SECRET_LIFE_MS = 50 * 60_000; // Airwallex: 60 minutes from the intent's creation; 10 kept for the renter to type

const STATUS: Record<string, IntentStatus> = {
  REQUIRES_PAYMENT_METHOD: 'requires_payment_method', REQUIRES_CUSTOMER_ACTION: 'requires_action', REQUIRES_CAPTURE: 'requires_capture',
  PENDING: 'processing', PENDING_REVIEW: 'processing', SUCCEEDED: 'succeeded', CANCELLED: 'canceled'
};
export const statusOf = (s: string | undefined): IntentStatus => STATUS[String(s ?? '').toUpperCase()] ?? 'requires_payment_method';

const FAILURES: Record<string, string> = {
  authorization_failed: 'Your card was declined.', authentication_failed: 'Your bank did not confirm the payment.', fraud_rejected: 'The payment was refused by the risk check.',
  capture_failed: 'The payment could not be captured.', provider_unavailable: 'The card network did not answer. Try again in a moment.', system_unavailable: 'Airwallex did not answer. Try again in a moment.'
};

/** The card of the last attempt (a card, or the card behind Apple Pay or Google Pay): brand and last four only. */
export function cardOf(i: Pick<AwxIntent, 'latest_payment_attempt'>): IntentCard | null {
  const pm = i.latest_payment_attempt?.payment_method;
  const c: AwxCard | undefined = pm?.card ?? pm?.applepay?.tokenized_card ?? pm?.googlepay?.tokenized_card;
  if (!c || !/^\d{4}$/.test(String(c.last4 ?? ''))) return null;
  const kind = String(c.card_type ?? c.type ?? '').toLowerCase();
  return {
    brand: String(c.brand ?? 'card').toLowerCase(), last4: String(c.last4), expMonth: Number(c.expiry_month ?? 0) || 0, expYear: Number(c.expiry_year ?? 0) || 0,
    funding: kind === 'credit' || kind === 'debit' || kind === 'prepaid' ? kind : 'unknown', name: c.name ? String(c.name) : null,
    fingerprint: c.fingerprint ? `airwallex:${c.fingerprint}` : null, country: c.issuer_country_code ? String(c.issuer_country_code) : null
  };
}

/** REQ-358: the card statement shows the numbered company only, never an operating name (the insurers require it). */
export const DESCRIPTOR = '18122211 CANADA INC';

export const modeOf = (md: Record<string, string> | undefined): CaptureMode => (md?.capture === 'preauth' ? 'preauth' : md?.capture === 'manual' ? 'manual' : 'auto');

export function toIntent(i: AwxIntent, env: 'prod' | 'demo', now = Date.now()): Intent {
  const status = statusOf(i.status);
  const a = i.latest_payment_attempt;
  const md = { ...(i.metadata ?? {}) };
  const amount = cents(i.amount);
  // the 30-day pre_auth holds only on Visa and Mastercard; any other card is held the standard 7 days
  const brand = String(cardOf(i)?.brand ?? '').toLowerCase();
  const preauth = a?.payment_method_options?.card?.authorization_type === 'pre_auth' && (brand === 'visa' || brand === 'mastercard');
  const placed = Date.parse(String((a as { created_at?: string } | undefined)?.created_at ?? ''));
  const fresh = Date.parse(String(i.created_at ?? '')) > now - SECRET_LIFE_MS;
  const open = status === 'requires_payment_method' || status === 'requires_action';
  const eft = a?.payment_method?.type === 'eft_direct_debit' || (i.metadata?.purpose === 'owner_invoice' && !!i.metadata?.debit_attempt_id);
  return {
    id: i.id, status, amountCents: amount, amountCapturableCents: status === 'requires_capture' ? amount - cents(i.captured_amount) : 0, refundedCents: cents(i.latest_payment_attempt?.refunded_amount), currency: String(i.currency ?? 'CAD').toLowerCase(),
    // a client secret Airwallex no longer takes is none at all: the pages make a new intent (index: replaceStale)
    clientSecret: open && i.client_secret && (fresh || !i.created_at)
      ? dropInToken({ env, intent: i.id, secret: i.client_secret, currency: String(i.currency ?? 'CAD'), mode: modeOf(md), save: md.save_card === 'true', customer: i.customer_id ?? null,
        ...(i.created_at ? { left: Math.max(0, Date.parse(String(i.created_at)) + SECRET_LIFE_MS - now) } : {}) })
      : null,
    metadata: md, customerId: i.customer_id ?? null, paymentMethodId: i.payment_consent_id ?? a?.payment_consent_id ?? null, chargeId: a?.id ?? null, card: cardOf(i),
    lastError: open && a?.failure_code ? FAILURES[a.failure_code] ?? (eft ? 'The bank did not accept the debit.' : 'Your card was declined.') : null,
    lastErrorCode: a?.failure_code ?? null, methodType: eft ? 'eft_debit' : 'card',
    captureBefore: status === 'requires_capture' && Number.isFinite(placed) ? Math.floor((placed + holdWindowDays('airwallex', preauth) * DAY) / 1000) - 3600 : null,
    extendedAuth: preauth, bank: null, mandateId: null
  };
}

/** REQ-792: the owner's debit consent in the words of the site. */
export function consentOf(c: AwxConsent): DebitConsent {
  const st = String(c.status ?? '').toUpperCase();
  const failed = (!!c.failure_reason?.code || !!c.failure_reason?.message) && !c.next_action;
  const eft = c.payment_method?.eft_direct_debit;
  const last4 = String(eft?.last4 ?? eft?.account_number ?? '').replace(/\D/g, '').slice(-4);
  const n = c.next_action;
  return {
    id: c.id, customerId: c.customer_id ?? null,
    status: st === 'VERIFIED' ? 'verified' : st === 'DISABLED' ? 'disabled' : failed ? 'failed' : 'pending',
    bank: last4.length === 4 ? { name: eft?.bank_name ? String(eft.bank_name) : null, last4 } : null,
    next: n?.type === 'notify_micro_deposits'
      ? `Airwallex sent ${n.micro_deposit_count ?? 2} small deposits to your account${n.email ? ` and an email to ${n.email}` : ''} with a link to confirm the amounts. This takes 1 to 3 business days.`
      : null,
    lastError: failed ? c.failure_reason?.message ?? 'The bank account could not be verified.' : null
  };
}

export function refundOf(r: AwxRefund): Refund {
  const s = String(r.status).toUpperCase();
  return { id: r.id, status: s === 'ACCEPTED' || s === 'SETTLED' ? 'succeeded' : s === 'FAILED' ? 'failed' : 'pending', amountCents: cents(r.amount), failureReason: s === 'FAILED' ? r.failure_details?.message ?? 'Airwallex could not refund it' : null };
}

const orderId = (md: Record<string, string>, key: string) => (md.booking_number ? `${md.booking_number}-${md.purpose ?? 'pay'}` : `${md.purpose ?? 'pay'}-${key}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
const str = (md: Record<string, string>) => Object.fromEntries(Object.entries(md).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k.slice(0, 50), String(v).slice(0, 500)]));

export interface AirwallexAdapter extends PaymentsAdapter {
  readonly name: 'airwallex';
  readonly api: AirwallexApi;
  readonly env: 'prod' | 'demo';
  /** a payment made outside the site (an Airwallex payment link, the dashboard), read for the connector */
  lookup(id: string): Promise<{ intent: Intent; raw: AwxIntent }>;
}

/** REQ-812 (6130): the booking's facts for Airwallex's fraud checks and dispute defence (order, customer, additional_info). */
export interface AwxRisk { order?: Record<string, unknown>; customer?: Record<string, unknown>; additional_info?: Record<string, unknown> }
export interface AirwallexOptions { env?: 'prod' | 'demo'; now?: () => number; riskOf?: (bookingId: string) => Promise<AwxRisk | null>;
  /** REQ-1290: Airwallex refused to open a booking's payment (its pay page, or a link for the renter): the Admins and Finance are told at once */
  onRefused?: (bookingId: string, e: unknown) => Promise<void> }

/** the longest a payment waits for the booking's facts (REQ-812): a slow read sends the intent without them */
const RISK_WAIT_MS = 2000;

/** The risk parts an intent may carry: with a saved Airwallex customer, Airwallex wants no customer object (the docs). */
export function riskParts(risk: AwxRisk | null, customerId: string | null): Record<string, unknown> {
  if (!risk) return {};
  return { ...(risk.order ? { order: risk.order } : {}), ...(risk.additional_info ? { additional_info: risk.additional_info } : {}),
    ...(!customerId && risk.customer ? { customer: risk.customer } : {}) };
}

export function airwallexAdapter(api: AirwallexApi, o: AirwallexOptions = {}): AirwallexAdapter {
  const env = o.env ?? 'prod';
  const now = o.now ?? (() => Date.now());
  const view = (i: AwxIntent) => toIntent(i, env, now());

  /** a new intent (request_id: our key); one whose client secret is past its life gets a fresh one under a new key */
  async function create(key: string, amountCents: number, customerId: string | null, description: string, metadata: Record<string, string>, mode: CaptureMode, save: boolean, renew = true, payer: Record<string, unknown> | null = null): Promise<Intent> {
    const md = str({ ...metadata, processor: 'airwallex', capture: mode === 'auto' ? 'automatic' : mode, ...(save ? { save_card: 'true' } : {}) });
    // REQ-812: the booking's facts go with the intent; reading them never stops a payment
    const risk = md.booking_id && o.riskOf
      ? await Promise.race([o.riskOf(md.booking_id).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), RISK_WAIT_MS))]) : null;
    const facts: AwxRisk | null = payer && Object.keys(payer).length ? { ...(risk ?? {}), customer: payer } : risk;
    const body = (rid: string, withRisk = true) => ({ request_id: rid, amount: dollars(amountCents), currency: 'CAD', merchant_order_id: orderId(md, key), descriptor: DESCRIPTOR, metadata: { ...md, description: description.slice(0, 500) },
      ...(customerId ? { customer_id: customerId } : {}), ...(withRisk ? riskParts(facts, customerId) : {}) });
    const open = (x: AwxIntent) => ['requires_payment_method', 'requires_action'].includes(statusOf(x.status));
    // REQ-1271: a request_id Airwallex refused once stays used (400 duplicate_request ever after). The payment first made under it is
    // handed back when there is one (REQ-1293: a saved card's too, so a lost answer is asked again safely); with none, a payment page (renew) goes on under the next id. A saved-card charge never does.
    const duplicate = (e: unknown) => (e as { code?: string | null }).code === 'duplicate_request';
    // REQ-1309 (CC-10998): Airwallex gives the client secret when a payment is made or read by its id, never in its list. One found in
    // the list goes on without it otherwise, and the card form opens empty. A failed read stops nothing: the payment is then renewed.
    const withSecret = async (x: AwxIntent): Promise<AwxIntent> => (open(x) && !x.client_secret ? await api.intent(x.id).catch(() => x) : x);
    const made = async (rid: string) => {
      for (let n = 0; n < 2; n++) {
        const i = (await api.intents({ merchant_order_id: orderId(md, key), page_size: 100 })).items.find((x) => x.request_id === rid);
        if (i) return cents(i.amount) === amountCents ? withSecret(i) : null;
        // the same page opened twice at once: the other one's payment can take a moment to be listed
        if (!n) await new Promise((ok) => setTimeout(ok, 700));
      }
      return null;
    };
    const send = async (k: string, withRisk: boolean): Promise<AwxIntent> => {
      const rid = await requestId(k);
      try { return await api.createIntent(body(rid, withRisk)); } catch (e) {
        const first = duplicate(e) ? await made(rid) : null;
        if (first) return first;
        throw e;
      }
    };
    // a field Airwallex refuses in the risk data must not stop the payment: the same intent again without it (its own request_id)
    const createOnce = async (k: string) => {
      for (let n = 0; ; n++) {
        const kn = n ? `${k}:again:${n}` : k;
        try { return await send(kn, true); } catch (e) {
          let last = e;
          if (facts && (e as { status?: number }).status === 400) {
            try { return await send(`${kn}:plain`, false); } catch (e2) { last = e2; }
          }
          if (!renew || n >= 5 || !duplicate(last)) throw last;
        }
      }
    };
    // told at most 2 seconds: the renter's answer never waits for the alert. Never for a saved-card charge (renew false): its caller reports it
    const opened = (k: string) => createOnce(k).catch(async (e) => {
      if (renew && md.booking_id && o.onRefused) await Promise.race([o.onRefused(md.booking_id, e).catch(() => undefined), new Promise((ok) => setTimeout(ok, RISK_WAIT_MS))]);
      throw e;
    });
    const i = await withSecret(await opened(key));
    const old = (x: AwxIntent) => Date.parse(String(x.created_at ?? '')) <= now() - SECRET_LIFE_MS;
    // REQ-1309: finished with is past its life, without a secret to open its form, or already cancelled. Airwallex answers our key with the first intent for ever, so a
    // cancelled one (renewed on an earlier visit) handed back again was a page that could never be paid
    const dead = (x: AwxIntent) => statusOf(x.status) === 'canceled' || (open(x) && (old(x) || !x.client_secret));
    if (!renew || !dead(i)) return view(i);
    const retire = async (x: AwxIntent): Promise<AwxIntent | null> => {
      // cancelled first, so a page still open on it can never pay it as well as the new one
      try { await api.cancel(x.id, { request_id: await requestId(`cancel:renew:${x.id}`), cancellation_reason: 'Renewed: the payment window expired' }); return null; } catch {
        const again = await api.intent(x.id);
        // still good (only the calls before failed): it is the payment, never a second one beside it
        return dead(again) ? null : again;
      }
    };
    const paid = open(i) ? await retire(i) : null;
    if (paid) return view(paid);
    // a renewal made on an earlier visit: still open it is used again, paid it is never paid twice
    const slot = Math.floor(now() / (40 * 60_000));
    const keys = new Set(await Promise.all(Array.from({ length: 36 }, (_, n) => requestId(`${key}~${slot - n}`))));
    // a booking's payment renewed under another key before 7458 (server/portal/payment.ts, :after:) is the same payment: never two holds
    const sameBooking = (x: AwxIntent) => md.purpose === 'booking_total' && x.metadata?.purpose === md.purpose && x.metadata?.booking_id === md.booking_id && x.metadata?.offer_version === md.offer_version;
    const renewals = (await api.intents({ merchant_order_id: orderId(md, key), page_size: 100 })).items
      .filter((x) => x.id !== i.id && cents(x.amount) === amountCents && (x.metadata?.renews === i.id || keys.has(String(x.request_id ?? '')) || sameBooking(x)) && statusOf(x.status) !== 'canceled');
    const listed = renewals.find((x) => !open(x)) ?? renewals.find((x) => !old(x));
    const kept = listed && await withSecret(listed);
    if (kept && !dead(kept)) return view(kept);
    for (const x of renewals) { const late = await retire(x); if (late) return view(late); }
    md.renews = i.id;
    let fresh = await opened(`${key}~${slot}`);
    for (let n = 1; n <= 5 && dead(fresh = await withSecret(fresh)); n++) fresh = await opened(`${key}~${slot}:${n}`);
    // never an empty form: the page says it plainly, and it is on record
    if (dead(fresh)) throw new AirwallexError(502, 'no_client_secret', 'Airwallex gave no payment form to open');
    return view(fresh);
  }
  async function must(id: string): Promise<AwxIntent> {
    if (/^(pi|seti|ch)_/.test(id)) throw new Error(`${id} is a payment of the old card processor (closed): give money back by e-Transfer`);
    if (/^hc_/.test(id)) throw new Error(`${id} is not an Airwallex payment`);
    const i = await api.intent(id);
    // REQ-996 (CC-10850): a payment-link payment can come back with no card on the payment itself; its attempts carry it
    if (!cardOf(i) && /^(SUCCEEDED|REQUIRES_CAPTURE)$/i.test(String(i.status ?? ''))) {
      const paid = (await api.attempts(i.id).catch(() => ({ items: [] as AwxAttempt[] }))).items
        .find((a) => /^(SETTLED|PAID|CAPTURE_REQUESTED|AUTHORIZED|SUCCEEDED)$/i.test(String(a.status ?? '')) && cardOf({ latest_payment_attempt: a }));
      if (paid) return { ...i, latest_payment_attempt: { ...(i.latest_payment_attempt ?? {}), payment_method: paid.payment_method } };
    }
    return i;
  }

  const adapter: AirwallexAdapter = {
    name: 'airwallex', api, env,
    async createCustomer(r) {
      const merchantId = `CC${(r.renterId ?? r.ownerId ?? r.idempotencyKey).replace(/[^A-Za-z0-9]/g, '').slice(0, 40)}`;
      const found = await api.findCustomer(merchantId).catch(() => null);
      if (found) return { id: found.id };
      const [first, ...rest] = (r.name || '').trim().split(/\s+/);
      try {
        return { id: (await api.createCustomer({ request_id: await requestId(`customer:${merchantId}`), merchant_customer_id: merchantId, email: r.email || undefined, first_name: first || undefined, last_name: rest.join(' ') || undefined })).id };
      } catch (e) {
        const again = await api.findCustomer(merchantId).catch(() => null);
        if (again) return { id: again.id };
        throw e;
      }
    },
    async createInvoiceIntent(r) {
      return create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, { owner_invoice_id: r.invoiceId, invoice_number: r.invoiceNumber, owner_id: r.ownerId, purpose: 'owner_invoice' }, 'auto', false);
    },
    // the booking's payment: a hold captured once the database confirms the booking; the card becomes the Card on File
    createBookingIntent: (r) => create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description,
      { booking_id: r.bookingId, booking_number: r.bookingNumber, offer_version: String(r.offerVersion), purpose: 'booking_total' }, 'manual', true),
    createAddonIntent: (r) => create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, { booking_id: r.bookingId, booking_number: r.bookingNumber, purpose: 'addon_unpaid' }, 'auto', false),
    createGiftIntent: (r) => create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, { gift_card_id: r.giftCardId, purpose: 'gift_card' }, 'auto', false),
    createStaffIntent: (r) => create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, r.metadata,
      r.capture === 'manual' ? (r.extendedHold ? 'preauth' : 'manual') : 'auto', !!r.customerId, true, r.payer ?? null),
    async createCardSetup() { throw new Error('Saving a card without a payment is not available with Airwallex: the card is saved when the renter pays or a deposit hold is placed'); },
    async retrieveCardSetup(id) { return view(await must(id)); },
    async retrieveIntent(id) { return view(await must(id)); },
    // a deposit hold not confirmed yet asks for a standard 7-day hold instead of the pre_auth: the same intent, the box asks again
    async standardHold(id) {
      const i = await must(id);
      return view({ ...i, metadata: { ...(i.metadata ?? {}), capture: i.metadata?.capture === 'preauth' ? 'manual' : i.metadata?.capture ?? 'automatic' } });
    },
    async captureIntent(id, key, amountCents) {
      const i = await must(id);
      if (statusOf(i.status) === 'succeeded') return view(i);
      if (statusOf(i.status) !== 'requires_capture') throw new Error(`This payment could not be captured because it has a status of ${statusOf(i.status)}.`);
      const amount = Math.min(amountCents ?? cents(i.amount), cents(i.amount));
      return view(await api.capture(id, { request_id: await requestId(`capture:${key}`), amount: dollars(amount) }));
    },
    async cancelIntent(id, key, onlyOpen = false) {
      const i = await must(id);
      const s = statusOf(i.status);
      if (s === 'canceled') return view(i);
      if (s === 'succeeded' || (onlyOpen && (s === 'requires_capture' || s === 'processing'))) throw new Error(`You cannot cancel this payment because it has a status of ${s}.`);
      return view(await api.cancel(id, { request_id: await requestId(`cancel:${key}`), cancellation_reason: 'Released by CarmaCars' }));
    },
    // a later charge or hold on the saved card (the payment consent): merchant initiated, never the renter's input
    async chargeOffSession(r) {
      const mode: CaptureMode = (r.capture ?? 'automatic') === 'manual' ? (r.extendedHold ? 'preauth' : 'manual') : 'auto';
      // never renewed: a saved-card charge has no client secret, and a second intent could charge the card twice
      const i0 = await create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, r.metadata, mode, false, false);
      // a repeated call: the intent was confirmed the first time
      if (i0.status !== 'requires_payment_method') return i0;
      if (!r.paymentMethodId) return { ...i0, clientSecret: null, lastError: 'No card is saved for this renter: send a pay link', lastErrorCode: 'no_saved_card' };
      try {
        // the account answers in an API version before 2024-02-22: the saved card goes as payment_consent_reference (payment_consent_id
        // is ignored there and the card number is asked for: live Dec 23, every saved-card charge was refused)
        const i = await api.confirm(i0.id, { request_id: await requestId(`confirm:${r.idempotencyKey}`), payment_consent_reference: { id: r.paymentMethodId },
          payment_method_options: { card: { auto_capture: mode === 'auto', ...(mode === 'preauth' ? { authorization_type: 'pre_auth' } : {}) } } });
        return view(i);
      } catch (e) {
        // REQ-1517: too many requests, a conflict or the same request again say nothing about the money: only a plain refusal is a decline
        if (!(e instanceof AirwallexError) || e.status >= 500 || [408, 409, 429].includes(e.status) || /duplicate/.test(e.code ?? '')) throw e;
        return { ...i0, clientSecret: null, lastError: e.message || 'Your card was declined.', lastErrorCode: e.code };
      }
    },
    async findOffSession(r) {
      const list = await api.intents({ merchant_order_id: orderId(str(r.metadata), r.idempotencyKey), page_size: 100 });
      // the two ids create() asks under (with and without the risk data)
      const ids = [await requestId(r.idempotencyKey), await requestId(`${r.idempotencyKey}:plain`)];
      const mine = list.items.filter((x) => ids.includes(x.request_id ?? '')).map(view);
      if (!mine.length && list.has_more) throw new Error('The earlier payment could not be looked up');
      return mine.find((x) => x.status !== 'canceled') ?? mine[0] ?? null;
    },
    async refund(r) {
      const id = r.paymentIntentId;
      // REQ-1446: refused before anything was sent to Airwallex
      if (!id) throw Object.assign(new Error(r.chargeId ? `${r.chargeId} is not an Airwallex payment: refund it where it was taken` : 'No payment to refund'), { refused: true });
      const i = await must(id);
      if (statusOf(i.status) !== 'succeeded') throw Object.assign(new Error(`This payment cannot be refunded because it has a status of ${statusOf(i.status)}.`), { refused: true });
      const left = cents(i.captured_amount ?? i.amount) - cents(i.latest_payment_attempt?.refunded_amount);
      if (r.amountCents > left) throw new Error('Refund amount is greater than the charge.');
      return refundOf(await api.refund({ request_id: await requestId(`refund:${r.idempotencyKey}`), payment_intent_id: id, amount: dollars(r.amountCents),
        reason: (r.metadata.reason ?? 'CarmaCars refund').slice(0, 128), metadata: str(r.metadata) }));
    },
    // REQ-792: the owner's pre-authorized debit. One consent per set-up (merchant initiated, unscheduled: the amount changes with
    // the fees), verified by small deposits. The account numbers go to Airwallex in this one call.
    async createDebitConsent(r) {
      const c = await api.createConsent({ request_id: await requestId(`consent:${r.idempotencyKey}`), customer_id: r.customerId, next_triggered_by: 'merchant',
        merchant_trigger_reason: 'unscheduled', metadata: { owner_id: r.ownerId, purpose: 'owner_debit_setup' } });
      const v = await api.verifyConsent(c.id, { request_id: await requestId(`verify:${r.idempotencyKey}`),
        payment_method: { type: 'eft_direct_debit', eft_direct_debit: { account_number: r.account, institution_number: r.institution, transit_number: r.transit,
          owner_name: r.accountHolder, owner_email: r.ownerEmail, business_account: r.business, mandate_version: '1.0' } },
        descriptor: 'CARMACARS', return_url: r.returnUrl, verification_options: { eft_direct_debit: { method: 'micro_deposit' } } });
      const consent = consentOf({ ...c, ...v, customer_id: v.customer_id ?? c.customer_id ?? r.customerId });
      // REQ-1152: an accepted set-up whose answer leaves the bank account out is still a set-up: its last 4 digits are the ones just sent
      return { ...consent, bank: consent.bank ?? { name: null, last4: r.account.slice(-4) } };
    },
    async retrieveDebitConsent(id) { return consentOf(await api.consent(id)); },
    // a debit: one intent per attempt (its key), confirmed with the consent. Never renewed: a second intent could debit twice.
    async chargeDebit(r) {
      const i0 = await create(r.idempotencyKey, r.amountCents, r.customerId, r.description, { ...r.metadata, purpose: r.metadata.purpose ?? 'owner_invoice' }, 'auto', false, false);
      if (i0.status !== 'requires_payment_method') return i0;
      // every refusal is thrown: the job decides which are final (permanentRefusal); a key or request problem is ours, never the owner's failed debit
      return view(await api.confirm(i0.id, { request_id: await requestId(`confirm:${r.idempotencyKey}`), payment_consent_reference: { id: r.consentId } }));
    },
    async lookup(id) { const raw = await must(id); return { intent: view(raw), raw }; }
  };
  return adapter;
}
