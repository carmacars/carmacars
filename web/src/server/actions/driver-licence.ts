'use server';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { storage } from '@/integrations/storage';
import { readToken, sha256Hex, signToken } from '@/server/links';
import { readLicence } from '@/server/licence-read';
import { imageSniff } from '@/lib/file-sniff';

// An additional driver's licence on their own signing link (migration 0130): no account, the signed token names their
// signer row. The photo is checked (a JPEG or PNG under 10 MB), stored privately and registered for staff review.
type R<T = unknown> = ActionResult<T>;
const SR = { role: 'service_role' as const };
const fail = (e: unknown): R<never> => ({ ok: false, code: 'refused', message: e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : String(e) });

async function signer(token: string): Promise<string> {
  const t = await readToken<{ s: string; v?: number }>('driver-sign', token);
  if (!t || (await rpc('server_driver_link_valid', { p_signer: t.s, p_version: t.v ?? 1 }, SR)) !== true) throw new Error('This link has expired. Ask the renter to send a new one.');
  return t.s;
}

/** REQ-886: the upload answers once the photo is stored and registered; the licence read (barcode, OCR, then the server's
 *  own model, which may take minutes) runs after, in driverLicenceCheck, so the person is never held on "Uploading". */
export async function driverLicenceUpload(token: string, form: FormData): Promise<R<{ check: string | null }>> {
  try {
    const s = await signer(token);
    const kind = String(form.get('kind') ?? ''); const file = form.get('file');
    if (!['licence_front', 'licence_back', 'selfie'].includes(kind)) return fail('Unknown upload.');
    if (!(file instanceof Blob) || file.size === 0 || file.size > 10 * 1024 * 1024) return fail('The photo must be under 10 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { jpg, png } = imageSniff(bytes);
    if (!jpg && !png) return fail('That file is not a photo.');
    const key = `drivers/${s}/${kind}-${crypto.randomUUID()}.${jpg ? 'jpg' : 'png'}`;
    const st = await storage();
    await st.put('identity', key, bytes, jpg ? 'image/jpeg' : 'image/png');
    try {
      await rpc('server_driver_register_upload', { p_signer: s, p_kind: kind, p_storage_path: key, p_sha256: await sha256Hex(bytes), p_mime_type: jpg ? 'image/jpeg' : 'image/png' }, SR);
    } catch (e) { await st.remove('identity', key).catch(() => undefined); throw e; }
    revalidatePath(`/sign/driver/${token}`);
    return { ok: true, data: { check: kind === 'selfie' ? null : await signToken('licence-read', { s, k: kind, key }, 600) } };
  } catch (e) { return fail(e); }
}

/** REQ-886: the read of one stored licence photo (the ticket from driverLicenceUpload): a photo it cannot use is taken again. */
export async function driverLicenceCheck(token: string, check: string): Promise<R<{ retake: string | null }>> {
  try {
    const s = await signer(token);
    const t = await readToken<{ s: string; k: string; key: string }>('licence-read', check);
    if (!t || t.s !== s || !t.key.startsWith(`drivers/${s}/${t.k}-`)) return { ok: true, data: { retake: null } };
    const bytes = await (await storage()).get('identity', t.key);
    if (!bytes) return { ok: true, data: { retake: null } };
    const read = await readLicence({ signer_id: s }, t.k, bytes);
    if (read.retake) revalidatePath(`/sign/driver/${token}`);
    return { ok: true, data: { retake: read.retake } };
  } catch (e) { return fail(e); }
}

export async function driverLicenceSave(token: string, d: { licence_number: string; licence_issuer: string; licence_expiry: string }): Promise<R> {
  try {
    const s = await signer(token);
    await rpc('server_driver_save_licence', { p_signer: s, p: { licence_number: d.licence_number, licence_issuer: d.licence_issuer, licence_expiry: d.licence_expiry } }, SR);
    revalidatePath(`/sign/driver/${token}`);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
