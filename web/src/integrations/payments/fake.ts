import type { DebitConsent, Intent, IntentCard, PaymentsAdapter, Refund } from './types';

// For local work and tests: a PaymentIntent ledger that behaves like a card processor for the paths the app uses (manual
// capture, cancel, off-session charges, idempotency keys). It lives on globalThis so the server actions of one server
// process see the same intents. The usual test card numbers decide the outcome when the browser "confirms" in the fake
// card form.
export const FAKE_CARDS: Record<string, { brand: string; funding: IntentCard['funding']; decline?: string }> = {
  '4242424242424242': { brand: 'visa', funding: 'credit' },
  '5555555555554444': { brand: 'mastercard', funding: 'credit' },
  '378282246310005': { brand: 'amex', funding: 'credit' },
  '4000056655665556': { brand: 'visa', funding: 'debit' },
  '5105105105105100': { brand: 'mastercard', funding: 'prepaid' },
  '4000000000000002': { brand: 'visa', funding: 'credit', decline: 'Your card was declined.' },
  '4000000000009995': { brand: 'visa', funding: 'credit', decline: 'Your card has insufficient funds.' }
};

interface Ledger { intents: Map<string, Intent>; keys: Map<string, string>; customers: Map<string, string>; auto: Set<string>; seq: number; refunds?: Map<string, Refund> }
const g = globalThis as unknown as { __ccFakePayments?: Ledger };
const ledger = (): Ledger => {
  const l = (g.__ccFakePayments ??= { intents: new Map(), keys: new Map(), customers: new Map(), auto: new Set(), seq: 0 });
  l.auto ??= new Set();
  return l;
};

function blank(amountCents: number, metadata: Record<string, string>, customerId: string | null): Intent {
  const l = ledger();
  const id = `pi_fake_${++l.seq}_${Math.random().toString(36).slice(2, 8)}`;
  return { id, status: 'requires_payment_method', amountCents, amountCapturableCents: 0, currency: 'cad', clientSecret: `${id}_secret_fake`,
    metadata, customerId, paymentMethodId: null, chargeId: null, card: null, lastError: null, methodType: null, bank: null, mandateId: null };
}

/** REQ-792: the owner's debit consents of the fake. Test accounts: institution 000, transit 11000: account ending 6789 verifies at
 *  once; 4000 stays pending; 0002 fails verification; a verified account ending 9995 is returned for insufficient funds. */
const consents = (): Map<string, DebitConsent & { account: string }> => ((g as unknown as { __ccFakeConsents?: Map<string, DebitConsent & { account: string }> }).__ccFakeConsents ??= new Map());

export interface FakePayments extends PaymentsAdapter {
  /** What the processor's card frame does in the browser: confirms the intent with a card. */
  confirm(id: string, card: { number: string; name: string; expMonth: number; expYear: number }): Promise<Intent>;
  intents(): Intent[];
  /** A payment taken outside the site (a dashboard charge or a payment link), as Link a payment reads it. One this process
   *  never saw: a test names its outcome in the id (int_test_<amount>_<last4>_<succeeded|hold>). */
  lookup(id: string): Promise<Intent>;
}

