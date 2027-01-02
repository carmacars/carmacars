'use server';
import { PAY_FORM } from '@/features/app-words/owner-money';
import type { Json } from '@/lib/db/types';
import { revalidatePath } from 'next/cache';
import { DbError, rpc } from '@/lib/db/repo';
import { fakeOnly, payments } from '@/integrations/payments';
import { storage } from '@/integrations/storage';
import type { ActionResult } from '@/features/forms/schemas';
import { readToken, sha256Hex, signToken } from '@/server/links';
import { NOT_ARRIVED } from '@/features/uploads/send-file';
import { encryptField, PAYOUT_KEY_VERSION } from '@/server/crypto';
import { ownerHome, requireOwnerUser } from '@/server/owner/data';
import { requireAdmin } from '@/server/admin/data';
import { plateProblem } from '@/features/vehicles/plate';
import { door } from '@/server/door';
import { invoiceFacts, invoiceIdFor, invoiceIntent, settleInvoiceIntent, type InvoiceSettle, type StartedInvoicePayment } from '@/server/owner/payment';
import { bankProblem, debitSetupRefusal, type DebitBank } from '@/features/owner/debit-rules';
import { startDebitSetup } from '@/server/owner/debit';
import { cardStartFailed } from '@/server/card-provider';
import { cardStarted } from '@/server/portal/intent-key';
import { settleOwnerCardSave, startOwnerCardSave } from '@/server/owner/card';

// Every owner action: a server action run for the signed-in user. The database checks again that
// the user is the owner of what is touched (p_by); nothing is taken from the browser on trust.
const SR = { role: 'service_role' as const };
type R<T = null> = ActionResult<T>;
const fail = (message: string, code = 'refused'): { ok: false; code: string; message: string } => ({ ok: false, code, message });
const dbMessage = (e: unknown, fallback = 'Something went wrong. Please try again or call us.') => (e instanceof DbError ? e.message : fallback);
const invalid = (fieldErrors: Record<string, string>, message = 'Check the highlighted fields.') => ({ ok: false as const, code: 'invalid', message, fieldErrors });

async function owner() {
  const user = await requireOwnerUser();
  const home = await ownerHome(user);
  if (!home) throw new DbError('This account is not an owner account.', '42501');
  return { user, home };
}

// ---------------------------------------------------------------- REQ-1023 (6541): combine my open invoices into one, or split one I combined
export async function combineMyInvoices(action: 'combine' | 'split', id?: string): Promise<R<{ invoice_number: string }>> {
  try {
    const { user } = await owner();
    const r = (await rpc('server_owner_invoice_combine', { p_by: user.id, p: { action, ...(id ? { id } : {}) } }, SR)) as { invoice_number: string };
    revalidatePath('/owner/money'); revalidatePath('/owner');
    return { ok: true, data: { invoice_number: r.invoice_number } };
  } catch (e) { return fail(dbMessage(e)); }
}

// 6613: take my open invoices off my payout, or pay them first and get the full payout
export async function setPayoutChoice(choice: 'deduct' | 'pay_first'): Promise<R> {
  try {
    const { user } = await owner();
    await rpc('server_owner_payout_choice', { p_by: user.id, p_choice: choice }, SR);
    revalidatePath('/owner/money'); revalidatePath('/owner');
    return { ok: true, data: null };
  } catch (e) { return fail(dbMessage(e)); }
}

// ---------------------------------------------------------------- paying an invoice
async function myInvoice(number: string, userId: string) {
  const id = await invoiceIdFor(number);
  if (!id) throw new DbError('Invoice not found', 'P0002');
  return invoiceFacts(id, userId);
}

