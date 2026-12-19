'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { requestMeta } from '@/server/request';
import { kickPdfJobs } from '@/server/pdf-jobs';
import { SIGN_STATEMENT } from '@/features/agreement/model';
// r48 size: a static import, not import(): each import() left a loader listing the target's chunks in every chunk
// that holds this module (hundreds of copies in the Worker, scripts/worker-size.mjs)
import { openAgreement } from '@/server/portal/agreement';
import { sha256Hex } from '@/server/links';
import { proofKind } from '@/features/money/etransfer';
import { fail } from './common';
import { submitDisputeToAirwallex } from '@/server/airwallex-dispute-submit';

// The Agreement card of a booking (migration 0154): fill what the agreements are missing, an Admin's override of the
// check-in check, resend the links of a version waiting, make the agreements again, the dispute evidence pack; and the
// signer's signature on a new version (their link). The database checks who may do each.
type R<T = null> = ActionResult<T>;
const SR = { role: 'service_role' as const };

async function staff() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  const roles = await rolesOf(user.id);
  if (!roles.admin && !roles.va && !roles.field) throw new Error('Staff only.');
  const aal = await sessionAal();
  if (roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
  return { user, aal };
}
const again = (refresh?: string[]) => { for (const p of refresh ?? []) revalidatePath(p); kickPdfJobs(); };

