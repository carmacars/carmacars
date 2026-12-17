'use server';
import { revalidatePath } from 'next/cache';
import { DbError } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { assertAdmin } from '@/server/admin/data';
import { door, sessionAal } from '@/server/door';
import { storage, type Bucket } from '@/integrations/storage';
import type { Field } from '@/features/partner-agreements/model';

// Admin > Company documents > a partner rental agreement (REQ-157, migration 5280): the fields placed on its pages, its
// partner, what it applies to and whether bookings use it. Admins only: checked here and again in the database, which
// also checks every field (app.partner_fields_clean).
type R<T = unknown> = ActionResult<T>;
const fail = (e: unknown): R<never> => ({ ok: false, code: 'refused', message: e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : String(e) });
const UUID = /^[0-9a-f-]{36}$/;

export interface PartnerSave {
  document: string; owner: string | null; applies_to: 'all_cars' | 'chosen_bookings'; active: boolean; fields: Field[];
  detected_by: 'text' | 'vision' | 'none'; bookings: string[];
}

export async function partnerAgreementSave(input: PartnerSave): Promise<R<{ id: string; active: boolean; fields: number; bookings: number }>> {
  try {
    if (!UUID.test(input.document) || (input.owner && !UUID.test(input.owner))) return fail('Unknown document.');
    const user = await assertAdmin();
    const aal = await sessionAal();
    // the pages (count and size) come from the PDF stored for the current version, never from the page
    const info = await door<{ version_id: string }>(user.id, 'admin_read', 'partner_rental_agreement', { document: input.document }, aal);
    const f = await door<{ bucket: string; path: string }>(user.id, 'admin_read', 'company_document_file', { version: info.version_id }, aal);
    const bytes = await (await storage()).get(f.bucket as Bucket, f.path);
    if (!bytes) return fail('The PDF is not in storage: upload it again.');
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const pages = pdf.getPages().map((pg) => { const { width, height } = pg.getSize(); return pg.getRotation().angle % 180 ? { w: height, h: width } : { w: width, h: height }; });
    const r = await door<{ id: string; active: boolean; fields: number; bookings: number }>(user.id, 'admin_do', 'partner_rental_save', {
      document: input.document, owner: input.owner || null, applies_to: input.applies_to, active: !!input.active,
      fields: (input.fields ?? []).slice(0, 200), pages,
      detected_by: input.detected_by, bookings: (input.bookings ?? []).map((b) => String(b).trim().toUpperCase()).filter(Boolean).slice(0, 200)
    }, aal);
    revalidatePath(`/admin/company-documents/${input.document}`);
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}
