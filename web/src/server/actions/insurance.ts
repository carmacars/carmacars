'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { door } from '@/server/door';
import { parseClaimText, type Parsed } from '@/features/insurance/model';
import { fail, me } from './common';

// Insurance replacements (migration 5120), through the staff door (ops_do). The database decides who may do what (an
// Admin, Finance or customer service; money: Finance or an Admin) and checks everything again; its refusal is shown as
// written.
type R<T = unknown> = ActionResult<T>;
const PAGES = ['/admin/insurance-replacements', '/staff/insurance-replacements', '/admin/insurers', '/admin/bookings', '/staff/bookings'];

export type InsuranceAction = 'insurer_rental_create' | 'insurer_rental_update' | 'insurer_rental_extend' | 'insurer_invoice_save' | 'insurer_invoice_send' | 'insurer_money' | 'draft_restore';

/** One write of Insurance replacements; the pages it changes are drawn again. */
export async function insuranceDo<T = Record<string, unknown>>(action: InsuranceAction, p: Record<string, unknown>): Promise<R<T>> {
  try {
    const { user, aal } = await me();
    const data = await door<T>(user.id, 'ops_do', action, p, aal);
    for (const x of PAGES) revalidatePath(x, 'layout');
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

/** Paste text: the rules first (pure, model.ts), no model (REQ-834). Nothing is saved: the form shows
 *  what was found for the person to check and use. */
export async function insuranceParse(text: string, insurers: string[]): Promise<R<{ found: Parsed; ai: boolean }>> {
  try {
    const { user, aal } = await me();
    // the read is for those who work insurance replacements (an Admin, Finance or customer service): the database says
    await door(user.id, 'ops_read', 'insurer_may', {}, aal);
    const t = String(text ?? '').slice(0, 12_000);
    if (t.trim().length < 10) return { ok: false, code: 'refused', message: 'Paste the adjuster\'s email or the claim notice first.' };
    const rules = parseClaimText(t, insurers.slice(0, 200));
    const found = rules;
    const ai = false;
    return { ok: true, data: { found, ai } };
  } catch (e) { return fail(e); }
}

/** REQ-694: the last fax number used for this rental (faxes go by hand through a free fax site; REQ-689: no paid fax). */
export async function insuranceFaxInfo(booking: string): Promise<R<{ last_to: string | null }>> {
  try {
    const { user } = await me();
    const { rpc } = await import('@/lib/db/repo');
    const pre = (await rpc('server_insurer_fax_prepare', { p_by: user.id, p_booking: booking }, { role: 'service_role' })) as unknown as { last_to: string | null };
    return { ok: true, data: { last_to: pre.last_to ?? null } };
  } catch (e) { return fail(e); }
}

/** REQ-694: the person sent the fax themselves through a free fax site: kept like an email send and written to the history. */
export async function insuranceFaxMarked(p: { booking: string; to: string; version: number }): Promise<R<{ version: number; to: string }>> {
  try {
    const { user } = await me();
    const { faxNumber } = await import('@/integrations/fax/number');
    const { rpc } = await import('@/lib/db/repo');
    const to = faxNumber(p.to);
    if (!to) return { ok: false, code: 'invalid', message: 'Type the fax number with its area code, for example (416) 555-0123.' };
    const SR = { role: 'service_role' as const };
    const pre = (await rpc('server_insurer_fax_prepare', { p_by: user.id, p_booking: p.booking, p_version: p.version }, SR)) as unknown as { booking_id: string; invoice_id: string; version: number };
    await rpc('server_insurer_fax_record', { p_by: user.id, p_booking: pre.booking_id, p_invoice: pre.invoice_id, p_version: pre.version, p_to: to, p_provider: 'manual', p_provider_id: '', p_status: 'sent', p_error: '' }, SR);
    for (const x of PAGES) revalidatePath(x, 'layout');
    return { ok: true, data: { version: pre.version, to } };
  } catch (e) { return fail(e); }
}
