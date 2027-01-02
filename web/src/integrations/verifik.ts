// REQ-1527: Verifik says whether an Ontario or a Florida driver's licence is valid (docs.verifik.co, Driver validation). It gets the number and
// nothing else. The number goes in the address of the request (their only form), so that address is never logged, thrown or kept: a
// failure is one word. Their page shows one answer, "Valid"; the words for a refusal are our reading, and any other word is "unclear".
export type ProvinceAnswer =
  | { result: 'valid' | 'not_valid' | 'interlock' | 'not_found'; reference?: string }
  | { result: 'unclear'; words: string }
  | { result: 'failed'; reason: 'key' | 'credits' | 'down' };
export type FetchLike = (url: string, init: { headers: Record<string, string>; redirect: 'error'; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;
/** One place Verifik checks: its address, the number as the card prints it (null: not that place's format, so it is never sent), and the status words of an answer. */
interface Place { path: string; printed: (n: string) => string | null; words: (d: Record<string, unknown>) => string }
const only = (v: unknown) => String(v ?? '').replace(/[^A-Za-z]+/g, ' ').trim().slice(0, 60);
const printed = (re: RegExp) => (n: string) => re.exec(n.toUpperCase().replace(/[^A-Z0-9]/g, ''))?.slice(1).join('-') ?? null;
export const PLACES: Record<string, Place> = {
  ON: { path: 'ca/ontario', printed: printed(/^([A-Z]\d{4})(\d{5})(\d{5})$/), words: (d) => only(d.licenceStatus) },
  // a sentence with the number in it ("... license number B123-456-78-910-0 is Valid. ..."): only the words after "is" are kept
  'US-FL': { path: 'usa/florida', printed: printed(/^([A-Z]\d{3})(\d{3})(\d{2})(\d{3})(\d)$/), words: (d) => only(/licen[sc]e number \S+ is ([^.,;]+)/i.exec(String(d.status ?? ''))?.[1]) },
};

/** What the words of an answer mean. A refusal is looked for first: "Not valid" and "Invalid" also hold "valid". */
export function statusOf(words: string): 'valid' | 'not_valid' | 'interlock' | 'unclear' {
  const w = words.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/interlock/.test(w)) return 'interlock';
  if (/^(not valid|invalid|suspended|cancell?ed|expired|revoked|disqualified|unlicen[cs]ed)$/.test(w)) return 'not_valid';
  return w === 'valid' ? 'valid' : 'unclear';
}

export async function askVerifik(token: string, place: string, number: string, f: FetchLike, timeoutMs = 30_000): Promise<ProvinceAnswer> {
  const p = PLACES[place];
  const num = p?.printed(number);
  if (!p || !num) return { result: 'unclear', words: 'not asked, the number has not the format of its place' };
  try {
    const r = await f(`https://api.verifik.co/v2/${p.path}/driver-license?documentNumber=${encodeURIComponent(num)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (r.status === 401 || r.status === 403) return { result: 'failed', reason: 'key' };
    if (r.status === 402) return { result: 'failed', reason: 'credits' };
    if (r.status === 404) return { result: 'not_found' };
    if (r.status !== 200) return { result: 'failed', reason: 'down' };
    const d = ((await r.json()) as { data?: Record<string, unknown> } | null)?.data ?? {};
    // an answer about another number is no answer about this one
    if (p.printed(String(d.documentNumber ?? '')) !== num) return { result: 'unclear', words: 'an answer without our number' };
    const words = p.words(d);
    const result = statusOf(words);
    if (result === 'unclear') return { result, words };
    const reference = String(d.verificationNumber ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
    return reference ? { result, reference } : { result };
  } catch {
    return { result: 'failed', reason: 'down' };
  }
}
