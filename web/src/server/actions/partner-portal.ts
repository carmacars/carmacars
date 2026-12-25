'use server';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import type { Json } from '@/lib/db/types';
import { DbError, rpc } from '@/lib/db/repo';
import { verifyTurnstile } from '@/integrations/turnstile';
import { storage } from '@/integrations/storage';
import { fieldErrors, partnerInviteSchema, type ActionResult } from '@/features/forms/schemas';
import { requestMeta } from '@/server/request';
import { requireOwnerUser } from '@/server/owner/data';
import { sha256Hex } from '@/server/links';
import { imageSniff } from '@/lib/file-sniff';
import type { PackageInput, PackageResult } from '@/features/signing/PackageSignForm';
import { parsePartnerCsv, readVinList } from '@/features/partner-portal/csv';

// REQ-989 (6433): the partner portal's actions. Every call goes to public.server_partner_portal as the server with the signed-in
// user; the database checks the user is the partner and the car is its own (nothing is taken from the browser on trust).
const SR = { role: 'service_role' as const };
type R<T = null> = ActionResult<T>;
const msg = (e: unknown) => (e instanceof DbError ? e.message : 'Something went wrong. Please try again or call us.');
const PATHS = ['/owner/partner', '/owner/vehicles', '/owner'];

async function portal<T>(action: string, p: Record<string, unknown>): Promise<T> {
  const user = await requireOwnerUser();
  const out = (await rpc('server_partner_portal', { p_by: user.id, p_action: action, p: p as unknown as Json }, SR)) as unknown as T;
  for (const x of PATHS) revalidatePath(x);
  return out;
}
const cents = (v: FormDataEntryValue | null) => { const s = String(v ?? '').replace(/[$,\s]/g, ''); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };

/** A refusal that names its fields; the message is the first one, for a screen that shows only a line (the app). */
const invalid = (e: Record<string, string>): { ok: false; code: 'invalid'; message: string; fieldErrors: Record<string, string> } => ({ ok: false, code: 'invalid', message: Object.values(e)[0]!, fieldErrors: e });
const NOT_MONEY = 'Type an amount in dollars, for example 65.';
/** The three prices a day in cents, or what is wrong with each. */
function prices(get: (k: 'daily' | 'three_day' | 'weekly') => FormDataEntryValue | null) {
  const daily = cents(get('daily')); const multi = cents(get('three_day')); const long = cents(get('weekly'));
  const bad: Record<string, string> = {};
  if (daily == null) bad.daily = 'Enter your price a day.'; else if (!(daily > 0)) bad.daily = NOT_MONEY;
  if (multi != null && !(multi > 0)) bad.three_day = NOT_MONEY;
  if (long != null && !(long > 0)) bad.weekly = NOT_MONEY;
  return { daily, multi, long, bad };
}

