import 'server-only';
import { DbError, rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { parseLayout } from '@/features/company-documents/pdf-layout';
import { stampPdf } from '@/features/company-documents/pdf-stamp';
import type { SignPortal } from '@/features/pdf-sign/model';
import { assertAdmin } from '@/server/admin/data';
import { door, sessionAal } from '@/server/door';
import { sha256Hex } from '@/server/links';
import { currentUser } from '@/server/portal/data';

// REQ-1339 (7552): Send to sign, the server's part. Who may see or do what is decided by the database: the staff door for an
// Admin (all documents) and staff (their own), server_pdf_sign_* for owners and partner rental companies (their own). A
// signer has no account: their token is the key (server/actions/pdf-sign.ts, app/sign/document/[token]).
const SR = { role: 'service_role' as const };
const UUID = /^[0-9a-f-]{36}$/;

async function call<T>(portal: SignPortal, kind: 'read' | 'do', name: string, p: Record<string, unknown>): Promise<T> {
  if (portal === 'owner') {
    const u = await currentUser();
    if (!u) throw new Error('Sign in first.');
    return (await rpc(kind === 'read' ? 'server_pdf_sign_read' : 'server_pdf_sign_do', { p_by: u.id, p_name: name, p: p as unknown as Json }, SR)) as unknown as T;
  }
  if (portal === 'admin') { const u = await assertAdmin(); return door<T>(u.id, kind === 'read' ? 'admin_read' : 'admin_do', name, p, await sessionAal()); }
  const u = await currentUser();
  if (!u) throw new Error('Sign in first.');
  return door<T>(u.id, kind === 'read' ? 'field_read' : 'field_do', name, p, await sessionAal());
}
export const signRead = <T>(portal: SignPortal, name: 'pdf_sign_list' | 'pdf_sign_may' | 'pdf_sign_one' | 'pdf_sign_file', p: Record<string, unknown> = {}) => call<T>(portal, 'read', name, p);
/** Signed in, and may send: an owner or partner only while their account is active. */
export const signMay = async (portal: SignPortal): Promise<boolean> => (portal === 'owner' ? signRead<boolean>(portal, 'pdf_sign_may') : (await signRead(portal, 'pdf_sign_list'), true));
export const signDo = <T>(portal: SignPortal, name: 'pdf_sign_create' | 'pdf_sign_save' | 'pdf_sign_send' | 'pdf_sign_remind' | 'pdf_sign_void', p: Record<string, unknown>) => call<T>(portal, 'do', name, p);

const pdfResponse = (bytes: Uint8Array, name: string) => new Response(bytes as unknown as BodyInit, { headers: { 'content-type': 'application/pdf', 'cache-control': 'private, no-store',
  'content-disposition': `inline; filename="${name.replace(/[^A-Za-z0-9 ,.()-]/g, '_').slice(0, 100)}.pdf"`, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
const NOT_FOUND = () => new Response('Not found', { status: 404 });

/** The PDF as sent, or its signed copy, for a person who may see the document. */
export async function signFile(portal: SignPortal, id: string, what: string): Promise<Response> {
  if (!UUID.test(id) || (what !== 'source' && what !== 'signed')) return NOT_FOUND();
  const f = await signRead<{ path: string; title: string } | null>(portal, 'pdf_sign_file', { id, what }).catch(() => null);
  const bytes = f && await (await storage()).get('agreements', f.path);
  return bytes ? pdfResponse(bytes, f.title) : NOT_FOUND();
}

/** The PDF behind a signer's link. Opening it is what the certificate names as opened (time, IP address, device). */
export async function signLinkFile(token: string, meta: { ip: string | null; userAgent: string }): Promise<Response> {
  const f = (await rpc('server_pdf_sign_view', { p_token: token, p_ip: meta.ip ?? '', p_device: meta.userAgent }, SR).catch((e) => { if (e instanceof DbError) return null; throw e; })) as unknown as { path: string } | null;
  const bytes = f && await (await storage()).get('agreements', f.path);
  return bytes ? pdfResponse(bytes, 'document') : NOT_FOUND();
}

interface CopyFacts { id: string; title: string; path: string; sha256: string; layout: string; completed_at: string; done: boolean;
  signers: Array<{ name: string; email: string; role_label: string; typed_name: string; drawn_path: string; signed_at: string; viewed_at: string | null; ip: string | null; device: string | null; sha256: string; answers: Record<string, string> }> }
/** The signed copy, a background job (pdf_jobs, pdf_sign_copy): the PDF as sent with every place filled, then the certificate. */
export async function attachPdfSignCopy(id: string): Promise<void> {
  const f = (await rpc('server_pdf_sign_copy_facts', { p_id: id }, SR)) as unknown as CopyFacts | null;
  if (!f) throw new Error('Not signed by everyone yet');
  if (f.done) return;
  const s = await storage();
  const source = await s.get('agreements', f.path);
  if (!source || (await sha256Hex(source)) !== f.sha256) throw new Error('The stored PDF is missing or is not the one that was sent');
  const signers = await Promise.all(f.signers.map(async (x) => {
    const drawnPng = await s.get('agreements', x.drawn_path);
    if (!drawnPng) throw new Error(`The drawn signature of signer ${x.name} is missing`);
    return { name: x.name, email: x.email, role: x.role_label, signedAt: x.signed_at, method: 'drawn', typedName: x.typed_name, drawnPng, ip: x.ip, device: x.device, sha: x.sha256, viewedAt: x.viewed_at, answers: x.answers };
  }));
  const boxes = parseLayout(f.layout);
  if (boxes.length !== f.layout.split(';').filter(Boolean).length) throw new Error('A place to sign could not be read');
  const pdf = await stampPdf({ source, boxes, signers, title: f.title, sourceSha: f.sha256, createdAt: new Date(f.completed_at) });
  const path = `pdf-sign/signed/${id}/${crypto.randomUUID()}.pdf`;
  await s.put('agreements', path, pdf, 'application/pdf');
  await rpc('server_pdf_sign_copy_attach', { p_id: id, p_path: path, p_sha256: await sha256Hex(pdf) }, SR);
}
