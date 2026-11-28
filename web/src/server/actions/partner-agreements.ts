'use server';
import { revalidatePath } from 'next/cache';
import { DbError } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { assertAdmin } from '@/server/admin/data';
import { door, sessionAal } from '@/server/door';
import type { Field, PageSize } from '@/features/partner-agreements/model';

// Admin > Company documents > a partner rental agreement (REQ-157, migration 5280): the fields placed on its pages, its
// partner, what it applies to and whether bookings use it. Admins only: checked here and again in the database, which
// also checks every field (app.partner_fields_clean).
type R<T = unknown> = ActionResult<T>;
const fail = (e: unknown): R<never> => ({ ok: false, code: 'refused', message: e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : String(e) });
const UUID = /^[0-9a-f-]{36}$/;

export interface PartnerSave {
  document: string; owner: string | null; applies_to: 'all_cars' | 'chosen_bookings'; active: boolean; fields: Field[]; pages: PageSize[];
  detected_by: 'text' | 'vision' | 'none'; bookings: string[];
}

export async function partnerAgreementSave(input: PartnerSave): Promise<R<{ id: string; active: boolean; fields: number; bookings: number }>> {
  try {
    if (!UUID.test(input.document) || (input.owner && !UUID.test(input.owner))) return fail('Unknown document.');
    const user = await assertAdmin();
    const r = await door<{ id: string; active: boolean; fields: number; bookings: number }>(user.id, 'admin_do', 'partner_rental_save', {
      document: input.document, owner: input.owner || null, applies_to: input.applies_to, active: !!input.active,
      fields: (input.fields ?? []).slice(0, 200), pages: (input.pages ?? []).slice(0, 60).map((p) => ({ w: Number(p.w), h: Number(p.h) })),
      detected_by: input.detected_by, bookings: (input.bookings ?? []).map((b) => String(b).trim().toUpperCase()).filter(Boolean).slice(0, 200)
    }, await sessionAal());
    revalidatePath(`/admin/company-documents/${input.document}`);
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}
