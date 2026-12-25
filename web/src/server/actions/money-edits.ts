'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { DbError } from '@/lib/db/repo';
import { door } from '@/server/door';
import { fakeOnly, payments } from '@/integrations/payments';
import { cardOffMessage, cardStartFailed } from '@/server/card-provider';
import { storeUpload, unstoreUploads, type UploadStored } from '@/server/upload-store';
import { generalInvoiceIntent, invoiceByToken, invoicePayTrouble, settleGeneralInvoiceIntent } from '@/server/general-invoice';
import { cardStarted, payRefusal } from '@/server/portal/intent-key';
import { PAY_TROUBLE, type PayTrouble } from '@/features/money/pay-trouble';
import type { CardPaySettle, CardPayStarted } from '@/features/money/CardPayForm';
import { fail, me } from './common';

// co-owner doc 2 group E (REQ-976 record a payment anywhere, REQ-977 receipts and the monthly sync, REQ-978 invoices to
// anyone, company claims and pay links): the same calls for the Admin and the staff portal through the door's ops calls;
// the database decides who may (Admin, Finance, and for claims and receipts Fleet; customer service records payments).
type R<T = unknown> = ActionResult<T>;
export type MoneyDo = 'money_in_record' | 'money_in_match' | 'money_in_set_aside' | 'company_claim_save' | 'company_claim_item' | 'invoice_save' | 'invoice_send'
  | 'expense_fix' | 'money_sync_done' | 'partner_invoice_pay' | 'partner_invoice_void' | 'etransfer_receipt_decide';
export type MoneyRead = 'money_in_unmatched' | 'company_claims' | 'invoices' | 'expense_month' | 'money_sync';
const PAGES = ['/admin/finance', '/staff/finance', '/admin/company-claims', '/staff/company-claims', '/admin/expenses', '/staff/expenses', '/admin'];

export async function moneyDo<T = Record<string, unknown>>(action: MoneyDo, p: Record<string, unknown> = {}, refresh: string[] = []): Promise<R<T>> {
  try {
    const { user, aal } = await me();
    const data = await door<T>(user.id, 'ops_do', action, p, aal);
    for (const x of [...PAGES, ...refresh]) revalidatePath(x);
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

export async function moneyRead<T = Record<string, unknown>>(what: MoneyRead, p: Record<string, unknown> = {}): Promise<R<T>> {
  try { const { user, aal } = await me(); return { ok: true, data: await door<T>(user.id, 'ops_read', what, p, aal) }; } catch (e) { return fail(e); }
}

/** Record a payment with its proof (form: "payment" JSON, optional "proof" file). Nothing is kept when the database asks to
 *  confirm a warning: the form sends the file again with confirm. */
export async function recordPayment(form: FormData): Promise<R<Record<string, unknown>>> {
  let stored: UploadStored | null = null;
  try {
    const { user, aal } = await me();
    let fields: Record<string, unknown>;
    try { fields = JSON.parse(String(form.get('payment') ?? '{}')) as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'The payment could not be read.' }; }
    const file = form.get('proof');
    if (file instanceof Blob && file.size > 0) stored = await storeUpload(file, 'payments', user.id);
    const data = await door<Record<string, unknown>>(user.id, 'ops_do', 'money_in_record', { ...fields, proof: stored }, aal);
    if (data.needs_confirm && stored) { await unstoreUploads([stored.path]); stored = null; }
    for (const x of PAGES) revalidatePath(x);
    for (const part of (fields.parts as Array<{ booking?: string }> | undefined) ?? []) if (part.booking) { revalidatePath(`/admin/bookings/${part.booking}`); revalidatePath(`/staff/bookings/${part.booking}`); }
    return { ok: true, data };
  } catch (e) { if (stored) await unstoreUploads([stored.path]); return fail(e); }
}

/** A line on a company claim with its file (form: "item" JSON, optional "file"). */
export async function claimItem(form: FormData): Promise<R<Record<string, unknown>>> {
  let stored: UploadStored | null = null;
  try {
    const { user, aal } = await me();
    let fields: Record<string, unknown>;
    try { fields = JSON.parse(String(form.get('item') ?? '{}')) as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'The line could not be read.' }; }
    const file = form.get('file');
    if (file instanceof Blob && file.size > 0) stored = await storeUpload(file, 'claims', user.id);
    const data = await door<Record<string, unknown>>(user.id, 'ops_do', 'company_claim_item', { ...fields, file: stored }, aal);
    for (const x of PAGES) revalidatePath(x);
    return { ok: true, data };
  } catch (e) { if (stored) await unstoreUploads([stored.path]); return fail(e); }
}

