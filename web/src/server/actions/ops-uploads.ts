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
export async function logExpense(form: FormData): Promise<R<{ id: string; payer: string; vehicle_name: string | null; total_cents: number; reimbursement_status?: string | null; owner_charge?: { invoice_number: string | null; charge_cents: number | null } }>> {
  const stored: Stored[] = [];
  try {
    const { user, aal } = await me();
    const files = form.getAll('photos');
    if (!files.length) return { ok: false, code: 'invalid', message: 'Add at least one photo of the receipt.' };
    if (files.length > 10) return { ok: false, code: 'invalid', message: 'At most 10 photos for one expense.' };
    let fields: Record<string, unknown>;
    try { fields = JSON.parse(String(form.get('expense') ?? '{}')) as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'The expense could not be read.' }; }
    for (const f of files) stored.push(await store(f, 'expenses', user.id));
    // REQ-977 (6463): a receipt sent in by email or text is logged from here; its waiting item closes with the expense
    const inbox = typeof fields.inbox_id === 'string' ? fields.inbox_id : null;
    delete fields.inbox_id;
    const data = await door<{ id: string; payer: string; vehicle_name: string | null; total_cents: number; replayed?: boolean; reimbursement_status?: string | null; owner_charge?: { invoice_number: string | null; charge_cents: number | null } }>(user.id, 'ops_do', 'expense_log', { ...fields, photos: stored }, aal);
    if (inbox) await door(user.id, 'ops_do', 'receipt_inbox_done', { id: inbox, expense_entry_id: data.id }, aal);
    // the same expense sent again (a double tap, a retry): the one already logged comes back; this call's copies are removed
    if (data.replayed) await unstore(stored.map((s) => s.path));
    for (const p of ['/admin/expenses', '/staff/expenses']) revalidatePath(p);
    return { ok: true, data };
  } catch (e) { await unstore(stored.map((s) => s.path)); return fail(e); }
}

/** on_file (7561): this same file is on its car already; already: it is not stored again. */
type PermitFiled = { upload?: string; status: 'filed' | 'unmatched' | 'on_file'; already?: boolean; vehicle_name?: string; matched_by?: string; note?: string | null; suggested_vehicle_id?: string | null };
/** One ownership permit file with what the permit reader read from it (vin, plate, read as JSON). */
export async function filePermit(form: FormData): Promise<R<PermitFiled>> {
  let stored: Stored | null = null;
  try {
    const { user, aal } = await me();
    const file = form.get('file');
    stored = await store(file, 'permits');
    let read: unknown = {};
    try { read = JSON.parse(String(form.get('read') ?? '{}')); } catch { read = {}; }
    const data = await door<PermitFiled>(user.id, 'ops_do', 'permit_file', {
      path: stored.path, mime: stored.mime, sha256: stored.sha256, file_name: file instanceof File ? file.name.slice(0, 200) : null,
      vin: String(form.get('vin') ?? '') || null, plate: String(form.get('plate') ?? '') || null, read }, aal);
    if (data.already) await unstore([stored.path]);
    for (const p of ['/admin/ownership-documents', '/staff/ownership-documents']) revalidatePath(p);
    return { ok: true, data };
  } catch (e) { if (stored) await unstore([stored.path]); return fail(e); }
}

/** REQ-977 (6463): the photo of a receipt sent in by email or text, for the person who may log it (as a data URL: under 1 MB). */
export async function receiptInboxPhoto(id: string): Promise<R<{ data_url: string; name: string }>> {
  try {
    const { user, aal } = await me();
    const [row] = await door<Array<{ photo_path: string; mime: string }>>(user.id, 'ops_read', 'receipt_inbox', { id }, aal);
    if (!row) return { ok: false, code: 'not_found', message: 'That receipt is not waiting any more.' };
    const { storage } = await import('@/integrations/storage');
    const bytes = await (await storage()).get('documents', row.photo_path);
    if (!bytes) return { ok: false, code: 'not_found', message: 'The photo could not be found.' };
    return { ok: true, data: { data_url: `data:${row.mime};base64,${Buffer.from(bytes).toString('base64')}`, name: row.photo_path.split('/').pop() ?? 'receipt.jpg' } };
  } catch (e) { return fail(e); }
}

/** REQ-1024: one file for a rideshare documents request: the insurance slip, the safety certificate or another document (form: file, request, kind, booking). */
export async function uploadRideshareFile(form: FormData): Promise<R<{ document_id: string; kind: string }>> {
  let stored: Stored | null = null;
  try {
    const { user, aal } = await me();
    const file = form.get('file');
    stored = await store(file, 'rideshare');
    const data = await door<{ document_id: string; kind: string }>(user.id, 'ops_do', 'rideshare_docs_file', {
      request: String(form.get('request') ?? ''), kind: String(form.get('kind') ?? ''), path: stored.path, mime: stored.mime, sha256: stored.sha256,
      file_name: file instanceof File ? file.name.slice(0, 200) : null }, aal);
    for (const p of ['/admin/bookings', '/staff/bookings']) revalidatePath(`${p}/${String(form.get('booking') ?? '')}/rideshare`);
    return { ok: true, data };
  } catch (e) { if (stored) await unstore([stored.path]); return fail(e); }
}

/** REQ-1024: the request's files are uploaded: it is ready, its To do closes and the renter is emailed. */
export async function markRideshareReady(request: string, booking: string): Promise<R<null>> {
  try {
    const { user, aal } = await me();
    await door(user.id, 'ops_do', 'rideshare_docs_ready', { request }, aal);
    for (const p of ['/admin/bookings', '/staff/bookings']) revalidatePath(`${p}/${booking}/rideshare`);
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** REQ-1340 (7555): a supplier's quote from the form (JSON in "quote"), with the PDF or photo it was read from. It is saved unverified. */
export async function saveSupplierQuote(form: FormData): Promise<R<{ id: string; item_id: string }>> {
  let stored: Stored | null = null;
  try {
    const { user, aal } = await me();
    let quote: Record<string, unknown>;
    try { quote = JSON.parse(String(form.get('quote') ?? '{}')) as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'The quote could not be read.' }; }
    const file = form.get('file');
    if (file) stored = await store(file, 'quotes', user.id);
    const source = String(form.get('source') ?? 'manual');
    const data = await door<{ id: string; item_id: string }>(user.id, 'admin_do', 'supplier_quote_save', { ...quote, _source: source, file: stored }, aal);
    revalidatePath('/admin/supplier-quotes');
    return { ok: true, data };
  } catch (e) { if (stored) await unstore([stored.path]); return fail(e); }
}
