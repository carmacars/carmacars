import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storeUpload, unstoreUploads } from '@/server/upload-store';

// REQ-977 (6463): receipt photos sent in by email, text or WhatsApp. One entry for every intake (the email route here, the
// text and WhatsApp intake of the check-out thread): the database names the staff member behind the address or number first,
// then each photo is stored under that person (expenses/<year>/<person>/) and listed for them under Expenses.
const SR = { role: 'service_role' as const };
export type ReceiptTake = { ok: boolean; reason?: string; added?: number };

export async function takeReceiptPhotos(o: { source: 'email' | 'text' | 'whatsapp'; from: string; subject?: string | null; messageRef?: string | null; files: Blob[] }): Promise<ReceiptTake> {
  if (!o.files.length) return { ok: false, reason: 'no_photo' };
  const who = (await rpc('server_receipt_inbox_add', { p: { source: o.source, from: o.from, files: [] } as unknown as Json }, SR)) as unknown as { ok: boolean; reason?: string; user_id?: string };
  if (!who.ok || !who.user_id) return { ok: false, reason: who.reason ?? 'refused' };
  const stored: Array<{ path: string; mime: string; sha256: string }> = [];
  try {
    for (const f of o.files.slice(0, 10)) {
      try { stored.push(await storeUpload(f, 'expenses', who.user_id)); } catch { /* not a photo or a PDF: skipped */ }
    }
    if (!stored.length) return { ok: false, reason: 'no_photo' };
    const r = (await rpc('server_receipt_inbox_add', { p: { source: o.source, from: o.from, subject: o.subject ?? null, message_ref: o.messageRef ?? null, files: stored } as unknown as Json }, SR)) as unknown as { ok: boolean; reason?: string; added?: number; paths?: string[] };
    // a message sent twice (the mail server retries): the copies of this call that were not listed are removed
    const kept = new Set(r.ok ? r.paths ?? [] : []);
    const extra = stored.map((s) => s.path).filter((p) => !kept.has(p));
    if (extra.length) await unstoreUploads(extra);
    return { ok: r.ok, reason: r.reason, added: r.added };
  } catch (e) { await unstoreUploads(stored.map((s) => s.path)); throw e; }
}
