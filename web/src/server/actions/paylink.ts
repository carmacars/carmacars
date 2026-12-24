'use server';
import type { ActionResult } from '@/features/forms/schemas';
import { rpc } from '@/lib/db/repo';
import { fakeOnly, payments } from '@/integrations/payments';
import { extendedRefusedText } from '@/server/pay-card';
import { extendedHolds, payLinkFacts, payreqSavedCard, settlePayreq, type PayLinkFacts } from '@/server/paylink';
import { autoHoldStep } from '@/server/deposit-auto';
import { CARD_OFF_RENTER, cardPaymentsOn } from '@/server/card-provider';

// The pay page of a card request staff started (0129): no account needed, the link's token is the key. The renter types
// the card in Stripe's frame; the result is read again from Stripe here, never taken from the browser, and recorded.
type R<T = unknown> = ActionResult<T>;
const fail = (m: string): R<never> => ({ ok: false, code: 'refused', message: m });

export interface PayLinkStart { provider: 'airwallex' | 'fake' | 'off'; clientSecret: string; kind: PayLinkFacts['kind']; amountCents: number; legalName: string }
export async function payLinkStart(token: string): Promise<R<PayLinkStart>> {
  const f = await payLinkFacts(token);
  if (!f || f.status !== 'open' || !f.intent_id) return fail('This link is no longer open. Ask us for a new one.');
  // hotfix 3650: card payments paused: no card form (the page shows the e-Transfer details once it reloads)
  if (!(await cardPaymentsOn())) return fail(CARD_OFF_RENTER);
  const p = await payments();
  let i = f.kind === 'setup' ? await p.retrieveCardSetup(f.intent_id) : await p.retrieveIntent(f.intent_id);
  // REQ-741: an Airwallex client secret lasts 60 minutes and cannot be renewed: a link opened later gets a new intent with
  // the same amount and purpose, captured by settlePayreq after its checks as before. The old one is cancelled first, so a
  // tab still open on it can never pay it too.
  if (p.name === 'airwallex' && f.kind !== 'setup' && i.status === 'requires_payment_method' && !i.clientSecret) {
    try { await p.cancelIntent(i.id, `payreq:${f.id}:renew-cancel:${i.id}`); } catch { return fail('This link was just used. Reload the page.'); }
    const fresh = await p.createStaffIntent({ amountCents: i.amountCents, customerId: i.customerId ?? '', capture: 'manual',
      extendedHold: f.kind === 'hold' && i.metadata.capture === 'preauth', description: `CarmaCars booking ${i.metadata.booking_number ?? ''}`.trim(),
      metadata: { ...i.metadata }, idempotencyKey: `payreq:${f.id}:renew:${i.id}` });
    await rpc('server_payreq_attach', { p_id: f.id, p_intent: fresh.id }, { role: 'service_role' });
    i = fresh;
  }
  return { ok: true, data: { provider: p.name, clientSecret: i.clientSecret ?? '', kind: f.kind, amountCents: f.amount_cents, legalName: f.renter_name } };
}

/** The local stand-in for the processor's frame (tests): a test card number confirms the intent. */
export async function payLinkFakeConfirm(token: string, card: { number: string; name: string; exp: string }): Promise<R<{ status: string; error: string | null }>> {
  const fake = await fakeOnly();
  const f = await payLinkFacts(token);
  if (!fake || !f?.intent_id) return fail('Not available.');
  const [mm, yy] = (card.exp ?? '').split('/').map((x) => Number(x.trim()));
  if (!mm || mm > 12 || !yy) return { ok: false, code: 'invalid', message: 'Check the expiry date (MM / YY).' };
  const r = await fake.confirm(f.intent_id, { number: card.number, name: card.name, expMonth: mm, expYear: 2000 + (yy % 100) });
  return { ok: true, data: { status: r.status, error: r.lastError } };
}

/** r42: Stripe refused the extended authorization as the renter confirmed the card on a deposit hold (its words, from
 *  the browser, are only the trigger: the request and the intent are read here). The same intent stops asking for it,
 *  and the form confirms again: the renter is never blocked by the longer hold. Anything else: nothing is changed. */
