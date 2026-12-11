'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal, VA_FN_COOKIE } from '@/server/door';
import { airwallexOnly, fakeOnly, type Intent } from '@/integrations/payments';
import { fail } from './common';

// Cards taken outside the pay page (Release 21): a card payment recorded by hand from the Airwallex dashboard or a payment
// link (0201), and the same-card rule of a card-coverage rental (0203). REQ-689: the Stripe Terminal S700 reader and the
// unlinked-Stripe list are removed; past Stripe payments stay on their bookings. The database decides who may do what and
// refuses with the reason, shown as written. No card number reaches this code.
type R<T = unknown> = ActionResult<T>;

async function me() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  let va: string | null = null;
  try { va = (await cookies()).get(VA_FN_COOKIE)?.value ?? null; } catch { va = null; }
  return { user, aal: await sessionAal(), va };
}
const withFn = (p: Record<string, unknown>, va: string | null) => (va ? { ...p, _va: va } : p);
const refresh = (n?: string) => { for (const x of ['/admin/bookings', '/staff/bookings', ...(n ? [`/admin/bookings/${n}`, `/staff/bookings/${n}`] : [])]) revalidatePath(x); };
/** The caller may see this booking's money (the same read as the booking page), before anything is read at the processor. */
async function mayHandle(booking: string) {
  const m = await me();
  await door(m.user.id, 'ops_read', 'booking_money', withFn({ booking }, m.va), m.aal);
  return m;
}

export interface Verified { intent_id: string; charge_id: string | null; status: string; amount_cents: number; capturable_cents: number; last4: string | null; brand: string | null; fingerprint: string | null; capture_before: number | null }
const verified = (i: Intent): Verified => ({ intent_id: i.id, charge_id: i.chargeId, status: i.status, amount_cents: i.amountCents, capturable_cents: i.amountCapturableCents,
  last4: i.card?.last4 ?? null, brand: i.card?.brand ?? null, fingerprint: i.card?.fingerprint ?? null, capture_before: i.captureBefore ?? null });

/** REQ-741: a payment id is read at Airwallex (int_...). REQ-689: Stripe is closed, so a pi_ or ch_ id cannot be read. */
const PAY_ID = /^int_[A-Za-z0-9_]{6,}$/;
const PAY_ID_HELP = 'A payment id starts with int_ (Airwallex). Stripe payments cannot be read any more: Stripe closed the account.';
async function lookupPayment(id: string): Promise<Intent> {
  const f = await fakeOnly();
  if (f) return f.lookup(id);
  const a = await airwallexOnly();
  if (!a) throw new Error('Airwallex is not connected yet: the payment cannot be read.');
  return (await a.lookup(id)).intent;
}

/** Look a payment up by its Airwallex id (int_...), to check what was typed. */
export async function lookupCardPayment(p: { booking: string; id: string }): Promise<R<Omit<Verified, 'fingerprint'>>> {
  try {
    await mayHandle(p.booking);
    const id = p.id.trim();
    if (!PAY_ID.test(id)) return { ok: false, code: 'refused', message: PAY_ID_HELP };
    const v: Partial<Verified> = verified(await lookupPayment(id));
    delete v.fingerprint;
    return { ok: true, data: v as Omit<Verified, 'fingerprint'> };
  } catch (e) { return fail(e); }
}

/** r35 (1081): Link a payment taken outside the platform, an Admin only: the Airwallex payment id (int_...) of a charge
 *  taken in the Airwallex dashboard or through a payment link, linked as the rental or as the deposit. Read at Airwallex
 *  here; the database checks the currency, the amount, that nothing has it yet, and records it (held or captured, for a
 *  deposit, per its status at Airwallex). */
export async function linkCardPayment(p: { booking: string; id: string; as: 'rental' | 'deposit'; same_card?: boolean; note?: string }): Promise<R<{ held?: boolean; captured?: boolean; confirmed?: boolean }>> {
  try {
    const { user, aal } = await mayHandle(p.booking);
    const id = String(p.id ?? '').trim();
    if (!PAY_ID.test(id)) return { ok: false, code: 'refused', message: PAY_ID_HELP };
    const i = await lookupPayment(id);
    const data = await door<{ held?: boolean; captured?: boolean; confirmed?: boolean }>(user.id, 'admin_do', 'link_stripe_payment',
      { booking: p.booking, as: p.as === 'deposit' ? 'deposit' : 'rental', same_card: !!p.same_card, note: p.note ?? null, verified: { ...verified(i), currency: i.currency } }, aal);
    refresh(p.booking);
    for (const x of ['/admin/money', '/staff/money']) revalidatePath(x);
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

/** Record card payment (0201): { booking, covers, amount_cents, last4, brand, source, stripe_id, received_on, note, same_card } */
// The app sends the provider's payment id as payment_id (REQ-844, the app names no retired provider); the website sends stripe_id.
export async function recordCardPayment(q: Record<string, unknown> & { booking: string; stripe_id?: string | null; payment_id?: string | null }): Promise<R<{ confirmed?: boolean; held?: boolean }>> {
  const { payment_id, ...p } = q;
  try {
    const { user, aal, va } = await mayHandle(p.booking);
    const raw = payment_id ?? p.stripe_id;
    const sid = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    const v = sid ? verified(await lookupPayment(sid)) : null;
    const data = await door<{ confirmed?: boolean; held?: boolean }>(user.id, 'ops_do', 'record_card_payment', withFn({ ...p, stripe_id: sid, verified: v }, va), aal);
    refresh(p.booking);
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

/** An Admin allows another card or method on a card-coverage rental (0203): { booking, reason } */
export async function allowOtherCard(p: { booking: string; reason: string }): Promise<R> {
  try {
    const { user, aal } = await me();
    await door(user.id, 'ops_do', 'card_coverage_override', p, aal);
    refresh(p.booking);
    return { ok: true, data: {} };
  } catch (e) { return fail(e); }
}
