// REQ-1339 (7552): Send to sign. Any PDF, sent for signature from any portal to people who may have no account. Pure: shared
// by the pages, the server, the app and the tests.
import type { Box } from '../company-documents/pdf-layout.ts';

/** Whose pages: an Admin sees every document, staff, an owner and a partner rental company only what they sent. A partner uses the owner portal. */
export type SignPortal = 'admin' | 'staff' | 'owner';
export const signBase = (p: SignPortal) => `/${p}/send-to-sign`;
export const PDF_SIGN_MAX_BYTES = 10 * 1024 * 1024;
export const PDF_SIGN_MAX_PAGES = 60;
export const MAX_SIGNERS = 10;
export const PDF_SIGN_NOT_YET = 'Send to sign opens when your account is active.';
export const PDF_SIGN_CONSENT = 'I have read this document. I agree to sign it electronically, and my signature here binds me as one on paper does.';

export type SignStatus = 'draft' | 'sent' | 'expired' | 'signed' | 'voided';
export interface SignRow { id: string; title: string; status: SignStatus; created_at: string; sent_at: string | null; completed_at: string | null; expires_at: string | null; has_copy: boolean; sender: string | null; mine: boolean; signers: Array<{ name: string; signed: boolean }> }
export interface SignDoc { id: string; title: string; status: SignStatus; layout: string; sha256: string; sender: string; created_at: string; sent_at: string | null; expires_at: string | null; completed_at: string | null; voided_at: string | null; has_copy: boolean;
  signers: Array<{ id: string; name: string; email: string; role_label: string; signed: boolean; /** their link stopped working; another signer's may still work */ expired: boolean; sent_count: number; last_sent_at: string | null; viewed_at: string | null; signed_at: string | null }> }
/** What a signer's link shows: their own places only. */
export interface SignLink { title: string; sender: string; name: string; role_label: string; expires_at: string; layout: string; place: number }
/** A signer as typed; from: the place they had before an edit, null when new. */
export interface SignerInput { name: string; email: string; role_label: string; from: number | null }

export const statusWord = (s: SignStatus, signers: Array<{ signed: boolean }> = []) => (s === 'draft' ? 'Draft' : s === 'voided' ? 'Voided' : s === 'signed' ? 'Signed by everyone'
  : `${s === 'expired' ? 'Link expired' : 'Waiting'}${signers.length ? `, ${signers.filter((x) => x.signed).length} of ${signers.length} signed` : ''}`);
/** The status as the shared badge colours it (features/admin/ui.tsx, portal.css). */
export const statusTone = (s: SignStatus) => (s === 'signed' ? 'approved' : s === 'sent' ? 'awaiting_signature' : s === 'expired' ? 'expired' : s === 'draft' ? 'draft' : 'done');
export const titleOfFile = (name: string) => name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 120);

export function signersProblem(list: SignerInput[]): string | null {
  if (!list.length) return 'Name at least one signer.';
  if (list.length > MAX_SIGNERS) return `At most ${MAX_SIGNERS} signers.`;
  for (const [i, s] of list.entries()) {
    if (s.name.trim().length < 3) return `Signer ${i + 1}: write the full name.`;
    if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(s.email.trim())) return `Signer ${i + 1}: write a valid email.`;
  }
  return null;
}

/** The text places of one signer, each with its number among their own places (the key its answer is kept under). */
export const textPlaces = (own: Box[]) => own.flatMap((b, i) => (b.kind === 'text' ? [{ key: String(i), label: b.label ?? 'Text' }] : []));