/** One car: plate or VIN, year, make, model, colour and the partner's price a day. It waits for CarmaCars' review. */
export async function partnerCarAdd(_: unknown, fd: FormData): Promise<R<{ vehicle_id: string; name: string }>> {
  try {
    const has = (k: string) => String(fd.get(k) ?? '').trim() !== '';
    const { daily, multi, long, bad } = prices((k) => fd.get(k));
    const e: Record<string, string> = {
      ...(has('plate') || has('vin') ? {} : { plate: 'Enter the plate or the VIN.' }), ...(/^(19[89]|20\d)\d$/.test(String(fd.get('year') ?? '').trim()) ? {} : { year: 'Enter the model year, for example 2022.' }),
      ...(has('make') ? {} : { make: 'Enter the make.' }), ...(has('model') ? {} : { model: 'Enter the model.' }), ...bad };
    if (Object.keys(e).length) return invalid(e);
    return { ok: true, data: await portal('car_add', { plate: fd.get('plate'), vin: fd.get('vin'), year: fd.get('year'), make: fd.get('make'), model: fd.get('model'), colour: fd.get('colour'),
      daily_cents: daily, multi_day_cents: multi, long_term_cents: long, note: fd.get('note') }) };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** A spreadsheet of cars (CSV): read here, each row sent on its own; the answer lists each row's result. */
export async function partnerCarsImport(_: unknown, fd: FormData): Promise<R<{ added: number; rows: Array<{ row: number; ok: boolean; name?: string; error?: string }> }>> {
  try {
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) return { ok: false, code: 'invalid', message: 'Choose the CSV file.' };
    if (file.size > 1_000_000) return { ok: false, code: 'invalid', message: 'The file must be under 1 MB.' };
    const parsed = parsePartnerCsv(await file.text());
    if ('error' in parsed) return { ok: false, code: 'invalid', message: parsed.error };
    // the good rows go in; a row the file has wrong is listed with the ones the database refuses
    const bad = parsed.bad.map((b) => ({ ...b, ok: false }));
    if (!parsed.rows.length) return { ok: true, data: { added: 0, rows: bad } };
    const sent = await portal<{ added: number; rows: Array<{ row: number; ok: boolean; name?: string; error?: string }> }>('cars_import', { rows: parsed.rows });
    return { ok: true, data: { ...sent, rows: [...sent.rows, ...bad].sort((a, b) => a.row - b.row) } };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

export async function partnerPrice(vehicleId: string, p: { daily: string; three_day: string; weekly: string; note?: string }): Promise<R> {
  try {
    const { daily, multi, long, bad } = prices((k) => p[k]);
    if (Object.keys(bad).length) return invalid(bad);
    await portal('price', { vehicle_id: vehicleId, base_cents: daily, multi_day_cents: multi, long_term_cents: long, note: p.note ?? null });
    return { ok: true, data: null };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}
export async function partnerPriceWithdraw(id: string): Promise<R> {
  try { await portal('price_withdraw', { id }); return { ok: true, data: null }; } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}
export async function partnerBlock(p: { vehicle_id: string; starts_on: string; ends_on: string; note?: string }): Promise<R> {
  try { await portal('block', p); return { ok: true, data: null }; } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}
export async function partnerUnblock(id: string): Promise<R> {
  try { await portal('unblock', { id }); return { ok: true, data: null }; } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** A policy with its certificate (PDF, JPEG or PNG): the file goes to the private documents bucket under the partner's folder. */
export async function partnerPolicy(_: unknown, fd: FormData): Promise<R> {
  try {
    const money = (k: string) => cents(fd.get(k));
    const e = Object.fromEntries(['liability_limit', 'deductible'].filter((k) => Number.isNaN(money(k))).map((k) => [k, 'Type an amount in dollars.']));
    if (Object.keys(e).length) return invalid(e);
    const user = await requireOwnerUser();
    const desk = (await rpc('server_partner_desk', { p_by: user.id }, SR)) as unknown as { partner: { id: string } };
    let document: Record<string, string> | null = null;
    const file = fd.get('certificate');
    if (file instanceof File && file.size > 0) {
      if (file.size > 15_000_000) return { ok: false, code: 'invalid', message: 'The certificate must be under 15 MB.' };
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      const { jpg, png } = imageSniff(bytes);
      if (!pdf && !jpg && !png) return { ok: false, code: 'invalid', message: 'Use a PDF, JPEG or PNG file.' };
      const mime = pdf ? 'application/pdf' : jpg ? 'image/jpeg' : 'image/png';
      const path = `partners/${desk.partner.id}/insurance/${randomUUID()}.${pdf ? 'pdf' : jpg ? 'jpg' : 'png'}`;
      await (await storage()).put('documents', path, bytes, mime);
      document = { path, sha256: await sha256Hex(bytes), mime };
    }
    await portal('policy', { id: fd.get('id') || null, vehicle_id: fd.get('vehicle_id') || null, insurer: fd.get('insurer'), policy_number: fd.get('policy_number'), holder: fd.get('holder'),
      starts_on: fd.get('starts_on') || null, ends_on: fd.get('ends_on') || null, coverage: fd.get('coverage'), liability_limit_cents: money('liability_limit'),
      deductible_cents: money('deductible'), covers_renters: fd.get('covers_renters') === 'on', document });
    return { ok: true, data: null };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** REQ-1236 (7365): a rental agreement file (PDF, JPEG or PNG) of the partner, under its own folder of the documents bucket. */
export async function partnerAgreementFile(_: unknown, fd: FormData): Promise<R> {
  try {
    const user = await requireOwnerUser();
    const desk = (await rpc('server_partner_desk', { p_by: user.id }, SR)) as unknown as { partner: { id: string } };
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) return { ok: false, code: 'invalid', message: 'Choose the file.' };
    if (file.size > 15_000_000) return { ok: false, code: 'invalid', message: 'The file must be under 15 MB.' };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    const { jpg, png } = imageSniff(bytes);
    if (!pdf && !jpg && !png) return { ok: false, code: 'invalid', message: 'Use a PDF, JPEG or PNG file.' };
    const mime = pdf ? 'application/pdf' : jpg ? 'image/jpeg' : 'image/png';
    const path = `partners/${desk.partner.id}/agreements/${randomUUID()}.${pdf ? 'pdf' : jpg ? 'jpg' : 'png'}`;
    await (await storage()).put('documents', path, bytes, mime);
    await portal('file_save', { kind: 'agreement', title: fd.get('title'), document: { path, sha256: await sha256Hex(bytes), mime } });
    return { ok: true, data: null };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** The VINs pasted, or in a CSV or text file: the good ones are saved and the answer names each line that was not read. */
export async function partnerVinList(_: unknown, fd: FormData): Promise<R<{ saved: number; skipped: string[] }>> {
  try {
    let text = String(fd.get('vins') ?? '');
    const file = fd.get('file');
    if (file instanceof File && file.size > 0) {
      if (file.size > 1_000_000) return { ok: false, code: 'invalid', message: 'The file must be under 1 MB.' };
      text += `\n${await file.text()}`;
    }
    const { vins, skipped } = readVinList(text);
    if (!vins.length) return { ok: false, code: 'invalid', message: 'No VIN found. A VIN is 17 letters and digits (no I, O or Q).' };
    await portal('file_save', { kind: 'vin_list', vins, title: fd.get('title') });
    return { ok: true, data: { saved: vins.length, skipped } };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

export async function partnerFileRemove(id: string): Promise<R> {
  try { await portal('file_remove', { id }); return { ok: true, data: null }; } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** How the partner keeps track of availability, and where we find it. */
export async function partnerAvailability(_: unknown, fd: FormData): Promise<R> {
  try { await portal('availability', { method: fd.get('method'), detail: fd.get('detail') }); return { ok: true, data: null }; } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}

/** The partner's side of a booking agreement, with the signing session's drawn signature (the same steps as every portal signature). */
export async function partnerSignBooking(spec: { id: string; sha: string; title: string }, input: PackageInput): Promise<PackageResult> {
  try {
    const e = input.esign;
    if (!e?.session || e.method !== 'drawn' || !e.drawnPath) return { ok: false, code: 'invalid', message: 'Finish the signing steps and draw your signature.', fieldErrors: { signature: 'Draw your signature.' } };
    const meta = await requestMeta();
    await portal('sign', { id: spec.id, document_sha256: spec.sha, drawn_signature: e.drawnPath, signer_name: e.typedName ?? null, ip: meta.ip, user_agent: meta.userAgent,
      consent_text: `I sign ${spec.title} for my company, as the car's owner. My drawn signature is my signature.` });
    return { ok: true, data: { signed: 1, next: '/owner/partner?tab=agreements', message: 'Signed. Your signature is recorded with the time and your device.' } };
  } catch (err) { return { ok: false, code: 'refused', message: msg(err) }; }
}

/** The invite page: the company registers (after Turnstile), the sign-in is made by the Admin who made the link, the link is spent. */
export async function claimPartnerInvite(token: string, _: unknown, fd: FormData): Promise<R<{ email: string }>> {
  const parsed = partnerInviteSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fieldErrors(parsed.error) };
  const meta = await requestMeta();
  if (!(await verifyTurnstile(typeof fd.get('cf-turnstile-response') === 'string' ? String(fd.get('cf-turnstile-response')) : null, meta.ip))) {
    return { ok: false, code: 'turnstile', message: 'We could not confirm you are not a bot. Reload the page and try again.' };
  }
  try {
    const c = (await rpc('server_partner_invite_claim', { p_token: token, p: parsed.data as unknown as Json, p_ip: meta.ip ?? undefined }, SR)) as unknown as
      { owner_id: string; admin_id: string; email: string; full_name: string };
    const { inviteAs } = await import('@/server/invite');
    const made = await inviteAs(c.admin_id, { role: 'owner', owner_id: c.owner_id, email: c.email, full_name: c.full_name });
    if (!made.ok) return { ok: false, code: 'refused', message: made.message ?? 'We could not make your sign-in. Call us.' };
    await rpc('server_partner_invite_done', { p_token: token, p_user: made.data.user_id }, SR);
    return { ok: true, data: { email: c.email } };
  } catch (e) { return { ok: false, code: 'refused', message: msg(e) }; }
}