export async function startInvoicePayment(number: string): Promise<R<StartedInvoicePayment>> {
  try {
    const { user, home } = await owner();
    const f = await myInvoice(number, user.id);
    if (f.owner_id !== home.owner.id) return fail('Invoice not found');
    if (f.status === 'paid') return fail('This invoice is paid. Thank you.', 'paid');
    if (f.pending) return fail('A payment for this invoice is already processing. We will email you when it clears.', 'pending');
    if (!f.payable) return fail('This invoice cannot be paid online. Call us and we will help.', 'not_payable');
    let i = await invoiceIntent(f);
    // REQ-1475: paid on an earlier visit and our recording failed: recorded now, never asked for twice
    for (let n = 0; n < 5 && (i.status === 'succeeded' || i.status === 'processing'); n++) {
      const s = await settleInvoiceIntent(i.id, user.id).catch(() => null);
      if (!s) return fail(PAY_FORM.unconfirmed, 'pending');
      revalidatePath(`/owner/invoices/${number}`);
      if (!s.ok) return fail(s.message);
      if (s.status === 'pending') return fail('A payment for this invoice is already processing. We will email you when it clears.', 'pending');
      const now = await myInvoice(number, user.id);
      if (now.status === 'paid' || now.balance_cents <= 0) return fail('This invoice is paid. Thank you.', 'paid');
      i = await invoiceIntent(now, i.id);
    }
    const p = await payments();
    const s = cardStarted(p.name, i);
    if (!s.ok) return s;
    return { ok: true, data: { ...s.data, ownerName: home.owner.owner_type === 'corporation' ? home.owner.corporation_name ?? home.owner.legal_name : home.owner.legal_name, ownerEmail: home.owner.email ?? user.email } };
  } catch (e) { return fail(await cardStartFailed(e, `/owner/invoices/${number}`, 'startInvoicePayment')); }
}

async function ownIntent(number: string, intentId: string) {
  const { user } = await owner();
  const f = await myInvoice(number, user.id);
  const i = await (await payments()).retrieveIntent(intentId);
  if (i.metadata.owner_invoice_id !== f.id) throw new DbError('This payment is not for this invoice.', '42501');
  return { user, f };
}

/** Fake adapter only: what the processor's card frame does in the browser. */
export async function fakeConfirmInvoiceCard(number: string, intentId: string, card: { number: string; name: string; exp: string }): Promise<R<{ status: string; error: string | null }>> {
  const fake = await fakeOnly();
  if (!fake) return fail('Not available.');
  try {
    await ownIntent(number, intentId);
    const [mm, yy] = (card.exp ?? '').split('/').map((x) => Number(x.trim()));
    if (!mm || mm > 12 || !yy) return invalid({ exp: 'Use MM / YY.' }, 'Check the expiry date (MM / YY).');
    const r = await fake.confirm(intentId, { number: card.number, name: card.name, expMonth: mm, expYear: 2000 + (yy % 100) });
    return { ok: true, data: { status: r.status, error: r.lastError } };
  } catch (e) { return fail(dbMessage(e)); }
}

export async function finalizeInvoicePayment(number: string, intentId: string): Promise<R<InvoiceSettle>> {
  try {
    const { user } = await ownIntent(number, intentId);
    const r = await settleInvoiceIntent(intentId, user.id);
    revalidatePath(`/owner/invoices/${number}`); revalidatePath('/owner/money'); revalidatePath('/owner');
    return { ok: true, data: r };
  } catch (e) { return fail(dbMessage(e)); }
}

// ---------------------------------------------------------------- the pre-authorized debit for the monthly fees (REQ-792)
/** Banking > Set up pre-authorized debit: the bank account goes to Airwallex once (never kept here) and is saved as the debit method. */
export async function setUpDebit(bank: DebitBank): Promise<R<{ active: boolean; message: string }>> {
  try {
    const { user } = await owner();
    const problem = bankProblem(bank);
    if (problem) return invalid({}, problem);
    const r = await startDebitSetup(user.id, bank);
    if (!r.ok) return fail(r.message);
    revalidatePath('/owner/account'); revalidatePath('/owner');
    return { ok: true, data: { active: r.active, message: r.message } };
  } catch (e) {
    if (e instanceof DbError) return fail(dbMessage(e));
    // REQ-1152: the real reason goes to the site's errors (Admin), the owner gets a reason they can act on
    const r = debitSetupRefusal(e);
    await rpc('server_error_log', { p: { path: '/owner/account', message: r.log } }, { ...SR, skipViewAs: true }).catch(() => null);
    if (r.notOffered) {
      await rpc('server_owner_debit_refused', { p_reason: r.log }, { ...SR, skipViewAs: true }).catch(() => null);
      revalidatePath('/owner/account');
    }
    return fail(r.owner);
  }
}

