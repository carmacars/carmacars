// REQ-1129: Airwallex Issuing, the field staff expense cards. Called only from our server (server/staff-cards.ts), with the
// same sign-in as the card API (airwallex-api.ts airwallexHttp). Docs read Dec 13 2026 (airwallex.com/docs/api/issuing):
//   - POST /api/v1/issuing/cardholders/create {type INDIVIDUAL, email, individual {name, date_of_birth, address,
//     express_consent_obtained "yes"}}: answers 202 with cardholder_id and status PENDING, then READY (INCOMPLETE, DISABLED).
//   - POST /api/v1/issuing/cards/create {request_id, cardholder_id, created_by, form_factor VIRTUAL, is_personalized true,
//     program {purpose COMMERCIAL}, authorization_controls {allowed_transaction_count MULTIPLE, transaction_limits {currency,
//     limits [{amount, interval}]}}}: a virtual card is ACTIVE on creation (only a personalized card can go to Apple Pay).
//   - POST /api/v1/issuing/cards/{id}/update {card_status ACTIVE | INACTIVE | CLOSED, authorization_controls}: INACTIVE freezes the
//     card (blocks new transactions, Apple Pay included) and ACTIVE unfreezes it; CLOSED cannot be undone.
//   - GET /api/v1/issuing/transactions {card_id, from_created_at, to_created_at, page_num, page_size}.
// Amounts are dollars (major units) at Airwallex, cents here. The card number is never fetched or stored.
// UNVERIFIED until Issuing is enabled on the account (owner): the program object, the transaction status words.
import { airwallexHttp, type AirwallexCredentials } from './airwallex-api.ts';

export interface AwxHolderAnswer { cardholder_id: string; status: string }
export interface AwxIssuedCard { card_id: string; card_status: string; card_number?: string; authorization_controls?: { transaction_limits?: { limits?: Array<{ amount: number; interval: string }> } } }
export interface AwxCardTxn {
  transaction_id: string; card_id?: string; status?: string; transaction_type?: string; failure_reason?: string; billing_amount?: number; billing_currency?: string;
  transaction_amount?: number; transaction_currency?: string; transaction_date?: string; merchant?: { name?: string; city?: string; country?: string };
}
export interface HolderInput { email: string; first_name: string; last_name: string; date_of_birth: string; address: { line1: string; city: string; state?: string; postcode: string; country: string } }
export interface CardInput { request_id: string; cardholder_id: string; created_by: string; nick_name: string; limit_cents: number }

export interface AirwallexIssuingApi {
  createCardholder(h: HolderInput): Promise<AwxHolderAnswer>;
  cardholder(id: string): Promise<AwxHolderAnswer>;
  createCard(c: CardInput): Promise<AwxIssuedCard>;
  setCard(id: string, on: boolean, limitCents: number): Promise<AwxIssuedCard>;
  closeCard(id: string): Promise<AwxIssuedCard>;
  transactions(cardId: string, fromIso: string): Promise<AwxCardTxn[]>;
  /** REQ-1237: read one page of cards, to learn whether Issuing is on and the key may use it. Changes nothing. */
  probe(): Promise<{ cards_seen: number }>;
}

const dollars = (cents: number) => Math.round(cents) / 100;
const limits = (cents: number) => ({ currency: 'CAD', limits: [{ amount: dollars(cents), interval: 'PER_TRANSACTION' }, { amount: dollars(cents), interval: 'DAILY' }] });

const NOT_SPEND = /DECLIN|FAIL|REVERS|CANCEL|EXPIR|REJECT|REFUND/i;

/** One Airwallex purchase as the database wants it: counted only when it was approved, in CAD, and not a reversal. */
export function txnForDb(cardId: string, t: AwxCardTxn): Record<string, unknown> {
  const cad = (t.billing_currency ?? t.transaction_currency ?? 'CAD').toUpperCase();
  const amount = typeof t.billing_amount === 'number' ? t.billing_amount : t.transaction_amount;
  const words = `${t.status ?? ''} ${t.transaction_type ?? ''}`;
  return { card_id: cardId, txn_id: t.transaction_id, status: t.status ?? null, amount_cents: Math.round(Math.abs(Number(amount ?? 0)) * 100), currency: cad,
    merchant: t.merchant?.name ?? null, occurred_at: t.transaction_date ?? new Date().toISOString(), counts: !t.failure_reason && !NOT_SPEND.test(words) && Number(amount) > 0 };
}