export async function payLinkStandardHold(token: string, message: string): Promise<R<{ retry: boolean }>> {
  const no: R<{ retry: boolean }> = { ok: true, data: { retry: false } };
  if (!extendedRefusedText(message)) return no;
  const f = await payLinkFacts(token);
  if (!f || f.status !== 'open' || f.kind !== 'hold' || !f.intent_id) return no;
  try {
    const p = await payments();
    const i = await p.retrieveIntent(f.intent_id);
    if (i.status !== 'requires_payment_method' && i.status !== 'requires_confirmation') return no;
    await p.standardHold(i.id, `standard-hold:${i.id}`);
    return { ok: true, data: { retry: true } };
  } catch { return no; }
}

export async function payLinkFinish(token: string): Promise<R<{ ok: boolean; reason?: string; message?: string }>> {
  const f = await payLinkFacts(token);
  if (!f?.intent_id) return fail('This link is no longer open.');
  if (f.status === 'paid') return { ok: true, data: { ok: true } };
  try { return { ok: true, data: await settlePayreq(f.id, f.intent_id, f.kind) }; } catch (e) { return fail(e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'We could not record the payment. Call us.'); }
}

/** REQ-1293: the deposit hold on the card already saved, from the hold link, with no card typed. The form's own payment is
 *  cancelled first, so the link never places two holds; a refusal puts a new one on the link, for another card. */
export async function payLinkHoldSaved(token: string): Promise<R<{ ok: boolean; message?: string }>> {
  const f = await payLinkFacts(token);
  if (f?.status === 'paid') return { ok: true, data: { ok: true } };
  if (!f || f.status !== 'open' || f.kind !== 'hold' || !f.intent_id) return fail('This link is no longer open. Ask us for a new one.');
  if (!(await cardPaymentsOn())) return fail(CARD_OFF_RENTER);
  try {
    const card = await payreqSavedCard(f.id);
    if (card?.taken) return { ok: true, data: { ok: true } };
    if (!card?.method_id || !card.customer_id) return { ok: true, data: { ok: false, message: 'The saved card cannot be used for this hold. Enter a card below.' } };
    const p = await payments();
    const old = await p.retrieveIntent(f.intent_id);
    if (old.status === 'requires_capture' || old.status === 'succeeded') return { ok: true, data: await settlePayreq(f.id, old.id, 'hold', old) };
    try { if (old.status !== 'canceled') await p.cancelIntent(old.id, `payreq:${f.id}:saved-cancel:${old.id}`); } catch { return fail('This link was just used. Reload the page.'); }
    const extendedHold = await extendedHolds();
    let hold: Awaited<ReturnType<typeof p.chargeOffSession>> | null = null;
    let err: unknown = null;
    try {
      hold = await p.chargeOffSession({ customerId: card.customer_id, paymentMethodId: card.method_id, amountCents: f.amount_cents, capture: 'manual', extendedHold,
        description: `CarmaCars booking ${f.booking_number}: deposit hold`,
        metadata: { booking_id: f.booking_id, booking_number: f.booking_number, purpose: 'staff_request', payment_request_id: f.id, covers: 'deposit' },
        idempotencyKey: `payreq:${f.id}:saved:${old.id}` });
    } catch (e) { err = e; }
    if (hold) await rpc('server_payreq_attach', { p_id: f.id, p_intent: hold.id }, { role: 'service_role' });
    const step = autoHoldStep(hold, err);
    if (step.next === 'settle' && hold) return { ok: true, data: await settlePayreq(f.id, hold.id, 'hold', hold) };
    if (step.next === 'failed' && step.cancel && hold) await p.cancelIntent(hold.id, `void:${hold.id}`).catch(() => undefined);
    const fresh = await p.createStaffIntent({ amountCents: f.amount_cents, customerId: old.customerId ?? card.customer_id, capture: 'manual', extendedHold,
      description: `CarmaCars booking ${f.booking_number}: deposit hold`, metadata: { ...old.metadata }, idempotencyKey: `payreq:${f.id}:after-saved:${old.id}` });
    await rpc('server_payreq_attach', { p_id: f.id, p_intent: fresh.id }, { role: 'service_role' });
    return { ok: true, data: { ok: false, message: 'The saved card was not accepted. Nothing was charged or held. Enter it again, or another card, below.' } };
  } catch (e) { return fail(e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'We could not place the hold. Call us.'); }
}