// ---------------------------------------------------------------- the card on file for the fees (REQ-928)
/** Banking > Save a card: the zero-dollar Airwallex payment that saves the card (the shared card form, features/money/CardPayForm). */
export async function startOwnerCard(): Promise<R<{ provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number }>> {
  try {
    const { user } = await owner();
    const r = await startOwnerCardSave(user.id);
    if (!r.ok) return fail(r.message, 'card_off');
    return cardStarted(r.provider, { id: r.intentId, clientSecret: r.clientSecret, amountCents: 0 });
  } catch (e) { return fail(await cardStartFailed(e, '/owner/account', 'startOwnerCard', 'The card form could not open. Try again in a moment, or call us.')); }
}

/** Fake adapter only: what the processor's card frame does in the browser. */
export async function fakeConfirmOwnerCard(_id: string, intentId: string, card: { number: string; name: string; exp: string }): Promise<R<{ status: string; error: string | null }>> {
  const fake = await fakeOnly();
  if (!fake) return fail('Not available.');
  try {
    const { home } = await owner();
    const i = await (await payments()).retrieveIntent(intentId);
    if (i.metadata.purpose !== 'owner_card_setup' || i.metadata.owner_id !== home.owner.id) return fail('This card set-up is not yours.');
    const [mm, yy] = (card.exp ?? '').split('/').map((x) => Number(x.trim()));
    if (!mm || mm > 12 || !yy) return invalid({ exp: 'Use MM / YY.' }, 'Check the expiry date (MM / YY).');
    const r = await fake.confirm(intentId, { number: card.number, name: card.name, expMonth: mm, expYear: 2000 + (yy % 100) });
    return { ok: true, data: { status: r.status, error: r.lastError } };
  } catch (e) { return fail(dbMessage(e)); }
}

export async function finishOwnerCard(_id: string, intentId: string): Promise<R<{ ok: true; status: string; message?: string | null } | { ok: false; message: string }>> {
  try {
    const { user } = await owner();
    const r = await settleOwnerCardSave(intentId, user.id);
    revalidatePath('/owner/account'); revalidatePath('/owner');
    if (r.status === 'failed') return { ok: true, data: { ok: false, message: r.message ?? 'The card was not saved.' } };
    return { ok: true, data: { ok: true, status: r.status === 'saved' ? 'succeeded' : 'pending', message: r.message ?? null } };
  } catch (e) { return fail(dbMessage(e, 'The card was confirmed but could not be saved. Call us and we will check it.')); }
}

// ---------------------------------------------------------------- banking, profile, exit, own booking
export interface PayoutInput { method: 'bank_transfer' | 'e_transfer'; account_holder?: string; institution_no?: string; transit_no?: string; account_no?: string; e_transfer_email?: string }

// The checks and the stored values of a payout account, shared by the owner's form and the Admin's (REQ-1262):
// the account number is encrypted here and never kept in clear.
async function payoutValues(p: PayoutInput): Promise<{ fe: Record<string, string>; values: Json | null }> {
  const fe: Record<string, string> = {};
  if (p.method === 'bank_transfer') {
    if (!/^\d{3}$/.test(p.institution_no ?? '')) fe.institution_no = 'The institution number is 3 digits.';
    if (!/^\d{5}$/.test(p.transit_no ?? '')) fe.transit_no = 'The transit number is 5 digits.';
    if (!/^\d{7,12}$/.test((p.account_no ?? '').replace(/\s/g, ''))) fe.account_no = 'The account number is 7 to 12 digits.';
  } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.e_transfer_email ?? '')) fe.e_transfer_email = 'Enter the email address for e-Transfers.';
  if (Object.keys(fe).length) return { fe, values: null };
  const account = (p.account_no ?? '').replace(/\s/g, '');
  return { fe, values: p.method === 'bank_transfer'
    ? { method: 'bank_transfer', account_holder: p.account_holder?.trim() || null, institution_no: p.institution_no ?? null, transit_no: p.transit_no ?? null,
        account_no: await encryptField(account), account_last4: account.slice(-4), key_version: PAYOUT_KEY_VERSION }
    : { method: 'e_transfer', e_transfer_email: p.e_transfer_email?.trim() ?? null } };
}

