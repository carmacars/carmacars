'use server';
import { revalidatePath } from 'next/cache';
import { refusalMessage } from '@/lib/db/refusal';
import { cookies } from 'next/headers';
import { rpc } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal, VA_FN_COOKIE } from '@/server/door';
import { payments } from '@/integrations/payments';
import { siteUrl } from '@/lib/site';
import { newPayToken, payTokenHash } from '@/server/pay-token';
import { autoHoldStep } from '@/server/deposit-auto';
import { settlePayreq } from '@/server/paylink';
import { withRentalCover } from '@/server/rentalcover';
import { isLapsedError, plainProcessorError } from '@/features/money/charge-reasons';

// Offers and rentals made easy (migration 0129), through the staff door (ops calls): an offer sent without a request,
// an offer edited in place, payments by part and method, and the card actions staff start from a booking. The database
// decides who may do what and refuses with the reason, shown as written. Card numbers never reach these actions: the
// renter types the card in Stripe's frame on the pay page (/pay/<token>), on their phone or on the staff device.
type R<T = unknown> = ActionResult<T>;
// r35a: never an empty refusal (src/lib/db/refusal.ts)
const fail = (e: unknown): R<never> => ({ ok: false, code: 'refused', message: refusalMessage(e) });
const SR = { role: 'service_role' as const };

async function me() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  let va: string | null = null;
  try { va = (await cookies()).get(VA_FN_COOKIE)?.value ?? null; } catch { va = null; }
  return { user, aal: await sessionAal(), va };
}
const withFn = (p: Record<string, unknown>, va: string | null) => (va ? { ...p, _va: va } : p);
function refreshAll(paths: string[]) { for (const x of paths) revalidatePath(x); }

export type OffersRead = 'offer_form' | 'offer_preview' | 'find_customers' | 'booking_money' | 'booking_fees' | 'booking_periods' | 'booking_edit_form' | 'renter_edit_form' | 'coverage_switch_state' | 'protection_options' | 'renter_profile_fill' | 'booking_versions' | 'car_change_preview' | 'car_change_options' | 'booking_edit_preview';
export async function offersRead<T = Record<string, unknown>>(what: OffersRead, p: Record<string, unknown> = {}): Promise<R<T>> {
  try {
    const { user, aal, va } = await me();
    // 1202: the Protection Plan priced from a RentalCover quote for this renter and these dates (null: its current price)
    const q = what === 'offer_preview' ? await withRentalCover(p, 'offer') : p;
    return { ok: true, data: await door<T>(user.id, 'ops_read', what, withFn(q, va), aal) };
  } catch (e) { return fail(e); }
}

