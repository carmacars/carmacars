// REQ-793: Airwallex Payouts, called only from our server (the payouts job, server/airwallex-payouts.ts). The same sign-in
// as the card API (airwallex-api.ts airwallexHttp). Docs read Dec 6 and Dec 23 2026:
//   - POST /api/v1/beneficiaries/create {beneficiary, nickname, transfer_methods}: the answer's id is the beneficiary.
//     Canada, Local EFT: bank_details account_currency CAD, account_name, account_number (7 to 21 digits),
//     account_routing_type1 institution_number (3 digits), account_routing_type2 transit_number (5 digits),
//     bank_country_code CA, local_clearing_system EFT (payouts/payout-network/bank-accounts/canada).
//   - POST /api/v1/transfers/create {request_id, beneficiary_id, transfer_amount, transfer_currency, source_currency,
//     transfer_method LOCAL, reason, reference}: a request_id used in the last 7 days is refused as a duplicate, so a retry
//     never moves money twice. Fees are added on top by default: the payee gets transfer_amount.
//   - GET /api/v1/transfers/{id}; GET /api/v1/transfers?request_id= (what a request made, when its answer was lost).
//   - Statuses: IN_APPROVAL, APPROVAL_RECALLED, APPROVAL_REJECTED, APPROVAL_BLOCKED, SCHEDULED, OVERDUE, PROCESSING, SENT,
//     PAID (can still turn FAILED), FAILED, CANCELLED (payouts/transfers/create-a-transfer/transfer-statuses).
import { airwallexHttp, type AirwallexCredentials, type AwxBalance } from './airwallex-api.ts';

export interface AwxTransfer { id: string; request_id?: string; status: string; reference?: string; transfer_amount?: number | string; transfer_currency?: string; failure?: { code?: string; message?: string }; created_at?: string }

export interface AirwallexPayoutsApi {
  createBeneficiary(body: Record<string, unknown>): Promise<{ id: string }>;
  createTransfer(body: Record<string, unknown>): Promise<AwxTransfer>;
  transfer(id: string): Promise<AwxTransfer>;
  transferByRequest(requestId: string): Promise<AwxTransfer | null>;
  /** The wallet per currency; rejects when the key lacks the Balances read permission */
  balances(): Promise<AwxBalance[]>;
}

/** REQ-1284 (Dec 23 live): the version these requests are written for, sent with each one (Airwallex: "Omitting the header falls
 *  back to your account's default version"). The account's default is an old one, so Airwallex refused the documented fields one
 *  at a time from Dec 19 on: transfer_methods, bank_name, country_code, then institution_number. */
export const PAYOUTS_API_VERSION = '2026-08-21';

export function airwallexPayoutsApi(c: AirwallexCredentials, f: typeof fetch = fetch, now: () => number = Date.now): AirwallexPayoutsApi {
  const { call } = airwallexHttp(c, f, now, PAYOUTS_API_VERSION);
  return {
    createBeneficiary: (body) => call('POST', '/api/v1/beneficiaries/create', body),
    createTransfer: (body) => call('POST', '/api/v1/transfers/create', body),
    balances: async () => { const b = await call<unknown>('GET', '/api/v1/balances/current'); return Array.isArray(b) ? (b as AwxBalance[]) : []; },
    transfer: (id) => call('GET', `/api/v1/transfers/${encodeURIComponent(id)}`),
    async transferByRequest(requestId) {
      const b = (await call<{ items?: AwxTransfer[] }>('GET', '/api/v1/transfers', undefined, { request_id: requestId })) ?? {};
      return (Array.isArray(b.items) ? b.items : []).find((t) => t.request_id === requestId) ?? null;
    }
  };
}

/** A pretend Airwallex for local work and tests: a transfer is PROCESSING when made and PAID the next time it is read. An
 *  account number ending 0000 is refused when the beneficiary is made, 1111 fails after it is sent. */
export function fakePayoutsApi(): AirwallexPayoutsApi & { transfers: Map<string, AwxTransfer & { reads: number; beneficiary_id: string }> } {
  const transfers = new Map<string, AwxTransfer & { reads: number; beneficiary_id: string }>();
  const accounts = new Map<string, string>();
  let n = 0;
  return {
    transfers,
    async createBeneficiary(body) {
      const acct = String(((body.beneficiary as Record<string, unknown>)?.bank_details as Record<string, unknown>)?.account_number ?? '');
      if (acct.endsWith('0000')) throw Object.assign(new Error('account_number is invalid'), { status: 400, code: 'validation_failed' });
      const id = `ben_fake_${++n}`;
      accounts.set(id, acct);
      return { id };
    },
    async createTransfer(body) {
      const rid = String(body.request_id);
      if ([...transfers.values()].some((t) => t.request_id === rid)) throw Object.assign(new Error('request_id_duplicate'), { status: 400, code: 'request_id_duplicate' });
      const t = { id: `tr_fake_${++n}`, request_id: rid, status: 'PROCESSING', reference: String(body.reference), transfer_amount: Number(body.transfer_amount), transfer_currency: 'CAD', reads: 0, beneficiary_id: String(body.beneficiary_id) };
      transfers.set(t.id, t);
      return { ...t };
    },
    async transfer(id) {
      const t = transfers.get(id);
      if (!t) throw Object.assign(new Error('not found'), { status: 404 });
      t.reads += 1;
      if (t.status === 'PROCESSING') t.status = (accounts.get(t.beneficiary_id) ?? '').endsWith('1111') ? 'FAILED' : 'PAID';
      return { ...t };
    },
    async balances() { return [{ currency: 'CAD', available_amount: 1_000_000, pending_amount: 0, total_amount: 1_000_000 }]; },
    async transferByRequest(rid) { const t = [...transfers.values()].find((x) => x.request_id === rid); return t ? { ...t } : null; }
  };
}