export async function submitPayoutAccount(p: PayoutInput): Promise<R> {
  try {
    const { fe, values } = await payoutValues(p);
    if (!values) return invalid(fe);
    const { user } = await owner();
    await rpc('owner_submit_payout_account', { p_by: user.id, p: values }, SR);
    revalidatePath('/owner/account');
    return { ok: true, data: null };
  } catch (e) { return fail(dbMessage(e)); }
}

/** REQ-1262 (7356): an Admin saves an owner's payout account from the Admin owner page (a shareholder with no owner
 *  sign-in enters it there once). The database checks the Admin again. */
export async function adminSavePayoutAccount(ownerId: string, p: PayoutInput): Promise<R> {
  try {
    const { fe, values } = await payoutValues(p);
    if (!values) return invalid(fe);
    const { user } = await requireAdmin(`/admin/owners/${ownerId}`);
    await rpc('admin_owner_payout_account', { p_by: user.id, p_owner: ownerId, p: values }, SR);
    revalidatePath(`/admin/owners/${ownerId}`);
    return { ok: true, data: null };
  } catch (e) { return fail(dbMessage(e)); }
}

export interface OwnerProfileInput { email: string; phone: string; address_line1: string; address_line2?: string; city: string; province: string; postal_code: string; hst_number?: string;
  /** REQ-1456: a detail still missing on file; the database takes it only then */ licence_number?: string; date_of_birth?: string; corporation_name?: string; corporation_number?: string; signing_officer_name?: string; signing_officer_title?: string }
export async function saveOwnerProfile(p: OwnerProfileInput): Promise<R> {
  const fe: Record<string, string> = {};
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email ?? '')) fe.email = 'Enter an email address.';
  const digits = (p.phone ?? '').replace(/[^\d+]/g, '');
  const phone = digits.startsWith('+') ? digits : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith('1') ? `+${digits}` : digits;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) fe.phone = 'Enter a phone number, for example 647-555-0142.';
  for (const k of ['address_line1', 'city', 'province', 'postal_code'] as const) if (!String(p[k] ?? '').trim()) fe[k] = 'Required.';
  if (p.hst_number && !/^\d{9}RT\d{4}$/i.test(p.hst_number.replace(/\s/g, ''))) fe.hst_number = 'An HST number looks like 123456789RT0001.';
  if (p.licence_number?.trim() && !/^[A-Z0-9][A-Z0-9 -]{4,24}$/i.test(p.licence_number.trim())) fe.licence_number = 'Enter the number as it is on the card.';
  if (p.date_of_birth && !/^\d{4}-\d{2}-\d{2}$/.test(p.date_of_birth)) fe.date_of_birth = 'Enter the date of birth.';
  if (Object.keys(fe).length) return invalid(fe);
  try {
    const { user } = await owner();
    await rpc('owner_save_profile', { p_by: user.id, p: { ...p, phone, hst_number: p.hst_number?.replace(/\s/g, '') || null } }, SR);
    revalidatePath('/owner/account');
    return { ok: true, data: null };
  } catch (e) { return fail(dbMessage(e)); }
}

export async function giveExitNotice(vehicleId: string, reason: string, returnTo: string, confirmed: boolean): Promise<R<{ exit_date: string; retransfer_fees_paid_by: string }>> {
  if (!confirmed) return invalid({ confirm: 'Tick the box to confirm.' });
  try {
    const { user, home } = await owner();
    if (!home.vehicles.some((v) => v.vehicle_id === vehicleId)) return fail('Vehicle not found');
    const r = (await rpc('owner_give_exit_notice', { p_by: user.id, p_vehicle: vehicleId, p: { reason: reason.trim().slice(0, 500), return_registration_to: returnTo.trim().slice(0, 300) } }, SR)) as unknown as { exit_date: string; retransfer_fees_paid_by: string };
    revalidatePath('/owner'); revalidatePath(`/owner/vehicles/${vehicleId}`);
    return { ok: true, data: r };
  } catch (e) { return fail(dbMessage(e)); }
}

