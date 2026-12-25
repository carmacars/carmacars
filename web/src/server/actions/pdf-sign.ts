'use server';
import { revalidatePath } from 'next/cache';
import { PDFDocument } from 'pdf-lib';
import { DbError, rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { isPdf } from '@/lib/file-sniff';
import type { ActionResult } from '@/features/forms/schemas';
import { pdfRunsCode } from '@/features/company-documents/pdf-safe';
import { layoutProblems, MAX_LAYOUT_CHARS, parseLayout, remapSigners, serializeLayout } from '@/features/company-documents/pdf-layout';
import { PDF_SIGN_CONSENT, PDF_SIGN_MAX_BYTES, PDF_SIGN_MAX_PAGES, PDF_SIGN_NOT_YET, signBase, signersProblem, type SignDoc, type SignerInput, type SignPortal } from '@/features/pdf-sign/model';
import { storage } from '@/integrations/storage';
import { sha256Hex } from '@/server/links';
import { kickPdfJobs } from '@/server/pdf-jobs';
import { signDo, signMay, signRead } from '@/server/pdf-sign';
import { requestMeta } from '@/server/request';
import { storeDrawnSignature } from '@/server/sign-requests';

// REQ-1339 (7552): Send to sign. The sender's steps (upload, signers, places, send, remind, void) from the Admin, staff or
// owner portal, and the signer's one step from their link. The database checks who may do each, every time.
type R<T = null> = ActionResult<T>;
const UUID = /^[0-9a-f-]{36}$/;
const no = (message: string): R<never> => ({ ok: false, code: 'refused', message });
// a refusal the database or this file wrote is shown as written; anything else is logged, not shown
const fail = (e: unknown): R<never> => {
  if (e instanceof DbError || (e instanceof Error && /^(Only an Admin|Sign in first|Please sign your name|Read only while viewing)/.test(e.message))) return no(e.message.replace(/^.*?ERROR:\s*/, ''));
  console.error('send to sign', e);
  return no('Something went wrong. Please try again.');
};
const isPortal = (p: unknown): p is SignPortal => p === 'admin' || p === 'staff' || p === 'owner';
function done(portal: SignPortal, id: string) { revalidatePath(signBase(portal)); revalidatePath(`${signBase(portal)}/${id}`); }
const clean = (list: unknown): SignerInput[] => (Array.isArray(list) ? list : []).slice(0, 20).map((s: Partial<SignerInput>) => ({ name: String(s?.name ?? '').trim(), email: String(s?.email ?? '').trim(),
  role_label: String(s?.role_label ?? '').trim().slice(0, 60) || 'Signer', from: Number.isInteger(s?.from) ? (s.from as number) : null }));

export async function pdfSignUpload(form: FormData): Promise<R<{ id: string }>> {
  try {
    const portal = form.get('portal');
    if (!isPortal(portal)) return no('Unknown page.');
    // signed in and allowed, before the file is read or anything is stored
    if (!(await signMay(portal))) return no(PDF_SIGN_NOT_YET);
    let list: SignerInput[];
    try { list = clean(JSON.parse(String(form.get('signers') ?? '[]'))); } catch { return no('Name the signers.'); }
    const title = String(form.get('title') ?? '').trim().slice(0, 120);
    if (title.length < 3) return no('Give the document a title.');
    const problem = signersProblem(list);
    if (problem) return no(problem);
    const file = form.get('file');
    if (!(file instanceof Blob) || file.size === 0) return no('Choose the PDF.');
    if (file.size > PDF_SIGN_MAX_BYTES) return no('The PDF must be under 10 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isPdf(bytes)) return no('Upload a PDF.');
    // opened now, so a file that cannot be stamped is refused before anyone signs it
    const pdf = await PDFDocument.load(bytes).catch(() => null);
    const pages = pdf?.getPageCount() ?? 0;
    if (!pdf || !pages) return no('This PDF is damaged or protected with a password. Save a copy without protection and upload that.');
    if (pages > PDF_SIGN_MAX_PAGES) return no(`At most ${PDF_SIGN_MAX_PAGES} pages.`);
    if (pdfRunsCode(pdf)) return no('This PDF runs a script or a program when it is opened. Print it to a new PDF and upload that.');
    const key = `pdf-sign/sources/${crypto.randomUUID()}.pdf`;
    const s = await storage();
    await s.put('agreements', key, bytes, 'application/pdf');
    try {
      const r = await signDo<{ id: string }>(portal, 'pdf_sign_create', { title, signers: list, path: key, sha256: await sha256Hex(bytes), size_bytes: bytes.length, pages });
      done(portal, r.id);
      return { ok: true, data: { id: r.id } };
    } catch (e) { await s.remove('agreements', key).catch(() => undefined); throw e; }
  } catch (e) { return fail(e); }
}

/** The signers of a draft, changed: each keeps their places; the places of a signer who left go. */
export async function pdfSignSigners(portal: SignPortal, id: string, signers: SignerInput[]): Promise<R> {
  try {
    if (!isPortal(portal) || !UUID.test(id)) return no('Unknown document.');
    const list = clean(signers);
    const problem = signersProblem(list);
    if (problem) return no(problem);
    const d = await signRead<SignDoc>(portal, 'pdf_sign_one', { id });
    await signDo(portal, 'pdf_sign_save', { id, signers: list, layout: serializeLayout(remapSigners(parseLayout(d.layout), list.map((s) => s.from))) });
    done(portal, id);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

export async function pdfSignLayout(portal: SignPortal, id: string, layout: string, send: boolean): Promise<R<{ sent: boolean }>> {
  try {
    if (!isPortal(portal) || !UUID.test(id)) return no('Unknown document.');
    const boxes = parseLayout(layout);
    const text = serializeLayout(boxes);
    if (text.length > MAX_LAYOUT_CHARS) return no('Too many boxes to keep: remove some.');
    if (send) {
      const d = await signRead<SignDoc>(portal, 'pdf_sign_one', { id });
      const problems = layoutProblems(boxes, d.signers.length);
      if (problems.length) return no(problems.join(' '));
    }
    await signDo(portal, 'pdf_sign_save', { id, layout: text });
    if (send) await signDo(portal, 'pdf_sign_send', { id });
    done(portal, id);
    return { ok: true, data: { sent: send } };
  } catch (e) { return fail(e); }
}

export async function pdfSignStep(portal: SignPortal, id: string, step: 'remind' | 'void', signer?: string): Promise<R> {
  try {
    if (!isPortal(portal) || !UUID.test(id) || (step !== 'remind' && step !== 'void')) return no('Unknown document.');
    await signDo(portal, step === 'remind' ? 'pdf_sign_remind' : 'pdf_sign_void', { id, ...(signer ? { signer } : {}) });
    done(portal, id);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** The signer signs from their link: the full name typed, the signature drawn (REQ-186), and the tick. */
export async function pdfSignSign(token: string, input: { typedName: string; drawn: string; agreed: boolean; answers: Record<string, string> }): Promise<R<{ complete: boolean }>> {
  const CLOSED = 'This link no longer works. Ask the sender for a new one.';
  const SR = { role: 'service_role' as const };
  try {
    if (!/^[0-9a-f]{64}$/.test(String(token))) return no(CLOSED);
    if (!input?.agreed) return no('Tick that you agree to sign electronically.');
    if (String(input.typedName ?? '').trim().length < 3) return no('Type your full legal name.');
    const meta = await requestMeta();
    const link = (await rpc('server_pdf_sign_open', { p_token: token, p_ip: meta.ip ?? '' }, SR)) as unknown as { viewed: boolean } | null;
    if (!link) return no(CLOSED);
    if (!link.viewed) return no('Read the document first.');
    // the bytes this signer was shown, hashed again now: the database refuses anything but the ones that were sent
    const f = (await rpc('server_pdf_sign_view', { p_token: token, p_ip: meta.ip ?? '', p_device: meta.userAgent }, SR)) as unknown as { path: string } | null;
    if (!f) return no(CLOSED);
    const s = await storage();
    const bytes = await s.get('agreements', f.path);
    if (!bytes) return no('The document could not be opened. Please try again.');
    const drawnPath = await storeDrawnSignature('pdf-sign', String(input.drawn ?? ''));
    const answers = Object.fromEntries(Object.entries(input.answers ?? {}).slice(0, 60).map(([k, v]) => [k, String(v).slice(0, 200)]));
    let r: { complete: boolean } | null = null;
    try {
      r = (await rpc('server_pdf_sign_sign', { p_token: token, p: { typed_name: String(input.typedName).trim(), drawn_path: drawnPath, consent_text: PDF_SIGN_CONSENT, document_sha256: await sha256Hex(bytes), ip: meta.ip, device: meta.userAgent, answers } as unknown as Json }, SR)) as unknown as { complete: boolean } | null;
    } finally { if (!r) await s.remove('agreements', drawnPath).catch(() => undefined); }
    if (!r) return no(CLOSED);
    if (r.complete) kickPdfJobs();
    return { ok: true, data: { complete: r.complete } };
  } catch (e) { return fail(e); }
}
