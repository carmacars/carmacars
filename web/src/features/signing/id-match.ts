// REQ-186 (migration 5420): the drawn signature against the signature printed on the signer's ID. Pure: what the
// vision model is asked, how its answer is read, and the words on the audit page. The model gives an opinion from two
// small images; it is not a handwriting examination and cannot prove who drew the signature. It flags a drawing that
// looks clearly different for a person to check. Relative imports only: the unit tests run this file directly.

export type IdMatch = 'match' | 'unsure' | 'mismatch' | 'no_id' | 'not_checked';

// REQ-723 (owner Dec 4: "make sure that the free model has extremely clear instructions and very good workflow of steps"):
// our own server's small model, so the task is spelled out step by step and the answer is one word from a fixed list.
export const ID_MATCH_SYSTEM = 'You check signatures. You get ONE picture made of two parts side by side. You answer with JSON only, no other text. '
  + 'Never write a name, a number or any other text you can read in the picture.';
export const ID_MATCH_PROMPT = [
  'Follow these steps in order.',
  'Step 1. Look at the LEFT part of the picture. It is a driver\'s licence. Find the handwritten signature printed on it (a short line of handwriting, usually near the bottom or beside the photo).',
  'Step 2. If you cannot find a signature on the licence, or it is too small or blurred to see its shape, stop and answer {"result": "unsure", "reason": "The signature on the ID is not clear"}.',
  'Step 3. Look at the RIGHT part of the picture. It is a signature drawn on a screen with a finger. Finger signatures are shakier and simpler than pen signatures: that is normal and is not a difference.',
  'Step 4. Compare only the overall shape: the first letter, how many main strokes or loops there are, whether it slopes up, down or flat, and whether it is long or short.',
  'Step 5. Choose ONE answer:',
  '"match" if the overall shape is similar.',
  '"mismatch" only if they are clearly different, for example different first letters or a completely different shape.',
  '"unsure" if you cannot tell.',
  'Step 6. Reply with exactly this JSON and nothing else: {"result": "match" or "mismatch" or "unsure", "reason": "one short sentence about the shapes, with no names"}.',
].join('\n');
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
