'use server';
import { revalidatePath } from 'next/cache';
import { DbError } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { mergeParsed, parseClaimText, type Parsed } from '@/features/insurance/model';

// Insurance replacements (migration 5120), through the staff door (ops_do). The database decides who may do what (an
// Admin, Finance or customer service; money: Finance or an Admin) and checks everything again; its refusal is shown as
// written.
type R<T = unknown> = ActionResult<T>;
const fail = (e: unknown): R<never> => ({ ok: false, code: 'refused', message: e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Something went wrong.' });
async function me() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  return { user, aal: await sessionAal() };
}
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

const AI_SCHEMA = { type: 'object', properties: {
  renter_name: { type: 'string' }, renter_phone: { type: 'string' }, renter_email: { type: 'string' }, claim_number: { type: 'string' }, insurer_name: { type: 'string' },
  adjuster_name: { type: 'string' }, adjuster_email: { type: 'string' }, adjuster_phone: { type: 'string' }, pickup_date: { type: 'string' }, return_date: { type: 'string' },
  authorized_days: { type: 'integer' }, daily_rate_cents: { type: 'integer' }, car_year: { type: 'integer' }, car_make: { type: 'string' }, car_model: { type: 'string' }, car_plate: { type: 'string' } } };
const AI_SYSTEM = 'You read an email or notice from an auto insurer about a replacement rental car. Answer in JSON with only what the text clearly says: renter_name (the insured or claimant), renter_phone, renter_email, claim_number, insurer_name, adjuster_name, adjuster_email, adjuster_phone, pickup_date and return_date (YYYY-MM-DD), authorized_days, daily_rate_cents (the rate a day in cents), car_year, car_make, car_model, car_plate. Leave out anything not said. Never guess.';

/** Paste text: the rules first (pure, model.ts), then the AI for what they left empty. Nothing is saved: the form shows
 *  what was found for the person to check and use. */
export async function insuranceParse(text: string, insurers: string[]): Promise<R<{ found: Parsed; ai: boolean }>> {
  try {
    const { user, aal } = await me();
    // the AI read is for those who work insurance replacements (an Admin, Finance or customer service): the database says
    await door(user.id, 'ops_read', 'insurer_may', {}, aal);
    const t = String(text ?? '').slice(0, 12_000);
    if (t.trim().length < 10) return { ok: false, code: 'refused', message: 'Paste the adjuster\'s email or the claim notice first.' };
    const rules = parseClaimText(t, insurers.slice(0, 200));
    let ai = false;
    let found = rules;
    try {
      const { textGenerator } = await import('@/integrations/llm');
      const gen = await textGenerator(undefined, 20_000);
      const r = await gen.generate<Record<string, unknown>>({ task: 'claim_read', maxOutputTokens: 300, temperature: 0, schema: AI_SCHEMA, system: AI_SYSTEM, prompt: `<text>\n${t}\n</text>` });
      if (r.ok && r.data && typeof r.data === 'object') { found = mergeParsed(rules, r.data); ai = JSON.stringify(found) !== JSON.stringify(rules); }
    } catch { /* the rules' reading stands */ }
    return { ok: true, data: { found, ai } };
  } catch (e) { return fail(e); }
}

/** REQ-694 (5562): fax a version of the insurer estimate or invoice (the one last sent when none is named). The PDF goes to the
 *  fax provider as a signed link (7 days, the same as the emailed one); the answer is kept like an email send and written to
 *  the rental's history. Finance or an Admin. */
export async function insuranceFax(p: { booking: string; to: string; version?: number }): Promise<R<{ version: number; to: string; status: string }>> {
  try {
    const { user } = await me();
    const { faxProvider, faxNumber } = await import('@/integrations/fax');
    const { rpc } = await import('@/lib/db/repo');
    const { signToken } = await import('@/server/links');
    const { siteUrl } = await import('@/lib/site');
    const to = faxNumber(p.to);
    if (!to) return { ok: false, code: 'invalid', message: 'Type the fax number with its area code, for example (416) 555-0123.' };
    const provider = faxProvider();
    if (!provider.ready) return { ok: false, code: 'refused', message: 'Fax is not set up yet: the fax account (FAX_PROVIDER and its keys) is added in the site settings by the owner.' };
    const SR = { role: 'service_role' as const };
    const pre = (await rpc('server_insurer_fax_prepare', { p_by: user.id, p_booking: p.booking, p_version: p.version }, SR)) as unknown as { booking_id: string; invoice_id: string; version: number };
    const token = await signToken('doc', { k: 'insurer_invoice', key: `${pre.invoice_id}:v${pre.version}` }, 7 * 86400);
    const r = await provider.send({ to, mediaUrl: `${siteUrl()}/d/${encodeURIComponent(token)}` });
    await rpc('server_insurer_fax_record', { p_by: user.id, p_booking: pre.booking_id, p_invoice: pre.invoice_id, p_version: pre.version, p_to: to, p_provider: provider.name,
      p_provider_id: r.id ?? '', p_status: r.status, p_error: r.error ?? '' }, SR);
    for (const x of PAGES) revalidatePath(x, 'layout');
    if (!r.ok) return { ok: false, code: 'refused', message: `The fax was not sent: ${r.error ?? 'the provider refused it'}.` };
    return { ok: true, data: { version: pre.version, to, status: r.status } };
  } catch (e) { return fail(e); }
}

/** REQ-694: how a fax goes: by the fax account (FAX_PROVIDER set up) or by hand through a free fax site; and the last number used. */
export async function insuranceFaxInfo(booking: string): Promise<R<{ auto: boolean; last_to: string | null }>> {
  try {
    const { user } = await me();
    const { faxProvider } = await import('@/integrations/fax');
    const { rpc } = await import('@/lib/db/repo');
    const pre = (await rpc('server_insurer_fax_prepare', { p_by: user.id, p_booking: booking }, { role: 'service_role' })) as unknown as { last_to: string | null };
    return { ok: true, data: { auto: faxProvider().ready, last_to: pre.last_to ?? null } };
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
