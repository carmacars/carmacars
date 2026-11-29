// REQ-186 (migration 5420): the drawn signature against the signature printed on the signer's ID. Pure: what the
// vision model is asked, how its answer is read, and the words on the audit page. The model gives an opinion from two
// small images; it is not a handwriting examination and cannot prove who drew the signature. It flags a drawing that
// looks clearly different for a person to check. Relative imports only: the unit tests run this file directly.

export type IdMatch = 'match' | 'unsure' | 'mismatch' | 'no_id' | 'not_checked';

export const ID_MATCH_SYSTEM = 'You compare two handwritten signatures placed side by side and answer in JSON. Never name or describe the person. Answer "mismatch" only when the two signatures are clearly different (different letters, shape and style). A signature drawn with a finger on a screen is rougher than one written with a pen: that alone is not a mismatch. When the signature on the ID is small, blurred, missing or you cannot tell, answer "unsure".';
export const ID_MATCH_PROMPT = 'The left image is an identity document (a driver\'s licence) with a signature printed on it. The right image is a signature drawn on a screen. Do the two signatures look like the same signature? Return {"result": "match" | "unsure" | "mismatch", "reason": "one short sentence about the shapes, never a name"}.';
export const ID_MATCH_SCHEMA = { type: 'object', properties: { result: { type: 'string' }, reason: { type: 'string' } } };

/** The model's answer as a stored result; anything unexpected is "unsure" (it then asks a person to look). */
export function idMatchAnswer(data: unknown): { result: 'match' | 'unsure' | 'mismatch'; reason: string } {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const raw = String(d.result ?? d.same_signature ?? '').toLowerCase().trim();
  const result = raw === 'match' || raw === 'same' ? 'match' : raw === 'mismatch' || raw === 'different' ? 'mismatch' : 'unsure';
  const reason = String(d.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || (result === 'unsure' ? 'The model could not tell' : 'No reason given');
  return { result, reason };
}

/** The line of the audit page. */
export function idMatchLine(m: string | null | undefined, reason?: string | null): string {
  const why = reason ? `: ${reason}` : '';
  switch (m) {
    case 'match': return `Signature against the ID on file: looks similar${why}`;
    case 'mismatch': return `Signature against the ID on file: looks different${why}. Flagged for staff review`;
    case 'unsure': return `Signature against the ID on file: could not tell${why}. Flagged for staff review`;
    case 'no_id': return 'Signature against the ID on file: no ID on file for this signer, not compared';
    default: return `Signature against the ID on file: not checked${why}`;
  }
}

/** How the signer signed, never "drawn" without a drawing: a past signature with none is an electronic acceptance. */
export function signatureMethodLabel(method: string | null | undefined, hasDrawing = true): string {
  if (method === 'drawn' && hasDrawing) return 'drawn signature';
  if (method === 'typed') return 'typed name';
  if (method === 'automatic') return 'signed electronically for the company';
  if (method === 'paper') return 'signed on paper';
  return 'electronic acceptance (click)';
}

export interface IpPlace { source?: string; ip?: string | null; city?: string | null; region?: string | null; country?: string | null }
/** The place line: the device's location when shared, else the IP address's city, labelled as such. */
export function placeLine(geo: { lat: number; lng: number; accuracy_m?: number | null } | null | undefined, ip: IpPlace | null | undefined): string {
  if (geo && Number.isFinite(Number(geo.lat)) && Number.isFinite(Number(geo.lng))) {
    return `Place (shared by the signer's device): ${Number(geo.lat).toFixed(4)}, ${Number(geo.lng).toFixed(4)}${geo.accuracy_m ? `, within ${Math.round(Number(geo.accuracy_m))} m` : ''}`;
  }
  const where = [ip?.city, ip?.region, ip?.country].filter(Boolean).join(', ');
  if (where) return `Place (from the IP address, not the device; the signer did not share their location): ${where}`;
  return 'Place: the signer did not share their location and the IP address gave no city';
}

/** After the signature step: a "redraw" answer (the drawing looked different from the ID) empties the signature box so
 *  the signer draws again; any other answer leaves it as it is. */
export const clearsPad = (r: { ok: boolean; code?: string } | null | undefined): boolean => !!r && !r.ok && r.code === 'redraw';