export type OffersDo = 'offer_create' | 'tip_split_set' | 'offer_revise' | 'record_booking_payment' | 'confirm_offline_booking' | 'deposit_return_offline' | 'payreq_cancel' | 'booking_fees_change' | 'period_record_payment' | 'period_prepare' | 'booking_staff_edit' | 'booking_custom_fee' | 'insurer_fees_set' | 'coverage_switch' | 'protection_change' | 'protection_review' | 'booking_version_restore' | 'car_change' | 'manual_car_create';
export async function offersDo<T = Record<string, unknown>>(action: OffersDo, p: Record<string, unknown> = {}, refresh: string[] = []): Promise<R<T>> {
  try {
    const { user, aal, va } = await me();
    const q = action === 'offer_create' ? await withRentalCover(p, 'offer') : action === 'offer_revise' ? await withRentalCover(p, 'review') : p;
    const data = await door<T>(user.id, 'ops_do', action, withFn(q, va), aal);
    // 0770: an offer made with Book it now: its agreement and the renter's Sign and pay link
    if (action === 'offer_create' && p.book_now) await (await import('@/server/book-now')).bookNowAgreement(data);
    refreshAll([...refresh, '/admin/bookings', '/admin/requests', '/staff/requests', '/admin/calendar']);
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

const baseUrl = () => siteUrl();

export interface CardRequestResult { id: string; url: string; kind: 'charge' | 'hold' | 'setup'; amount_cents: number; sent?: { ok: boolean; to?: string; reason?: string } | null }
interface PayreqRow { id: string; kind: 'charge' | 'hold' | 'setup'; covers: string; amount_cents: number; booking_id: string; booking_number: string; vehicle_name: string;
  renter: { id: string; legal_name: string; email: string | null; mobile: string | null; customer_id: string | null } }

/** Collect a card: a payment of a part, the deposit hold, or saving the card. The renter enters the card on the pay page:
 *  on the staff device (channel device: the page opens here), or by a link texted or emailed to them. */
export async function startCardRequest(p: { booking: string; kind: 'charge' | 'hold' | 'setup'; covers?: string; amount_cents?: number | null; reason?: string; channel: 'device' | 'text' | 'email';
  /** device: where the staff member goes back to once the renter is done (a staff page) */ back?: string }): Promise<R<CardRequestResult>> {
  try {
    const { user, aal, va } = await me();
    const token = newPayToken();
    const { back, ...req } = p;
    const q = await door<PayreqRow>(user.id, 'ops_do', 'payreq_create', withFn({ ...req, token_sha256: await payTokenHash(token) }, va), aal);
    const pay = await payments();
    const customerId = q.renter.customer_id ?? (await pay.createCustomer({ email: q.renter.email ?? '', name: q.renter.legal_name, renterId: q.renter.id, idempotencyKey: `customer:${q.renter.id}` })).id;
    const metadata = { booking_id: q.booking_id, booking_number: q.booking_number, purpose: 'staff_request', payment_request_id: q.id, covers: q.covers };
    const intent = q.kind === 'setup'
      ? await pay.createCardSetup({ customerId, description: `CarmaCars booking ${q.booking_number}: card on file`, metadata, idempotencyKey: `payreq:${q.id}` })
      : await pay.createStaffIntent({ amountCents: q.amount_cents, customerId, capture: 'manual',
          // r42: the deposit hold only asks for an extended authorization (never a payment)
          extendedHold: q.kind === 'hold' && Boolean(await rpc('server_deposit_extended_holds' as never, {} as never, SR).catch(() => false)),
          description: `CarmaCars booking ${q.booking_number}: ${q.kind === 'hold' ? 'deposit hold' : p.reason || q.covers}`, metadata, idempotencyKey: `payreq:${q.id}` });
    await rpc('server_payreq_attach', { p_id: q.id, p_intent: intent.id }, SR);
    const url = `${baseUrl()}/pay/${token}`;
    let sent: CardRequestResult['sent'] = null;
    if (p.channel === 'text' || p.channel === 'email') sent = await door<{ ok: boolean; to?: string; reason?: string }>(user.id, 'ops_do', 'payreq_send', withFn({ id: q.id, link: url }, va), aal);
    refreshAll([`/admin/bookings/${q.booking_number}`, `/staff/bookings/${q.booking_number}`]);
    // the device: the page opens on this screen, by its path (the same origin as the staff portal)
    const backQ = back && /^\/(field|admin|va|staff)\/[\w/-]*$/.test(back) ? `?back=${encodeURIComponent(back)}` : '';
    return { ok: true, data: { id: q.id, url: p.channel === 'device' ? `/pay/${token}${backQ}` : url, kind: q.kind, amount_cents: q.amount_cents, sent } };
  } catch (e) { return fail(e); }
}

/** Charge the saved card (Finance, an Admin): a later charge with its reason, or the deposit of a long rental. */
export async function chargeSavedCard(p: { booking: string; amount_cents?: number | null; reason: string; covers?: 'later' | 'deposit' | 'rental' | 'fees' | 'balance'; reason_code?: string; reason_note?: string }): Promise<R<{ ok: boolean; message?: string }>> {
  try {
    const { user, aal, va } = await me();
    const b = await door<{ payment_id: string; amount_cents: number; customer_id: string; method_id: string; booking_id: string; booking_number: string; reason: string; covers: string; idempotency_key: string }>(
      user.id, 'ops_do', 'card_charge_begin', withFn(p, va), aal);
    let ok = false; let message: string | undefined; let intentId: string | undefined; let chargeId: string | null = null;
    try {
      const i = await (await payments()).chargeOffSession({ customerId: b.customer_id, paymentMethodId: b.method_id, amountCents: b.amount_cents, description: `CarmaCars booking ${b.booking_number}: ${b.reason}`,
        metadata: { booking_id: b.booking_id, purpose: 'staff_charge', payment_id: b.payment_id, covers: b.covers }, idempotencyKey: b.idempotency_key });
      ok = i.status === 'succeeded'; intentId = i.id; chargeId = i.chargeId; message = ok ? undefined : plainProcessorError(i.lastError ?? 'The card was declined.');
    } catch (e) { message = plainProcessorError(e instanceof Error ? e.message : null); }
    await door(user.id, 'ops_do', 'card_charge_finish', withFn({ payment: b.payment_id, ok, error: message, intent_id: intentId, charge_id: chargeId, reason: b.reason }, va), aal);
    refreshAll([`/admin/bookings/${b.booking_number}`, `/staff/bookings/${b.booking_number}`]);
    return { ok: true, data: { ok, message } };
  } catch (e) { return fail(e); }
}

/** A deposit hold: capture all or part (with the reason: r33, a code from the list and a note), or release it. A hold
 *  that lapsed (Stripe ended it: canceled) is marked Hold expired; staff see a plain sentence, never Stripe's error. */
export async function holdAction(p: { booking: string; action: 'capture' | 'release'; amount_cents?: number | null; reason?: string; reason_code?: string; reason_note?: string }): Promise<R<{ ok: boolean; message?: string; lapsed?: boolean }>> {
  try {
    const { user, aal, va } = await me();
    const b = await door<{ deposit_id: string; intent_id: string; amount_cents: number; action: string; idempotency_key: string; booking_id: string }>(user.id, 'ops_do', 'hold_action_begin', withFn(p, va), aal);
    let ok = false; let message: string | undefined; let lapsed = false;
    const pay = await payments();
    try {
      const i = p.action === 'capture' ? await pay.captureIntent(b.intent_id, b.idempotency_key, b.amount_cents) : await pay.cancelIntent(b.intent_id, b.idempotency_key);
      ok = p.action === 'capture' ? i.status === 'succeeded' : i.status === 'canceled';
      lapsed = p.action === 'capture' && i.status === 'canceled';
      message = ok ? undefined : i.lastError ?? `status ${i.status}`;
    } catch (e) {
      message = e instanceof Error ? e.message : 'refused';
      // the hold may already be gone: Stripe says canceled (it lapsed); a release then has nothing left to do
      const st = await pay.retrieveIntent(b.intent_id).then((i) => i.status).catch(() => null);
      if (st === 'canceled') { if (p.action === 'release') { ok = true; message = undefined; } else lapsed = true; }
      else if (isLapsedError(message)) lapsed = p.action === 'capture';
    }
    const plain = ok ? undefined : plainProcessorError(lapsed ? 'status of canceled' : message, p.action === 'capture' ? 'keep' : 'release');
    const fin = await door<{ ok: boolean; lapsed?: boolean; reason?: string }>(user.id, 'ops_do', 'hold_action_finish', withFn({ deposit: b.deposit_id, action: p.action, amount_cents: b.amount_cents, ok, error: plain, lapsed,
      reason: p.reason, reason_code: p.reason_code, reason_note: p.reason_note }, va), aal);
    refreshAll(['/admin/bookings', '/staff/bookings']);
    return { ok: true, data: { ok, message: ok ? undefined : fin?.reason ?? plain, lapsed: lapsed || !!fin?.lapsed } };
  } catch (e) { return fail(e); }
}

/** 0541: Re-authorize the deposit hold before it lapses (Finance, an Admin): a new hold on the saved card, off-session,
 *  for what is still held (extended if Program settings allow, falling back to a standard hold), then the old hold is
 *  released. The money stays in Stripe; nothing is captured. */
export async function reauthorizeHold(p: { booking: string }): Promise<R<{ ok: boolean; message?: string; hold_expires_at?: string }>> {
  try {
    const { user, aal, va } = await me();
    const b = await door<{ deposit_id: string; booking_id: string; booking_number: string; amount_cents: number; customer_id: string; method_id: string; old_intent: string | null; extended: boolean; idempotency_key: string }>(
      user.id, 'ops_do', 'hold_reauth_begin', withFn(p, va), aal);
    const pay = await payments();
    let fin: Record<string, unknown> = { deposit: b.deposit_id, amount_cents: b.amount_cents, ok: false };
    try {
      const i = await pay.chargeOffSession({ customerId: b.customer_id, paymentMethodId: b.method_id, amountCents: b.amount_cents, capture: 'manual', extendedHold: b.extended,
        description: `CarmaCars booking ${b.booking_number}: deposit hold (re-authorized)`, metadata: { booking_id: b.booking_id, booking_number: b.booking_number, purpose: 'deposit_reauth', deposit_id: b.deposit_id },
        idempotencyKey: b.idempotency_key });
      if (i.status === 'requires_capture') fin = { ...fin, ok: true, intent_id: i.id, charge_id: i.chargeId, capture_before: i.captureBefore ?? null, extended: Boolean(i.extendedAuth) };
      else {
        if (i.status !== 'canceled') await pay.cancelIntent(i.id, `void:${i.id}`).catch(() => undefined);
        fin = { ...fin, error: plainProcessorError(i.lastError ?? `status ${i.status}`, 'hold') };
      }
    } catch (e) { fin = { ...fin, error: plainProcessorError(e instanceof Error ? e.message : null, 'hold') }; }
    const r = await door<{ ok: boolean; message?: string; hold_expires_at?: string }>(user.id, 'ops_do', 'hold_reauth_finish', withFn(fin, va), aal);
    // the new hold is recorded: the old one is released at Stripe (a failure here leaves it to lapse by itself)
    if (r.ok && b.old_intent) await pay.cancelIntent(b.old_intent, `hold-reauth-release:${b.old_intent}`).catch(() => undefined);
    refreshAll([`/admin/bookings/${b.booking_number}`, `/staff/bookings/${b.booking_number}`]);
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}

/** r29 (0582): "Collect the deposit" with the card on file: a hold (manual capture) for the deposit only, never the
 *  rental. The database makes the request (Finance or an Admin; one open deposit request per booking), Stripe
 *  authorizes off-session, and the hold is recorded as every hold (settlePayreq); a refusal is recorded with its reason. */
export async function holdSavedCard(p: { booking: string }): Promise<R<{ ok: boolean; message?: string; amount_cents?: number }>> {
  try {
    const { user, aal, va } = await me();
    const b = await door<{ ok: boolean; id: string; booking_id: string; booking_number: string; amount_cents: number; customer_id: string; method_id: string }>(
      user.id, 'ops_do', 'deposit_hold_saved_begin', withFn({ ...p, token_sha256: await payTokenHash(newPayToken()) }, va), aal);
    const pay = await payments();
    let intent: Awaited<ReturnType<typeof pay.chargeOffSession>> | null = null;
    let err: unknown = null;
    try {
      intent = await pay.chargeOffSession({ customerId: b.customer_id, paymentMethodId: b.method_id, amountCents: b.amount_cents, capture: 'manual',
        extendedHold: Boolean(await rpc('server_deposit_extended_holds' as never, {} as never, SR).catch(() => false)),
        description: `CarmaCars booking ${b.booking_number}: deposit hold`,
        metadata: { booking_id: b.booking_id, booking_number: b.booking_number, purpose: 'staff_request', payment_request_id: b.id, covers: 'deposit' }, idempotencyKey: `payreq:${b.id}` });
    } catch (e) { err = e; }
    if (intent) await rpc('server_payreq_attach' as never, { p_id: b.id, p_intent: intent.id } as never, SR);
    const step = autoHoldStep(intent, err);
    let res: { ok: boolean; message?: string; amount_cents?: number };
    if (step.next === 'settle' && intent) {
      const r = await settlePayreq(b.id, intent.id, 'hold', intent);
      res = r.ok ? { ok: true, amount_cents: b.amount_cents } : { ok: false, message: r.message ?? 'The hold was not recorded.' };
      if (!r.ok) await door(user.id, 'ops_do', 'deposit_hold_saved_failed', withFn({ id: b.id, error: r.message ?? r.reason ?? 'the hold was not recorded' }, va), aal).catch(() => undefined);
    } else {
      const reason = step.next === 'failed' ? step.reason : 'the card was declined';
      if (step.next === 'failed' && step.cancel && intent) await pay.cancelIntent(intent.id, `void:${intent.id}`).catch(() => undefined);
      await door(user.id, 'ops_do', 'deposit_hold_saved_failed', withFn({ id: b.id, error: reason }, va), aal).catch(() => undefined);
      res = { ok: false, message: `Not held: ${reason}. Send the deposit link instead.` };
    }
    refreshAll([`/admin/bookings/${b.booking_number}`, `/staff/bookings/${b.booking_number}`]);
    return { ok: true, data: res };
  } catch (e) { return fail(e); }
}

/** r48 MR (3101): an approved extension charged to the card on file by staff (an Admin, Finance, or the salesperson handling
 *  it): the database checks the person and the extension, Stripe charges off-session, and the payment confirms the
 *  extension (the return moves) or the refusal is recorded in the booking's history in plain words. */
export async function chargeExtensionCard(p: { booking: string; extension: string }): Promise<R<{ ok: boolean; message?: string }>> {
  try {
    const { user, aal, va } = await me();
    const b = await door<{ extension_id: string; booking_id: string; booking_number: string; amount_cents: number; customer_id: string; method_id: string; card: { brand?: string; last4?: string } }>(
      user.id, 'ops_do', 'extension_charge_begin', withFn({ extension: p.extension }, va), aal);
    let fin: Record<string, unknown> = { extension: b.extension_id, ok: false };
    try {
      const i = await (await payments()).chargeOffSession({ customerId: b.customer_id, paymentMethodId: b.method_id, amountCents: b.amount_cents, description: `Extension of ${b.booking_number}`,
        metadata: { booking_id: b.booking_id, extension_id: b.extension_id, purpose: 'extension' }, idempotencyKey: `extension:${b.extension_id}` });
      fin = i.status === 'succeeded'
        ? { ...fin, ok: true, intent_id: i.id, charge_id: i.chargeId, amount_cents: i.amountCents, card_brand: b.card.brand ?? null, card_last4: b.card.last4 ?? null }
        : { ...fin, error: plainProcessorError(i.lastError ?? 'The card was declined.') };
    } catch (e) { fin = { ...fin, error: plainProcessorError(e instanceof Error ? e.message : null) }; }
    const r = await door<{ ok: boolean; message?: string }>(user.id, 'ops_do', 'extension_charge_finish', withFn(fin, va), aal);
    refreshAll([`/admin/bookings/${b.booking_number}`, `/staff/bookings/${b.booking_number}`]);
    return { ok: true, data: { ok: Boolean(r?.ok), message: r?.ok ? undefined : r?.message ?? 'Not charged.' } };
  } catch (e) { return fail(e); }
}

export interface RenterEditResult { changed: boolean; email_changed?: boolean; email?: string; warnings: Array<{ renter_id: string; name: string }>; signin?: string; link_sent?: boolean }
/** Correct a renter's details (0132). The database checks and records it; a new email also goes to the sign-in at once
 *  (staff correct a typo: no confirmation email), and on request the renter gets a link to set a password there. */
export async function editRenter(p: Record<string, unknown> & { send_link?: boolean }): Promise<R<RenterEditResult>> {
  try {
    const { user, aal, va } = await me();
    const { send_link: sendLink, ...rest } = p;
    const r = await door<RenterEditResult & { user_id?: string | null }>(user.id, 'ops_do', 'renter_edit', withFn(rest, va), aal);
    let signin: string | undefined; let linkSent = false;
    if (r.email_changed && r.user_id && r.email) {
      const { auth } = await import('@/lib/auth');
      const a = await auth();
      const s = a.adminSetEmail ? await a.adminSetEmail(r.user_id, r.email) : { ok: true as const, none: true };
      signin = s.ok ? (s.none ? 'none' : 'updated') : `not updated: ${s.message}`;
      if (sendLink && s.ok && !s.none) { await a.requestPasswordReset(r.email, `${baseUrl()}/update-password`); linkSent = true; }
    }
    refreshAll(['/admin/renters', '/admin/bookings', '/staff/bookings']);
    return { ok: true, data: { ...r, signin, link_sent: linkSent } };
  } catch (e) { return fail(e); }
}
