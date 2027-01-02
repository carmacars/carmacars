// REQ-1552: PostGrid Print & Mail, which prints a cheque on our bank account and hands it to Canada Post. Called only from
// our server (server/city-pay.ts). Docs read Jan 2 2027 (guides.postgrid.com, print_mail):
//   - base https://api.postgrid.com/print-mail/v1, header x-api-key; a test key makes live: false, and nothing is mailed
//   - POST /cheques {to, from, bankAccount, amount (cents), currencyCode, memo, message, mailingClass, metadata}, with an
//     Idempotency-Key header (kept 24 hours); GET /cheques/{id}; GET /cheques?limit=&skip= (data, totalCount)
//   - statuses ready, printing, processed_for_delivery (handed to Canada Post), completed, cancelled
//   - GET /bank_accounts: id, bankCountryCode, accountNumber, live
export interface PostGridCheque { id: string; live: boolean; status: string; number?: number | string; amount?: number; description?: string; metadata?: Record<string, unknown> }
export interface PostGridBank { id: string; live: boolean; bankCountryCode: string; accountNumber?: string; accountNumberLast4?: string }
export interface PostGridApi {
  banks(): Promise<PostGridBank[]>;
  createCheque(body: Record<string, unknown>, key: string): Promise<PostGridCheque>;
  cheque(id: string): Promise<PostGridCheque>;
  /** the cheque a claim made, when its answer was lost; null only when the whole list was read */
  chequeBySend(send: string): Promise<PostGridCheque | null>;
}

const BASE = 'https://api.postgrid.com/print-mail/v1';

export function postGridApi(key: string, f: typeof fetch = fetch): PostGridApi {
  async function call<T>(method: string, path: string, body?: Record<string, unknown>, idem?: string): Promise<T> {
    const r = await f(`${BASE}${path}`, { method, signal: AbortSignal.timeout(30_000),
      headers: { 'x-api-key': key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...(idem ? { 'idempotency-key': idem } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = (await r.json().catch(() => null)) as { error?: { message?: string; type?: string } } | null;
    if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `PostGrid answered ${r.status}`), { status: r.status, code: j?.error?.type });
    if (!j) throw new Error('PostGrid gave no answer');
    return j as T;
  }
  return {
    banks: async () => (await call<{ data?: PostGridBank[] }>('GET', '/bank_accounts?limit=100')).data ?? [],
    createCheque: (body, idem) => call('POST', '/cheques', body, idem),
    cheque: (id) => call('GET', `/cheques/${encodeURIComponent(id)}`),
    async chequeBySend(send) {
      // the whole list is read, not PostGrid's search (not proven to find metadata): "none" is said only when every cheque was seen
      for (let skip = 0; skip < 2000; skip += 100) {
        const b = await call<{ data?: PostGridCheque[]; totalCount?: number }>('GET', `/cheques?limit=100&skip=${skip}`);
        if (!Array.isArray(b.data)) throw new Error('PostGrid gave no list of cheques');
        const hit = b.data.find((c) => c.metadata?.send === send || c.description?.includes(send));
        if (hit) return hit;
        if (typeof b.totalCount !== 'number') throw new Error('PostGrid did not say how many cheques there are');
        if (skip + b.data.length >= b.totalCount) return null;
        if (!b.data.length) break;
      }
      throw new Error('The list of cheques could not be read to its end');
    }
  };
}
