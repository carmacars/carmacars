import 'server-only';
import { intentOpened } from '@/server/portal/intent-log';
import { rpc } from '@/lib/db/repo';
import { payments, type Intent } from '@/integrations/payments';
import type { OwnerInvoice } from '@/features/owner/types';

// Paying an owner invoice by card (owner billing specification sections 1 and 4): the upfront invoice (Install Fee and
// first and last month's Insurance Fee) and the monthly fee invoices. Unlike a booking there is no hold: the charge is
// captured at once. The browser confirms in the processor's own form; the server then reads the payment again and records
// what the processor says (public.server_record_owner_invoice_payment). The database makes every second call a replay.
// REQ-689: the pre-authorized bank debit ran on Stripe only and is removed with it.
const SR = { role: 'service_role' as const };

export interface InvoiceFacts extends OwnerInvoice {
  customer_id: string | null;
  saved: Array<{ kind: string; brand_or_bank: string | null; last4: string | null; customer_id: string | null; method_id: string | null; mandate_id: string | null }>;
}

export async function invoiceIdFor(number: string): Promise<string | null> {
  return (await rpc('server_owner_invoice_id', { p_number: number }, SR)) as unknown as string | null;
}
export async function invoiceFacts(invoiceId: string, by: string): Promise<InvoiceFacts> {
  return (await rpc('server_owner_invoice_payment_facts', { p_invoice: invoiceId, p_by: by }, SR)) as unknown as InvoiceFacts;
}

export interface StartedInvoicePayment { provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number; ownerName: string; ownerEmail: string }

/** One PaymentIntent per invoice, amount and attempt (the idempotency key), so a reload reuses it. */
export async function invoiceIntent(f: InvoiceFacts, after: string | null = null): Promise<Intent> {
  const p = await payments();
  // never the customer id on file (f.customer_id, f.saved): it may belong to the closed processor (REQ-792). createCustomer finds
  // the owner's Airwallex customer or makes it.
  const customerId = (await p.createCustomer({ email: f.owner_email ?? '', name: f.owner_name, ownerId: f.owner_id, idempotencyKey: `owner-customer:${f.owner_id}` })).id;
  const attempt = f.payments.filter((x) => x.status === 'failed').length;
  const i = await p.createInvoiceIntent({
    invoiceId: f.id, invoiceNumber: f.invoice_number, ownerId: f.owner_id, amountCents: f.balance_cents, customerId,
    description: `CarmaCars invoice ${f.invoice_number}, ${f.vehicle_name}`,
    idempotencyKey: `owner-invoice:${f.id}:card:${f.balance_cents}:${attempt}${after ? `:after:${after}` : ''}`
  });
  // the payment form opened, on record before anything is paid (0079)
  await intentOpened({ payment_id: i.id, purpose: 'owner_invoice', owner_invoice_id: f.id, amount_cents: i.amountCents });
  return i;
}

export type InvoiceSettle = { ok: true; status: 'succeeded' | 'pending' | 'failed'; invoiceStatus: string; message?: string } | { ok: false; reason: string; message: string };

/** Records what the processor says about one PaymentIntent of an owner invoice. */
export async function settleInvoiceIntent(intentId: string, by: string | null, opts: { failedEvent?: boolean } = {}): Promise<InvoiceSettle> {
  const p = await payments();
  const i = await p.retrieveIntent(intentId);
  const invoiceId = i.metadata.owner_invoice_id;
  if (!invoiceId || i.metadata.purpose !== 'owner_invoice') return { ok: false, reason: 'not_an_invoice_payment', message: 'This payment is not for an owner invoice.' };
  if (i.currency !== 'cad') return { ok: false, reason: 'currency', message: 'Owner invoices are paid in Canadian dollars.' };
  let status: 'succeeded' | 'pending' | 'failed';
  if (i.status === 'succeeded') status = 'succeeded';
  else if (i.status === 'processing') status = 'pending';
  else if (i.status === 'canceled' || (opts.failedEvent && i.status === 'requires_payment_method')) status = 'failed';
  else return { ok: false, reason: 'not_confirmed', message: i.lastError ?? 'The payment was not completed. Nothing was charged.' };
  const r = (await rpc('server_record_owner_invoice_payment', {
    p_invoice: invoiceId,
    p: {
      status, method: 'card', amount_cents: i.amountCents, currency: i.currency,
      processor: { processor: 'stripe', payment_id: i.id, charge_id: i.chargeId, customer_id: i.customerId, method_id: i.paymentMethodId, mandate_id: i.mandateId },
      card: i.card ? { brand: i.card.brand, last4: i.card.last4 } : null,
      bank: i.bank ? { name: i.bank.name, last4: i.bank.last4 } : null,
      failure_message: status === 'failed' ? (i.lastError ?? 'The payment did not go through.') : null,
      save_method: false
    },
    p_by: by ?? undefined
  }, SR)) as unknown as { ok: boolean; status: string; invoice_status: string };
  return { ok: true, status, invoiceStatus: r.invoice_status, message: status === 'failed' ? (i.lastError ?? undefined) : undefined };
}