/** REQ-172 (5322): the owner asks CarmaCars to buy one of their cars; the database checks the car is theirs, starts the
 *  2-month notice, raises the Admin To do and sends both emails. */
export async function requestBuyout(vehicleId: string, note: string, confirmed: boolean): Promise<R<{ closes_by: string }>> {
  if (!confirmed) return invalid({ confirm: 'Tick the box to confirm.' });
  try {
    const { user, home } = await owner();
    if (!home.vehicles.some((v) => v.vehicle_id === vehicleId)) return fail('Vehicle not found');
    const r = await door<{ closes_by: string }>(user.id, 'ops_do', 'owner_buyout_request', { vehicle_id: vehicleId, note: note.trim().slice(0, 500) });
    revalidatePath('/owner'); revalidatePath(`/owner/vehicles/${vehicleId}`);
    return { ok: true, data: r };
  } catch (e) { return fail(dbMessage(e)); }
}

/** REQ-141 (5212): the owner adds the plate of their car once it is registered (the database checks the car is theirs
 *  and that no real plate is on file yet). */
export async function addOwnerPlate(vehicleId: string, plate: string): Promise<R<{ plate: string }>> {
  const why = plateProblem(plate);
  if (why) return invalid({ plate: why });
  try {
    const { user, home } = await owner();
    if (!home.vehicles.some((v) => v.vehicle_id === vehicleId)) return fail('Vehicle not found');
    const r = await door<{ plate: string }>(user.id, 'ops_do', 'vehicle_plate_set', { vehicle_id: vehicleId, plate });
    revalidatePath('/owner'); revalidatePath(`/owner/vehicles/${vehicleId}`);
    return { ok: true, data: r };
  } catch (e) { return fail(dbMessage(e)); }
}

/** r48 FE (3195): Who's driving? Me, or someone else (a family member or friend: the booking's main driver, with their own
 *  licence and signing link). The owner stays responsible (ack). */
export interface OwnDriver { full_name: string; email: string; mobile: string; date_of_birth: string }
export async function bookOwnCar(vehicleId: string, pickup: string, ret: string, note: string, who: 'self' | 'other' = 'self', driver?: OwnDriver, ack = false): Promise<R<{ bookingNumber: string }>> {
  const a = new Date(pickup), b = new Date(ret);
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return invalid({ pickup: 'Choose the pickup and return.' });
  if (b <= a) return invalid({ ret: 'The return must be after the pickup.' });
  if ((b.getTime() - a.getTime()) / 864e5 > 30) return invalid({ ret: 'An Owner Booking is 30 days at most.' });
  try {
    const { user, home } = await owner();
    if (!home.vehicles.some((v) => v.vehicle_id === vehicleId)) return fail('Vehicle not found');
    if (!ack) return invalid({ ack: 'Confirm you are responsible for this booking.' });
    if (who === 'other' && (!driver?.full_name.trim() || !driver.email.trim() || !driver.mobile.trim() || !driver.date_of_birth)) return invalid({ driver: 'Add the driver\'s name, email, phone and date of birth.' });
    const r = (await rpc('owner_book_for', { p_by: user.id, p: { vehicle: vehicleId, pickup: a.toISOString(), return: b.toISOString(), note: note.trim().slice(0, 500), for: who, ack: true,
      ...(who === 'other' && driver ? { driver: { full_name: driver.full_name.trim(), email: driver.email.trim(), mobile: driver.mobile.trim(), date_of_birth: driver.date_of_birth } } : {}) } as unknown as Json }, SR)) as unknown as { booking_id: string };
    const id = r.booking_id;
    // the Owner Booking is the owner's own booking as a renter: it is followed in /account like any other
    const rows = ((await rpc('my_bookings', {}, { role: 'authenticated', userId: user.id })) ?? []) as unknown as Array<{ id: string; booking_number: string }>;
    revalidatePath('/owner/vehicles');
    return { ok: true, data: { bookingNumber: rows.find((x) => x.id === id)?.booking_number ?? '' } };
  } catch (e) { return fail(dbMessage(e)); }
}