// ---------------------------------------------------------------- the public pay page of an invoice to anyone (no sign-in:
// the link is the key, as the PDF link of a partner invoice)
async function openInvoice(token: string) {
  const inv = await invoiceByToken(token);
  if (!inv) throw new DbError('This invoice link is not valid.', 'P0002');
  return inv;
}

export async function startInvoiceCardPay(token: string): Promise<R<CardPayStarted>> {
  try {
    const inv = await openInvoice(token);
    if (inv.balance_cents <= 0) return { ok: false, code: 'paid', message: 'This invoice is paid. Thank you.' };
    const off = await cardOffMessage('this invoice');
    if (off || !inv.cards_on) return { ok: false, code: 'card_off', message: off ?? 'Card payments are not available right now. Please pay by e-Transfer or cheque.' };
    let i = await generalInvoiceIntent(inv);
    // paid on an earlier visit: recorded now if it was not, and never asked for twice
    for (let n = 0; n < 5 && (i.status === 'succeeded' || i.status === 'processing'); n++) {
      const s = await settleGeneralInvoiceIntent(i.id);
      revalidatePath(`/pay/invoice/${token}`);
      if (!s.ok) { await invoicePayTrouble(token, `A card payment came in and was not recorded: ${s.message}`); return { ok: false, code: 'refused', message: s.message }; }
      if (s.status === 'pending') return { ok: false, code: 'pending', message: s.message ?? 'Your payment is being processed.' };
      const now = await openInvoice(token);
      if (now.balance_cents <= 0) return { ok: false, code: 'paid', message: 'This invoice is paid. Thank you.' };
      // recorded, and money is owed again (the payment was refunded): the next payment, chained to the one before
      i = await generalInvoiceIntent(now, i.id);
    }
    const p = await payments();
    const s = cardStarted(p.name, i);
    if (!s.ok) await invoicePayTrouble(token, `The payment did not open (${i.status})`);
    return s;
  } catch (e) { await invoicePayTrouble(token, payRefusal(e)); return { ok: false, code: 'refused', message: await cardStartFailed(e, `/pay/invoice/${token}`, 'startInvoiceCardPay') }; }
}

/** REQ-1309: the card form on an invoice link reports that it did not open or refused the card (fixed reasons only). */
export async function reportInvoicePayTrouble(token: string, what: PayTrouble): Promise<void> {
  if (Object.hasOwn(PAY_TROUBLE, what)) await invoicePayTrouble(token, PAY_TROUBLE[what]);
}

/** Fake adapter only: what the processor's card frame does in the browser. */
export async function fakeConfirmInvoiceCardPay(token: string, intentId: string, card: { number: string; name: string; exp: string }): Promise<R<{ status: string; error: string | null }>> {
  const fake = await fakeOnly();
  if (!fake) return { ok: false, code: 'refused', message: 'Not available.' };
  try {
    const inv = await openInvoice(token);
    const i = await (await payments()).retrieveIntent(intentId);
    if (i.metadata.invoice_id !== inv.id) return { ok: false, code: 'refused', message: 'This payment is not for this invoice.' };
    const [mm, yy] = (card.exp ?? '').split('/').map((x) => Number(x.trim()));
    if (!mm || mm > 12 || !yy) return { ok: false, code: 'invalid', message: 'Check the expiry date (MM / YY).' };
    const r = await fake.confirm(intentId, { number: card.number, name: card.name, expMonth: mm, expYear: 2000 + (yy % 100) });
    return { ok: true, data: { status: r.status, error: r.lastError } };
  } catch (e) { return fail(e); }
}

export async function finishInvoiceCardPay(token: string, intentId: string): Promise<R<CardPaySettle>> {
  try {
    const inv = await openInvoice(token);
    const i = await (await payments()).retrieveIntent(intentId);
    if (i.metadata.invoice_id !== inv.id) return { ok: false, code: 'refused', message: 'This payment is not for this invoice.' };
    const r = await settleGeneralInvoiceIntent(intentId);
    revalidatePath(`/pay/invoice/${token}`);
    for (const x of PAGES) revalidatePath(x);
    return { ok: true, data: r.ok ? { ok: true, status: r.status, message: r.message ?? null } : { ok: false, message: r.message } };
  } catch (e) { return { ok: false, code: 'refused', message: e instanceof DbError ? e.message : 'We could not record the payment. Call us.' }; }
}
