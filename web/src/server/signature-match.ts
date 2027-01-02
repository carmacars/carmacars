import 'server-only';
import { rpc } from '@/lib/db/repo';
import { readForPerson } from '@/integrations/vision';
import { storage } from '@/integrations/storage';
import { PRIVATE_BUCKETS, type Bucket } from '@/integrations/storage/types';
import { decodeImage, smallJpegDataUrl } from '@/features/licence/barcode';
import { sideBySide } from '@/server/pickup-identity';
import { ID_MATCH_PROMPT, ID_MATCH_SCHEMA, ID_MATCH_SYSTEM, idMatchAnswer, type IdMatch } from '@/features/signing/id-match';

// REQ-862: answers within 12 s (readForPerson) or gives no answer.
// REQ-186 (5420): the drawn signature against the signature on the front of the signer's ID, by the same private vision
// chain as the pickup face check (purpose licence_read: never sent to Gemini, within the day's licence read allowance).
// No ID on file (staff, owners and investors without a driver record): no_id. An unreadable ID is
// "unsure", which raises the staff To do. A model that does not answer or a used-up allowance is "no_answer": it is asked
// again by the ID review job (recheckSignatures), and only then by a person (REQ-1563, 8020).
// Nothing read is logged.
const SR = { role: 'service_role' as const };

export async function compareSignatureWithId(session: string, drawn: Uint8Array): Promise<{ result: IdMatch | 'no_answer'; reason: string }> {
  try {
    const src = (await rpc('server_esign_id_image', { p_session: session }, SR)) as unknown as { bucket: string; path: string } | null;
    if (!src?.path) return { result: 'no_id', reason: 'No ID on file for this signer' };
    const bucket: Bucket = PRIVATE_BUCKETS.includes(src.bucket as Bucket) ? (src.bucket as Bucket) : 'identity';
    const file = await (await storage()).get(bucket, src.path).catch(() => null);
    const id = file ? decodeImage(file) : null, sig = decodeImage(drawn);
    if (!id || !sig) return { result: 'unsure', reason: 'The ID image could not be read: a person checks it' };
    const gate = (await rpc('server_licence_read_gate', {}, SR)) as unknown as { allowed: boolean; model?: string; fallback_model?: string | null };
    const use = gate?.allowed && gate.model ? [gate.model, gate.fallback_model ?? ''].filter(Boolean) : null;
    if (!use) return { result: 'no_answer', reason: 'The day\'s ID check allowance is used' };
    const r = await readForPerson({ purpose: 'licence_read', imageDataUrl: smallJpegDataUrl(sideBySide(id, sig, 900), 1600), system: ID_MATCH_SYSTEM,
      prompt: ID_MATCH_PROMPT, schema: ID_MATCH_SCHEMA, maxOutputTokens: 120 }, use);
    return r.ok ? idMatchAnswer(r.data) : { result: 'no_answer', reason: 'The model did not answer' };
  } catch (e) {
    console.error('signature id match', e instanceof Error ? e.name : 'error');
    return { result: 'no_answer', reason: 'The comparison failed' };
  }
}

/** The signatures whose check got no answer, asked again (8020). The claim already counted the try, so only an answer is saved. */
export async function recheckSignatures(): Promise<number> {
  let n = 0;
  for (const s of ((await rpc('server_esign_recheck_claim', { p_limit: 2 }, SR)) ?? []) as unknown as { session: string; path: string }[]) {
    const png = await (await storage()).get('agreements', s.path).catch(() => null);
    const m = png ? await compareSignatureWithId(s.session, png) : null;
    if (m && m.result !== 'no_answer' && (await rpc('server_esign_id_match_set', { p_session: s.session, p_result: m.result, p_reason: m.reason }, SR))) n++;
  }
  return n;
}
