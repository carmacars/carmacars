import 'server-only';
import { rpc } from '@/lib/db/repo';
import { settleCardIntent } from '@/server/card-settle';
import { payments, type Intent } from '@/integrations/payments';

// REQ-978 (6461, co-owner doc 2 edit 25): an invoice to anyone, paid by card on /pay/invoice/<token>. One card payment per
// invoice and balance (the idempotency key carries both), captured at once, the card not saved. The page's server action
// (after the browser confirms) and the Airwallex webhook both settle here; the database checks the amount, the currency and
// that the invoice is open, and makes a second call a replay. A payment the database refuses is refunded at once.
const SR = { role: 'service_role' as const };

export interface InvoiceLine { description: string; quantity: number; unit_cents: number; hst: boolean; amount_cents: number }
export interface PublicInvoice {
  id: string; invoice_number: string; general: boolean; status: string; state: string; to_name: string; issued_on: string | null; due_on: string | null;
  subtotal_cents: number; hst_cents: number; total_cents: number; paid_cents: number; balance_cents: number; deposit_cents?: number; view_token: string; notes: string | null;
  lines: InvoiceLine[]; cards_on: boolean; company: { name?: string; payee?: string; etransfer?: string | null; hst_number?: string | null } | null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The sent invoice to anyone behind a link, or null (a partner invoice, a draft, a void one or no such link). */
export async function invoiceByToken(token: string): Promise<PublicInvoice | null> {
  if (!UUID.test(token)) return null;
  const j = (await rpc('server_invoice_by_token', { p_token: token }, SR)) as unknown as PublicInvoice | null;
  return j && j.general ? j : null;
}

export async function generalInvoiceIntent(inv: PublicInvoice, after: string | null = null): Promise<Intent> {
  const p = await payments();
  const payer = (await rpc('server_invoice_payer', { p_token: inv.view_token }, SR).catch(() => null)) as unknown as Record<string, unknown> | null;
  const i = await p.createStaffIntent({ payer, amountCents: inv.balance_cents, customerId: '', capture: 'automatic', description: `CarmaCars invoice ${inv.invoice_number}`,
    metadata: { purpose: 'general_invoice', invoice_id: inv.id, invoice_number: inv.invoice_number }, idempotencyKey: `general-invoice:${inv.id}:${inv.balance_cents}:${inv.paid_cents}${after ? `:after:${after}` : ''}` });
  await rpc('server_invoice_card_intent', { p_token: inv.view_token, p_intent: i.id }, SR);
  return i;
}

/** REQ-1309: the client cannot pay on the link: a To do and an alert to the Admins and Finance. Never stops the page. */
export async function invoicePayTrouble(token: string, reason: string): Promise<void> {
  if (!UUID.test(token)) return;
  await rpc('server_invoice_pay_trouble', { p_token: token, p_reason: reason.slice(0, 300) }, SR).catch(() => undefined);
}

export type GeneralInvoiceSettle = { ok: true; status: 'succeeded' | 'pending'; message?: string | null } | { ok: false; reason: string; message: string };

export async function settleGeneralInvoiceIntent(intentId: string): Promise<GeneralInvoiceSettle> {
  const s = await settleCardIntent({ intentId, purpose: 'general_invoice', idKey: 'invoice_id', allowPending: true,
    notMine: { ok: false, reason: 'not_invoice', message: 'This payment is not for an invoice.' },
    record: async (i, id, card) => (await rpc('server_invoice_card_paid', { p: { id, intent_id: i.id, amount_cents: i.amountCents, currency: i.currency, status: i.status, card_text: card } }, SR)) as unknown as
      { ok: boolean; reason?: string; message?: string },
    // paid but refused (more than owed, the invoice no longer open, not in dollars): the money goes back at once
    refundOn: ['amount_mismatch', 'not_open', 'currency'], refundPurpose: 'general_invoice_refused' });
  if (!s.ok) return s;
  return s.pending ? { ok: true, status: 'pending', message: s.message } : { ok: true, status: 'succeeded' };
}