export async function agreementFill(booking: string, p: Record<string, unknown>, refresh?: string[]): Promise<R<{ missing: unknown[] }>> {
  try { const { user, aal } = await staff(); const r = await door<{ missing: unknown[] }>(user.id, 'ops_do', 'agreement_fill', { ...p, booking }, aal); again(refresh); return { ok: true, data: r }; } catch (e) { return fail(e); }
}
/** 0198: an Admin rewords a clause of CarmaCars' agreement for this booking (edit, add, remove, restore), with a reason. */
export async function agreementWordingSave(booking: string, p: { code: string; action: 'edit' | 'add' | 'remove' | 'restore'; text?: string; reason: string }, refresh?: string[]): Promise<R<{ agreement: string | null }>> {
  try { const { user, aal } = await staff(); const r = await door<{ agreement: string | null }>(user.id, 'ops_do', 'agreement_wording_save', { ...p, booking }, aal); again(refresh); return { ok: true, data: r }; } catch (e) { return fail(e); }
}
export async function agreementOverride(booking: string, reason: string, refresh?: string[]): Promise<R> {
  try { const { user, aal } = await staff(); await door(user.id, 'ops_do', 'agreement_override', { booking, reason }, aal); for (const p of refresh ?? []) revalidatePath(p); return { ok: true, data: null }; } catch (e) { return fail(e); }
}
export async function agreementResend(booking: string, refresh?: string[]): Promise<R<{ sent: number }>> {
  try { const { user, aal } = await staff(); const r = await door<{ sent: number }>(user.id, 'ops_do', 'agreement_resend', { booking }, aal); for (const p of refresh ?? []) revalidatePath(p); return { ok: true, data: r }; } catch (e) { return fail(e); }
}
export async function agreementRegenerate(booking: string, refresh?: string[]): Promise<R> {
  try {
    const { user, aal } = await staff();
    const r = await door<{ after_trip?: boolean; ready?: boolean; booking_id?: string }>(user.id, 'ops_do', 'agreement_regenerate', { booking }, aal);
    // r44 (2812): a rental that has ended gets its agreement now, made by staff, ready to sign (an insurer's file)
    if (r?.after_trip && !r.ready && r.booking_id) await openAfterTrip(r.booking_id, user.id);
    again(refresh); return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** r44: the agreement of a rental that has ended, opened as staff (the renter may have no account). */
async function openAfterTrip(bookingId: string, staffId: string): Promise<void> {
  await openAgreement(bookingId, staffId, { asStaff: true });
}
/** 3192: variant card (a card dispute), etransfer_cash, insurer or small_claims. */
export async function disputePackBuild(booking: string, refresh?: string[], variant: 'card' | 'etransfer_cash' | 'insurer' | 'small_claims' = 'card'): Promise<R<{ id: string }>> {
  try { const { user, aal } = await staff(); const r = await door<{ id: string }>(user.id, 'ops_do', 'dispute_pack_build', { booking, ...(variant !== 'card' ? { variant } : {}) }, aal); again(refresh); return { ok: true, data: r }; } catch (e) { return fail(e); }
}
/** 5350 (REQ-037): the evidence deadline, and the pack prepared with the Admins' To do to submit it. */
export async function disputePackPrepare(booking: string, dueAt: string, refresh?: string[]): Promise<R> {
  try { const { user, aal } = await staff(); await door(user.id, 'ops_do', 'dispute_pack_prepare', { booking, due_at: dueAt }, aal); again(refresh); return { ok: true, data: null }; } catch (e) { return fail(e); }
}
/** 5350 (REQ-037): the owner submitted the pack in the Stripe Dashboard. */
export async function disputePackMarkSubmitted(booking: string, refresh?: string[]): Promise<R> {
  try { const { user, aal } = await staff(); await door(user.id, 'ops_do', 'dispute_pack_mark_submitted', { booking }, aal); for (const p of refresh ?? []) revalidatePath(p); return { ok: true, data: null }; } catch (e) { return fail(e); }
}
/** REQ-811 (7313): an Admin sends the pack's evidence to Airwallex on the dispute itself; the pack is then marked submitted. */
export async function disputePackSubmitAirwallex(booking: string, refresh?: string[]): Promise<R<{ files: number }>> {
  try {
    const { user, aal } = await staff();
    await door(user.id, 'ops_read', 'dispute_pack_view', { booking }, aal);
    const r = await submitDisputeToAirwallex(user.id, booking);
    for (const p of refresh ?? []) revalidatePath(p);
    return { ok: true, data: { files: r.files } };
  } catch (e) { return fail(e); }
}
/** 5350 (REQ-037): another person's ID (a partner, a second driver) for the pack: a JPEG or PNG under 10 MB. */
export async function disputePackAddId(form: FormData): Promise<R> {
  const booking = String(form.get('booking') ?? '');
  const whose = String(form.get('whose') ?? '').trim().slice(0, 80);
  const file = form.get('file');
  if (!/^[0-9a-f-]{36}$/.test(booking)) return { ok: false, code: 'refused', message: 'Open the booking again.' };
  if (whose.length < 2) return { ok: false, code: 'invalid', message: 'Say whose ID it is.', fieldErrors: { whose: 'Say whose ID it is.' } };
  if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) return { ok: false, code: 'invalid', message: 'Add a photo of the ID (under 10 MB).', fieldErrors: { file: 'Add a photo of the ID.' } };
  try {
    const { user, aal } = await staff();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = proofKind(bytes);
    if (!kind || kind.ext === 'pdf') return { ok: false, code: 'invalid', message: 'Add a photo of the ID (JPEG or PNG).', fieldErrors: { file: 'JPEG or PNG.' } };
    const key = `dispute-ids/${booking}/${crypto.randomUUID()}.${kind.ext}`;
    const { storage } = await import('@/integrations/storage');
    const st = await storage();
    await st.put('documents', key, bytes, kind.mime);
    try { await door(user.id, 'ops_do', 'dispute_pack_add_id', { booking, whose, path: key, sha256: await sha256Hex(bytes), mime: kind.mime }, aal); }
    catch (e) { await st.remove('documents', key).catch(() => undefined); throw e; }
    again(String(form.get('refresh') ?? '').split('|').filter(Boolean));
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** The signer of a new version signs (their link, or on a staff device): the session made the signature. */
export async function signVersion(token: string, input: { session: string; method: 'drawn' | 'typed'; drawnPath?: string; typedName?: string; carmacarsSha: string; blindspotSha: string | null }): Promise<R<{ version_signed: boolean }>> {
  try {
    if (!/^[0-9a-f-]{36}$/.test(token)) throw new Error('This link is not valid');
    const meta = await requestMeta();
    const r = (await rpc('server_agreement_version_sign', { p_token: token, p: { carmacars_sha256: input.carmacarsSha, blindspot_sha256: input.blindspotSha, consent_text: SIGN_STATEMENT,
      typed_name: input.typedName ?? null, drawn: input.drawnPath ?? null, ip: meta.ip ?? null, user_agent: meta.userAgent } as unknown as Json }, SR)) as unknown as { version_signed: boolean };
    if (r.version_signed) kickPdfJobs();
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}

/** Anyone holding a signed file checks it: the browser hashes it, the record answers found or not (no personal data). */
export async function verifySha(sha: string): Promise<R<{ found: boolean; title?: string; recorded_at?: string }>> {
  try {
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('Not a SHA-256');
    return { ok: true, data: (await rpc('server_verify_sha', { p_sha: sha }, SR)) as unknown as { found: boolean; title?: string; recorded_at?: string } };
  } catch (e) { return fail(e); }
}

// REQ-838 (6263): an Admin marks the renter's open rental agreement signed from the renter's screenshot. The screenshot
// is kept (private storage) with who marked it, when and what it shows; nothing is sent to the renter.
export async function agreementMarkSignedScreenshot(form: FormData): Promise<R> {
  try {
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    if (!roles.admin) throw new Error('Only an Admin marks an agreement signed from a screenshot.');
    const aal = await sessionAal();
    if (roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
    const booking = String(form.get('booking') ?? '');
    const note = String(form.get('note') ?? '').trim();
    const file = form.get('screenshot');
    if (!/^[0-9a-f-]{36}$/.test(booking)) throw new Error('Unknown booking.');
    if (note.length < 5) throw new Error('Write what the screenshot shows (5 characters or more).');
    if (!(file instanceof File) || file.size === 0) throw new Error('Attach the renter\'s screenshot.');
    if (file.size > 10 * 1024 * 1024) throw new Error('The screenshot must be under 10 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { imageSniff } = await import('@/lib/file-sniff');
    const sniff = imageSniff(bytes);
    const ext = sniff.png ? 'png' : sniff.jpg ? 'jpg' : null;
    if (!ext) throw new Error('Use a PNG or JPEG screenshot.');
    const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
    const path = `bookings/${booking}/signoff/${crypto.randomUUID()}.${ext}`;
    const { storage } = await import('@/integrations/storage');
    const s = await storage();
    await s.put('agreements', path, bytes, mime);
    try {
      await door(user.id, 'ops_do', 'agreement_mark_signed_screenshot', { booking, note, evidence: { path, sha256: await sha256Hex(bytes), mime } }, aal);
    } catch (e) { await s.remove('agreements', path).catch(() => undefined); throw e; }
    kickPdfJobs();
    for (const p of String(form.get('refresh') ?? '').split(',')) if (p.startsWith('/')) revalidatePath(p);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