export function fakePayments(): FakePayments {
  const once = (key: string, make: () => Intent): Intent => {
    const l = ledger();
    const hit = l.keys.get(key);
    if (hit) return { ...l.intents.get(hit)! };
    const i = make();
    l.intents.set(i.id, i);
    l.keys.set(key, i.id);
    return { ...i };
  };
  const get = (id: string) => {
    const i = ledger().intents.get(id);
    if (!i) throw new Error(`No such payment_intent: '${id}'`);
    return i;
  };
  return {
    name: 'fake',
    async createCustomer(r) {
      const l = ledger();
      const id = l.customers.get(r.idempotencyKey) ?? `cus_fake_${(r.renterId ?? r.ownerId ?? 'x').slice(0, 8)}`;
      l.customers.set(r.idempotencyKey, id);
      return { id };
    },
    async createBookingIntent(r) {
      return once(r.idempotencyKey, () => blank(r.amountCents,
        { booking_id: r.bookingId, booking_number: r.bookingNumber, offer_version: String(r.offerVersion), purpose: 'booking_total' }, r.customerId));
    },
    async createAddonIntent(r) {
      const i = once(r.idempotencyKey, () => blank(r.amountCents, { booking_id: r.bookingId, booking_number: r.bookingNumber, purpose: 'addon_unpaid' }, r.customerId));
      ledger().auto.add(i.id);
      return i;
    },
    async createGiftIntent(r) {
      const i = once(r.idempotencyKey, () => blank(r.amountCents, { gift_card_id: r.giftCardId, purpose: 'gift_card' }, r.customerId));
      ledger().auto.add(i.id);
      return i;
    },
    async createInvoiceIntent(r) {
      const i = once(r.idempotencyKey, () => {
        const x = blank(r.amountCents, { owner_invoice_id: r.invoiceId, invoice_number: r.invoiceNumber, owner_id: r.ownerId, purpose: 'owner_invoice' }, r.customerId);
        x.methodType = 'card';
        return x;
      });
      ledger().auto.add(i.id);
      return i;
    },
    async retrieveIntent(id) { return { ...get(id) }; },
    async lookup(id) {
      const hit = [...ledger().intents.values()].find((i) => i.id === id || i.chargeId === id);
      if (hit) return { ...hit };
      const m = /^int_test_(\d+)_(\d{4})_(succeeded|hold)(?:_[a-z0-9]+)?$/.exec(id);
      if (!m) throw new Error(`No such payment: '${id}'`);
      const cents = Number(m[1]);
      return { id, status: m[3] === 'hold' ? 'requires_capture' : 'succeeded', amountCents: cents, amountCapturableCents: m[3] === 'hold' ? cents : 0, currency: 'cad',
        clientSecret: null, metadata: {}, customerId: null, paymentMethodId: null, chargeId: null, lastError: null, methodType: 'card', bank: null, mandateId: null, captureBefore: null,
        card: { brand: 'visa', last4: m[2]!, expMonth: 12, expYear: 2030, funding: 'credit', name: null, fingerprint: `fp_00${m[2]!}`, country: 'CA' } };
    },
    async confirm(id, c) {
      const i = get(id);
      if (i.status !== 'requires_payment_method' && i.status !== 'requires_confirmation') return { ...i };
      const number = c.number.replace(/\D/g, '');
      const known = FAKE_CARDS[number];
      if (!known) { i.lastError = 'Your card number is incorrect.'; return { ...i }; }
      if (known.decline) { i.lastError = known.decline; i.status = 'requires_payment_method'; return { ...i }; }
      i.card = { brand: known.brand, last4: number.slice(-4), expMonth: c.expMonth, expYear: c.expYear, funding: known.funding, name: c.name || null, fingerprint: `fp_${number.slice(-6)}`, country: 'US' };
      i.paymentMethodId = `pm_fake_${i.id.slice(8)}`;
      i.chargeId = `ch_fake_${i.id.slice(8)}`;
      i.lastError = null;
      i.methodType = 'card';
      if (ledger().auto.has(i.id)) { i.status = 'succeeded'; return { ...i }; }
      i.status = 'requires_capture';
      i.amountCapturableCents = i.amountCents;
      return { ...i };
    },
    async createStaffIntent(r) {
      const i = once(r.idempotencyKey, () => blank(r.amountCents, r.metadata, r.customerId));
      if (r.capture === 'automatic') ledger().auto.add(i.id);
      return i;
    },
    async standardHold(id) { return { ...get(id) }; },
    async createCardSetup(r) {
      const i = once(r.idempotencyKey, () => { const x = blank(0, { ...r.metadata, fake_setup: 'true' }, r.customerId); x.id = x.id.replace('pi_', 'seti_'); x.clientSecret = `${x.id}_secret_fake`; return x; });
      ledger().auto.add(i.id);
      return i;
    },
    async retrieveCardSetup(id) { return { ...get(id) }; },
    async captureIntent(id, _key, amountCents) {
      const i = get(id);
      if (i.status === 'requires_capture') { i.status = 'succeeded'; i.amountCapturableCents = 0; if (amountCents !== undefined) i.amountCents = amountCents; }
      else if (i.status !== 'succeeded') throw new Error(`This PaymentIntent could not be captured because it has a status of ${i.status}.`);
      return { ...i };
    },
    async cancelIntent(id) {
      const i = get(id);
      if (i.status === 'succeeded') throw new Error('You cannot cancel this PaymentIntent because it has a status of succeeded.');
      i.status = 'canceled'; i.amountCapturableCents = 0;
      return { ...i };
    },
    async chargeOffSession(r) {
      return once(r.idempotencyKey, () => {
        const i = blank(r.amountCents, r.metadata, r.customerId);
        i.paymentMethodId = r.paymentMethodId; i.chargeId = `ch_fake_${i.id.slice(8)}`; i.status = 'succeeded';
        // a saved card named "decline" is refused off-session; a hold (manual capture) waits for its capture
        if (/decline/.test(r.paymentMethodId)) { i.status = 'requires_payment_method'; i.chargeId = null; i.lastError = 'Your card was declined.'; }
        else if (r.capture === 'manual') { i.status = 'requires_capture'; i.amountCapturableCents = i.amountCents; }
        return i;
      });
    },
    async findOffSession(r) { const id = ledger().keys.get(r.idempotencyKey); return id ? { ...get(id) } : null; },
    async refund(r) {
      // a refund of a known intent checks the amount; an intent this process never saw (seeded data) is accepted
      const l = ledger();
      l.refunds ??= new Map();
      const hit = l.refunds.get(r.idempotencyKey);
      if (hit) return { ...hit };
      const i = r.paymentIntentId ? l.intents.get(r.paymentIntentId) : undefined;
      if (i && i.status !== 'succeeded') throw new Error(`This PaymentIntent cannot be refunded because it has a status of ${i.status}.`);
      if (i && r.amountCents > i.amountCents) throw new Error('Refund amount is greater than the charge.');
      const out: Refund = { id: `re_fake_${++l.seq}_${Math.random().toString(36).slice(2, 8)}`, status: 'succeeded', amountCents: r.amountCents, failureReason: null };
      l.refunds.set(r.idempotencyKey, out);
      return { ...out };
    },
    async createDebitConsent(r) {
      const l = ledger();
      const id = `cst_fake_${r.idempotencyKey.replace(/[^a-z0-9]/gi, '').slice(-16)}`;
      const hit = consents().get(id);
      if (hit) return { ...hit };
      const last4 = r.account.replace(/\D/g, '').slice(-4);
      if (!/^\d{3}$/.test(r.institution) || !/^\d{5}$/.test(r.transit) || !/^\d{7,12}$/.test(r.account)) {
        return { id, customerId: r.customerId, status: 'failed', bank: null, next: null, lastError: 'Check the institution, transit and account numbers.' };
      }
      void l;
      const c = { id, customerId: r.customerId, bank: { name: 'Test Bank', last4 }, account: r.account,
        status: last4 === '0002' ? 'failed' as const : last4 === '4000' ? 'pending' as const : 'verified' as const,
        next: last4 === '4000' ? 'Test mode: two small deposits are on their way.' : null, lastError: last4 === '0002' ? 'The bank account could not be verified.' : null };
      consents().set(id, c);
      return { ...c };
    },
    async retrieveDebitConsent(id) {
      const c = consents().get(id);
      if (!c) throw new Error(`No such payment_consent: '${id}'`);
      return { ...c };
    },
    async chargeDebit(r) {
      return once(r.idempotencyKey, () => {
        const i = blank(r.amountCents, r.metadata, r.customerId);
        const c = consents().get(r.consentId);
        i.paymentMethodId = r.consentId; i.mandateId = r.consentId; i.methodType = 'eft_debit'; i.clientSecret = null;
        i.bank = c ? { name: c.bank?.name ?? null, last4: c.bank?.last4 ?? '' } : null;
        if (c?.account.endsWith('9995')) { i.status = 'requires_payment_method'; i.lastError = 'Insufficient funds'; i.lastErrorCode = 'insufficient_funds'; }
        else { i.status = 'processing'; i.chargeId = `att_fake_${i.id.slice(8)}`; }
        return i;
      });
    },
    intents: () => [...ledger().intents.values()]
  };
}
