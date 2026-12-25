'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { door } from '@/server/door';
import { payments } from '@/integrations/payments';
import { bookNowAgreement } from '@/server/book-now';
import { fail, me } from './common';

// The money screens of migration 0032 (through the door's ops calls): issue an approved refund through the
// payments module, the guided Deposit settlement, a notice on a toll, the insurer invoice email. The
// database checks the person (Finance or an Admin) and the rule; its refusal is shown as written.
type R<T = unknown> = ActionResult<T>;


interface Begin { already?: boolean; refund_id: string; amount_cents: number; payment_intent: string | null; charge: string | null; idempotency_key: string; booking_id: string; status?: string }

/** Issue an approved refund: the database marks it processing and gives the key; the processor refunds
 *  once whatever happens (the same key every time); the result is recorded. */
async function issueRefund(userId: string, aal: 'aal1' | 'aal2' | null, id: string): Promise<{ status: string; already?: boolean }> {
  const b = await door<Begin>(userId, 'ops_do', 'refund_issue_begin', { id }, aal);
  if (b.already) return { status: 'paid', already: true };
  try {
    const r = await (await payments()).refund({ paymentIntentId: b.payment_intent, chargeId: b.charge, amountCents: b.amount_cents, idempotencyKey: b.idempotency_key,
      metadata: { refund_id: b.refund_id, booking_id: b.booking_id } });
    const ok = r.status === 'succeeded' || r.status === 'pending' || r.status === 'requires_action';
    const done = await door<{ status: string }>(userId, 'ops_do', 'refund_issue_finish', { id, ok, status: ok ? (r.status === 'succeeded' ? 'succeeded' : 'pending') : 'failed',
      processor_refund_id: r.id, error: r.failureReason, raw: { id: r.id, status: r.status, amount: r.amountCents } }, aal);
    return { status: done.status };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'The processor refused the refund';
    await door(userId, 'ops_do', 'refund_issue_finish', { id, ok: false, status: 'failed', error: msg.slice(0, 300) }, aal).catch(() => undefined);
    throw new Error(`The refund was not sent: ${msg}`);
  }
}

export async function opsAct<T = Record<string, unknown>>(action: string, p: Record<string, unknown> = {}, refresh: string[] = []): Promise<R<T>> {
  try {
    const { user, aal } = await me();
    // REQ-928 (6610): an Admin charges an owner invoice to the owner's card on file: the database begins it, Airwallex charges once
    const data = action === 'refund_issue'
      ? (await issueRefund(user.id, aal, String(p.id ?? ''))) as unknown as T
      : action === 'staff_card_issue'
        // REQ-1129 (6760): a field staff expense card: the person goes to Airwallex once (date of birth and address are never kept)
        ? (await (await import('@/server/staff-cards')).issueStaffCard(user.id, aal, p as unknown as import('@/server/staff-cards').IssueInput)) as unknown as T
      : action === 'owner_card_charge'
        ? (await (await import('@/server/owner/card')).chargeOwnerCard(<X,>(name: string, q: Record<string, unknown>) => door<X>(user.id, 'ops_do', name, q, aal), String(p.invoice ?? ''))) as unknown as T
        : await door<T>(user.id, 'ops_do', action, p, aal);
    // REQ-1129 (6760): a card switched on, off or closed is changed at Airwallex now, not at the next tick
    if (action === 'staff_card_do' || action === 'staff_cards_settings') await (await import('@/server/staff-cards')).runStaffCards().catch(() => undefined);
    for (const x of refresh) revalidatePath(x);
    // 0770: an offer booked now (an Admin approved staff's Book it now): its agreement now, and the renter's Sign and pay link
    // REQ-1011 (6397): a silent call contacts nobody
    if (action === 'override_decide' && !p.silent) await bookNowAgreement(data);
    // REQ-579 (5531): a revived booking is booked now: its agreement and the renter's Sign and pay link
    // REQ-860 (6370): silent = the renter is not contacted, so no agreement email or Sign and pay link
    if (action === 'booking_revive' && !p.silent) await bookNowAgreement(data);
    // REQ-863 (6372): the sign-in email moved in the database; the sign-in service takes it and the account gets a set-password link
    if (action === 'account_email_change') { const { applySignInEmail } = await import('@/server/signin-email'); return { ok: true, data: { ...(data as object), ...(await applySignInEmail(data as never)) } as unknown as T }; }
    // 1063: an Admin pressed Release on Close ended trips: the money steps of the settlement run at Stripe now
    if (action === 'trip_close_release') {
      const s = data as unknown as { booking_id?: string; status?: string; server_actions?: Array<{ action: string; payment_id: string }> };
      if (s.status === 'settled' && s.booking_id) { const { runSettlement } = await import('@/server/deposit-guard'); await runSettlement(s.booking_id, s.server_actions); }
    }
    if (action === 'override_decide' || action === 'handover_override') { revalidatePath('/admin/bookings', 'layout'); revalidatePath('/staff/bookings', 'layout'); }
    // Publish now (0070), and with its rates from Admin > Today (0078), puts a car on the public pages
    if (action === 'listing_publish_now' || action === 'todo_publish') revalidatePath('/', 'layout');
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

export async function opsRead<T = Record<string, unknown>>(what: 'deposit_preview' | 'files' | 'listing_budget' | 'admin_search', p: Record<string, unknown> = {}): Promise<R<T>> {
  try {
    const { user, aal } = await me();
    return { ok: true, data: await door<T>(user.id, 'ops_read', what, p, aal) };
  } catch (e) { return fail(e); }
}
