// REQ-1527: Verifik says whether an Ontario driver's licence is valid (docs.verifik.co, Ontario Driver License). It gets the number and
// nothing else. The number goes in the address of the request (their only form), so that address is never logged, thrown or kept: a
// failure is one word. Their page shows one answer, "Valid"; the words for a refusal are our reading, and any other word is "unclear".
export type ProvinceAnswer =
  | { result: 'valid' | 'not_valid' | 'interlock' | 'not_found'; reference?: string }
  | { result: 'unclear'; words: string }
  | { result: 'failed'; reason: 'key' | 'credits' | 'down' };
export type FetchLike = (url: string, init: { headers: Record<string, string>; redirect: 'error'; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;
const URL_ONTARIO = 'https://api.verifik.co/v2/ca/ontario/driver-license';

/** The number as the card prints it (A1234-56789-01234), which Verifik asks for; null when it is not Ontario's format. */
export function ontarioPrinted(number: string): string | null {
  const m = /^([A-Z]\d{4})(\d{5})(\d{5})$/.exec(number.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** What the words of an answer mean. A refusal is looked for first: "Not valid" and "Invalid" also hold "valid". */
export function statusOf(words: string): 'valid' | 'not_valid' | 'interlock' | 'unclear' {
  const w = words.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/interlock/.test(w)) return 'interlock';
  if (/^(not valid|invalid|suspended|cancell?ed|expired|revoked|disqualified|unlicen[cs]ed)$/.test(w)) return 'not_valid';
  return w === 'valid' ? 'valid' : 'unclear';
}

export async function askOntario(token: string, number: string, f: FetchLike, timeoutMs = 30_000): Promise<ProvinceAnswer> {
  const printed = ontarioPrinted(number);
  if (!printed) return { result: 'unclear', words: 'not asked, the number is not in Ontario\'s format' };
  try {
    const r = await f(`${URL_ONTARIO}?documentNumber=${encodeURIComponent(printed)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (r.status === 401 || r.status === 403) return { result: 'failed', reason: 'key' };
    if (r.status === 402) return { result: 'failed', reason: 'credits' };
    if (r.status === 404) return { result: 'not_found' };
    if (r.status !== 200) return { result: 'failed', reason: 'down' };
    const d = ((await r.json()) as { data?: Record<string, unknown> } | null)?.data ?? {};
    // an answer about another number is no answer about this one
    if (ontarioPrinted(String(d.documentNumber ?? '')) !== printed) return { result: 'unclear', words: 'an answer without our number' };
    const words = String(d.licenceStatus ?? '').replace(/[^A-Za-z]+/g, ' ').trim().slice(0, 60);
    const result = statusOf(words);
    if (result === 'unclear') return { result, words };
    const reference = String(d.verificationNumber ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
    return reference ? { result, reference } : { result };
  } catch {
    return { result: 'failed', reason: 'down' };
  }
}
