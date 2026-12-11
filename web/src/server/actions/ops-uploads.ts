'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { door } from '@/server/door';
import { storeUpload as store, unstoreUploads as unstore, type UploadStored } from '@/server/upload-store';
import { fail, me } from './common';

// R50 hotfix 2 (5143, 5144): receipt photos of an expense and ownership permits uploaded in bulk. Each file is checked by its
// bytes (a photo or a PDF, under 15 MB), stored in the private documents bucket under a key the server builds, then the
// database files it (the door's ops_do expense_log and permit_file decide who may and where it goes). A file stored for a
// call the database refuses is removed again.
type R<T = unknown> = ActionResult<T>;
type Stored = UploadStored;

/** An expense with its receipt photos (form: photos, and the fields as JSON in "expense"). */
export async function logExpense(form: FormData): Promise<R<{ id: string; payer: string; vehicle_name: string | null; total_cents: number; reimbursement_status?: string | null }>> {
  const stored: Stored[] = [];
  try {
    const { user, aal } = await me();
    const files = form.getAll('photos');
    if (!files.length) return { ok: false, code: 'invalid', message: 'Add at least one photo of the receipt.' };
    if (files.length > 10) return { ok: false, code: 'invalid', message: 'At most 10 photos for one expense.' };
    let fields: Record<string, unknown>;
    try { fields = JSON.parse(String(form.get('expense') ?? '{}')) as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'The expense could not be read.' }; }
    for (const f of files) stored.push(await store(f, 'expenses', user.id));
    const data = await door<{ id: string; payer: string; vehicle_name: string | null; total_cents: number; replayed?: boolean; reimbursement_status?: string | null }>(user.id, 'ops_do', 'expense_log', { ...fields, photos: stored }, aal);
    // the same expense sent again (a double tap, a retry): the one already logged comes back; this call's copies are removed
    if (data.replayed) await unstore(stored.map((s) => s.path));
    for (const p of ['/admin/expenses', '/staff/expenses']) revalidatePath(p);
    return { ok: true, data };
  } catch (e) { await unstore(stored.map((s) => s.path)); return fail(e); }
}

/** One ownership permit file with what the permit reader read from it (vin, plate, read as JSON). */
export async function filePermit(form: FormData): Promise<R<{ upload: string; status: 'filed' | 'unmatched'; vehicle_name?: string; matched_by?: string; note?: string | null; suggested_vehicle_id?: string | null }>> {
  let stored: Stored | null = null;
  try {
    const { user, aal } = await me();
    const file = form.get('file');
    stored = await store(file, 'permits');
    let read: unknown = {};
    try { read = JSON.parse(String(form.get('read') ?? '{}')); } catch { read = {}; }
    const data = await door<{ upload: string; status: 'filed' | 'unmatched'; vehicle_name?: string; matched_by?: string; note?: string | null; suggested_vehicle_id?: string | null }>(user.id, 'ops_do', 'permit_file', {
      path: stored.path, mime: stored.mime, sha256: stored.sha256, file_name: file instanceof File ? file.name.slice(0, 200) : null,
      vin: String(form.get('vin') ?? '') || null, plate: String(form.get('plate') ?? '') || null, read }, aal);
    for (const p of ['/admin/ownership-documents', '/staff/ownership-documents']) revalidatePath(p);
    return { ok: true, data };
  } catch (e) { if (stored) await unstore([stored.path]); return fail(e); }
}