export function airwallexIssuingApi(c: AirwallexCredentials, f: typeof fetch = fetch, now: () => number = Date.now): AirwallexIssuingApi {
  const { call, list } = airwallexHttp(c, f, now);
  const enc = encodeURIComponent;
  return {
    createCardholder: (h) => call('POST', '/api/v1/issuing/cardholders/create', {
      type: 'INDIVIDUAL', email: h.email,
      individual: { name: { first_name: h.first_name, last_name: h.last_name }, date_of_birth: h.date_of_birth, address: h.address, express_consent_obtained: 'yes' } }),
    cardholder: (id) => call('GET', `/api/v1/issuing/cardholders/${enc(id)}`),
    createCard: (i) => call('POST', '/api/v1/issuing/cards/create', {
      request_id: i.request_id, cardholder_id: i.cardholder_id, created_by: i.created_by, nick_name: i.nick_name, form_factor: 'VIRTUAL', is_personalized: true,
      program: { purpose: 'COMMERCIAL' }, authorization_controls: { allowed_transaction_count: 'MULTIPLE', transaction_limits: limits(i.limit_cents) } }),
    setCard: (id, on, limitCents) => call('POST', `/api/v1/issuing/cards/${enc(id)}/update`, {
      card_status: on ? 'ACTIVE' : 'INACTIVE', ...(on ? { authorization_controls: { transaction_limits: limits(limitCents) } } : {}) }),
    closeCard: (id) => call('POST', `/api/v1/issuing/cards/${enc(id)}/update`, { card_status: 'CLOSED' }),
    async probe() { return { cards_seen: list<unknown>(await call('GET', '/api/v1/issuing/cards', undefined, { page_num: 0, page_size: 1 })).items.length }; },
    async transactions(cardId, fromIso) {
      const out: AwxCardTxn[] = [];
      for (let page = 0; page < 10; page++) {
        const l = list<AwxCardTxn>(await call('GET', '/api/v1/issuing/transactions', undefined, { card_id: cardId, from_created_at: fromIso, page_num: page, page_size: 100 }));
        out.push(...l.items);
        if (l.items.length < 100) break;
      }
      return out;
    }
  };
}

/** A pretend Airwallex Issuing for local work and tests. A cardholder is READY when read the second time; a card is ACTIVE when
 *  created; a card whose holder's last name is "Refused" is refused. Tests add purchases with spend(). */
export function fakeIssuingApi(): AirwallexIssuingApi & { cards: Map<string, { status: string; limit_cents: number; holder: string }>; spend(cardId: string, t: Partial<AwxCardTxn>): void } {
  const holders = new Map<string, { reads: number; refused: boolean }>();
  const cards = new Map<string, { status: string; limit_cents: number; holder: string }>();
  const txns: AwxCardTxn[] = [];
  let n = 0;
  return {
    cards,
    spend(cardId, t) { txns.push({ transaction_id: `tx_fake_${++n}`, card_id: cardId, status: 'APPROVED', billing_amount: 10, billing_currency: 'CAD', transaction_date: new Date().toISOString(), merchant: { name: 'Fake Parts Ltd' }, ...t }); },
    async createCardholder(h) { const id = `ch_fake_${++n}`; holders.set(id, { reads: 0, refused: h.last_name === 'Refused' }); return { cardholder_id: id, status: 'PENDING' }; },
    async cardholder(id) { const h = holders.get(id); if (!h) throw Object.assign(new Error('not found'), { status: 404 }); h.reads += 1; return { cardholder_id: id, status: h.refused ? 'INCOMPLETE' : h.reads >= 2 ? 'READY' : 'PENDING' }; },
    async createCard(i) {
      if (cards.size > 0 && [...cards.values()].some((c) => c.holder === i.cardholder_id)) throw Object.assign(new Error('duplicate'), { status: 400, code: 'duplicate_request' });
      const id = `card_fake_${++n}`; cards.set(id, { status: 'ACTIVE', limit_cents: i.limit_cents, holder: i.cardholder_id });
      return { card_id: id, card_status: 'ACTIVE', card_number: '************4242' };
    },
    async setCard(id, on, limitCents) {
      const c = cards.get(id); if (!c) throw Object.assign(new Error('not found'), { status: 404 });
      if (c.status === 'CLOSED') throw Object.assign(new Error('closed'), { status: 400 });
      c.status = on ? 'ACTIVE' : 'INACTIVE'; if (on) c.limit_cents = limitCents;
      return { card_id: id, card_status: c.status };
    },
    async closeCard(id) { const c = cards.get(id); if (!c) throw Object.assign(new Error('not found'), { status: 404 }); c.status = 'CLOSED'; return { card_id: id, card_status: 'CLOSED' }; },
    async probe() { return { cards_seen: cards.size }; },
    async transactions(cardId) { return txns.filter((t) => t.card_id === cardId); }
  };
}