// ---------------------------------------------------------------- vehicle documents (ownership permit, lender permission, insurance)
// r50 (4511): and the owner pipeline's documents (app.owner_register_document checks the kind again)
const DOC_KINDS = ['ownership_permit', 'finance_party_permission', 'owner_insurance_proof', 'owner_id', 'lien_payout_letter', 'corporate_documents', 'uvip', 'safety_certificate', 'new_registration'] as const;
type DocKind = typeof DOC_KINDS[number];
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
const MAX_BYTES = 10 * 1024 * 1024;

export async function createOwnerUpload(vehicleId: string, kind: DocKind, contentType: string, size: number): Promise<R<{ url: string; headers: Record<string, string>; ticket: string }>> {
  try {
    const { user, home } = await owner();
    if (!home.vehicles.some((v) => v.vehicle_id === vehicleId)) return fail('Vehicle not found');
    if (!DOC_KINDS.includes(kind)) return fail('Unknown upload.');
    if (!TYPES[contentType]) return fail('Upload a photo or a PDF.');
    if (!(size > 0 && size <= MAX_BYTES)) return fail('The file must be under 10 MB.');
    const key = `owners/${home.owner.id}/vehicles/${vehicleId}/${kind}-${crypto.randomUUID()}.${TYPES[contentType]}`;
    const up = await (await storage()).signedUploadUrl('documents', key, contentType, 300);
    const ticket = await signToken('owner-upload', { v: vehicleId, k: kind, key, ct: contentType, u: user.id }, 300);
    return { ok: true, data: { ...up, ticket } };
  } catch (e) { return fail(dbMessage(e)); }
}

function magicOk(bytes: Uint8Array, ct: string): boolean {
  const s = (sig: number[]) => sig.every((v, i) => bytes[i] === v);
  if (ct === 'image/jpeg') return s([0xff, 0xd8, 0xff]);
  if (ct === 'image/png') return s([0x89, 0x50, 0x4e, 0x47]);
  if (ct === 'application/pdf') return s([0x25, 0x50, 0x44, 0x46]);
  return false;
}

export async function confirmOwnerUpload(ticket: string): Promise<R> {
  const t = await readToken<{ v: string; k: DocKind; key: string; ct: string; u: string }>('owner-upload', ticket);
  if (!t) return fail('The upload link expired. Choose the file again.', 'expired');
  const user = await requireOwnerUser();
  if (user.id !== t.u) return fail('Not permitted');
  const s = await storage();
  const bytes = await s.get('documents', t.key);
  if (!bytes) return fail('The file did not arrive. Try again.', NOT_ARRIVED);
  if (bytes.byteLength > MAX_BYTES || !magicOk(bytes, t.ct)) { await s.remove('documents', t.key); return fail('That file is not a photo or PDF we can read. Try another.'); }
  try {
    await rpc('owner_register_document', { p_by: user.id, p_vehicle: t.v, p_kind: t.k, p_path: t.key, p_sha256: await sha256Hex(bytes), p_mime: t.ct }, SR);
    revalidatePath(`/owner/vehicles/${t.v}`); revalidatePath('/owner');
    return { ok: true, data: null };
  } catch (e) { await s.remove('documents', t.key); return fail(dbMessage(e)); }
}

// Forms C and D: signed on screen only since 0720 (src/server/actions/form-c.ts); the photo of a paper copy is no longer taken.

// 1205: the owner's price limits, for every car or one car (the database checks the car is theirs and the numbers)
export async function saveOwnerPriceLimits(p: { scope: 'owner' | 'car'; vehicle_id: string | null; min_daily_cents: number | null; max_daily_cents: number | null }): Promise<R> {
  try {
    const { user, home } = await owner();
    if (p.scope === 'car' && !home.vehicles.some((v) => v.vehicle_id === p.vehicle_id)) return fail('Vehicle not found');
    await rpc('server_owner_price_limits_save', { p_by: user.id, p: { scope: p.scope, vehicle_id: p.scope === 'car' ? p.vehicle_id : null, min_daily_cents: p.min_daily_cents, max_daily_cents: p.max_daily_cents } }, SR);
    revalidatePath('/owner/vehicles');
    if (p.vehicle_id) revalidatePath(`/owner/vehicles/${p.vehicle_id}`);
    return { ok: true, data: null };
  } catch (e) { return fail(dbMessage(e)); }
}
