'use server';
import type { ActionResult } from '@/features/forms/schemas';
import { DbError, rpc } from '@/lib/db/repo';
import { fakeOnly, payments } from '@/integrations/payments';
import { extendedRefusedText } from '@/server/pay-card';
import { extendedHolds, payLinkFacts, payreqSavedCard, reopenSavedLink, settlePayreq, trySavedHold, type HoldSavedCard, type PayLinkFacts } from '@/server/paylink';
import { cardStarted, payLinkSpent } from '@/server/portal/intent-key';
import { CARD_OFF_RENTER, cardPaymentsOn } from '@/server/card-provider';

// The pay page of a card request staff started (0129): no account needed, the link's token is the key. The renter types
// the card in Stripe's frame; the result is read again from Stripe here, never taken from the browser, and recorded.
type R<T = unknown> = ActionResult<T>;
const fail = (m: string): R<never> => ({ ok: false, code: 'refused', message: m });
/** the database's own words; anything else (the processor's) is never shown */
const said = (e: unknown, fallback: string) => (e instanceof DbError ? e.message.replace(/^.*?ERROR:\s*/, '') : fallback);

export interface PayLinkStart { provider: 'airwallex' | 'fake' | 'off'; clientSecret: string; kind: PayLinkFacts['kind']; amountCents: number; legalName: string }
export async function payLinkStart(token: string): Promise<R<PayLinkStart>> {
  const f = await payLinkFacts(token);
  if (!f || f.status !== 'open' || !f.intent_id) return fail('This link is no longer open. Ask us for a new one.');
  // hotfix 3650: card payments paused: no card form (the page shows the e-Transfer details once it reloads)
  if (!(await cardPaymentsOn())) return fail(CARD_OFF_RENTER);
  // REQ-1293: a hold on the saved card is with the bank, or placed since: no card is asked for
  const saved = f.kind === 'hold' ? await payreqSavedCard(f.id).catch(() => null) : null;
  if (saved?.taken) return fail('The deposit is already taken. Nothing more is needed.');
  if (saved?.busy) return fail(WAIT);
  const p = await payments();
  let i = f.kind === 'setup' ? await p.retrieveCardSetup(f.intent_id) : await p.retrieveIntent(f.intent_id);
  // REQ-741: an Airwallex client secret lasts 60 minutes and cannot be renewed: a link opened later gets a new intent with
  // the same amount and purpose, captured by settlePayreq after its checks as before. The old one is cancelled first, so a
  // tab still open on it can never pay it too.
  if (p.name === 'airwallex' && f.kind !== 'setup' && payLinkSpent(i)) {
    // REQ-1309: cancelled for a hold on the saved card since it was asked above: that hold is with the bank, never a second one
    if (f.kind === 'hold' && i.status === 'canceled') {
      const now = await payreqSavedCard(f.id);
      if (now?.busy || now?.taken) return fail(WAIT);
    }
    try { if (i.status !== 'canceled') await p.cancelIntent(i.id, `payreq:${f.id}:renew-cancel:${i.id}`); } catch { return fail('This link was just used. Reload the page.'); }
    const fresh = await p.createStaffIntent({ amountCents: i.amountCents, customerId: i.customerId ?? '', capture: 'manual',
      extendedHold: f.kind === 'hold' && i.metadata.capture === 'preauth', description: `CarmaCars booking ${i.metadata.booking_number ?? ''}`.trim(),
      metadata: { ...i.metadata },
      // a cancelled one: the key settlePayreq uses after a refused card, so both make the same payment
      idempotencyKey: `payreq:${f.id}:${i.status === 'canceled' ? 'after' : 'renew'}:${i.id}` });
    await rpc('server_payreq_attach', { p_id: f.id, p_intent: fresh.id }, { role: 'service_role' });
    i = fresh;
  }
  const s = cardStarted(p.name, i);
  if (!s.ok) return s;
  return { ok: true, data: { provider: s.data.provider, clientSecret: s.data.clientSecret, kind: f.kind, amountCents: f.amount_cents, legalName: f.renter_name } };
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
  try { return { ok: true, data: await settlePayreq(f.id, f.intent_id, f.kind) }; } catch (e) { return fail(said(e, 'We could not record the payment. Call us.')); }
}

const WAIT = 'The bank has not answered yet. Do not pay again: wait a minute, then reload this page.';
/** REQ-1293: the deposit hold on the card already saved, from the hold link, with no card typed. One try at a time per booking
 *  (the database's claim), and the form's own payment is cancelled first, so the renter never gets two holds. */
export async function payLinkHoldSaved(token: string): Promise<R<{ ok: boolean; message?: string }>> {
  const f = await payLinkFacts(token);
  if (f?.status === 'paid') return { ok: true, data: { ok: true } };
  if (!f || f.status !== 'open' || f.kind !== 'hold' || !f.intent_id) return fail('This link is no longer open. Ask us for a new one.');
  if (!(await cardPaymentsOn())) return fail(CARD_OFF_RENTER);
  try {
    const card = (await rpc('server_payreq_saved_claim', { p_id: f.id }, { role: 'service_role' })) as unknown as HoldSavedCard | null;
    if (card?.taken) return { ok: true, data: { ok: true } };
    if (card?.busy) return fail(WAIT);
    if (!card?.key || !card.method_id || !card.customer_id) return { ok: true, data: { ok: false, message: 'The saved card cannot be used for this hold. Enter a card below.' } };
    const release = () => rpc('server_payreq_saved_release', { p_id: f.id }, { role: 'service_role' });
    const p = await payments();
    try {
      const old = await p.retrieveIntent(f.intent_id);
      if (old.status === 'requires_capture' || old.status === 'succeeded') { const r = await settlePayreq(f.id, old.id, 'hold', old); await release(); return { ok: true, data: r }; }
      if (old.status !== 'canceled') await p.cancelIntent(old.id, `payreq:${f.id}:saved-cancel:${old.id}`);
    } catch { await release(); return fail('This link was just used. Reload the page.'); }
    const extendedHold = await extendedHolds();
    const r = await trySavedHold({ id: f.id, booking_id: f.booking_id, booking_number: f.booking_number, amount_cents: f.amount_cents, key: card.key, customer_id: card.customer_id, method_id: card.method_id }, extendedHold);
    if (r.next === 'held') return { ok: true, data: { ok: true } };
    if (r.next === 'unclear') return fail(WAIT);
    await reopenSavedLink(f.id, f.amount_cents, f.intent_id, f.booking_number, extendedHold);
    return { ok: true, data: { ok: false, message: 'The saved card was not accepted. Nothing was charged or held. Enter it again, or another card, below.' } };
  } catch (e) { return fail(said(e, 'We could not place the hold. Call us.')); }
}
