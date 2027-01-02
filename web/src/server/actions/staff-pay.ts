'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { encryptField, PAYOUT_KEY_VERSION } from '@/server/crypto';
import { checkPayDetails, type PayDetailsInput, type PayDetailsView } from '@/features/staff/pay-details';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { redirect } from 'next/navigation';
import { endSuspendedPay, suspendedPayUser, SUSPENDED_PAY, type SuspendedPay } from '@/server/suspended-pay';
import { fail } from './common';

// A staff member's own pay details (release 33, migration 0730): asked for by one-step Hire (the welcome email's link and a
// first-day To do), entered here in their profile. The account number is encrypted before it leaves the server (as an
// owner's, 0022) and only its last 4 digits are ever shown again; an Admin verifies new details.
type R<T = unknown> = ActionResult<T>;

/** Done on the suspended person's page (8014): the pass is gone from this browser. */
export async function suspendedPayDone(): Promise<void> {
  await endSuspendedPay();
  redirect('/sign-in');
}

/** What the database keeps: the account number encrypted, with its last 4 digits. */
async function fields(p: PayDetailsInput) {
  const account = (p.account_no ?? '').replace(/[\s-]/g, '');
  return { method: p.method, account_holder: p.account_holder.trim(), country: p.country?.trim() || null, bank_name: p.bank_name?.trim() || null,
    institution_no: p.institution_no?.trim() || null, transit_no: p.transit_no?.trim() || null, email: p.email?.trim() || null,
    ...(p.method === 'bank_transfer' || p.method === 'gcash' ? { account_no: await encryptField(account), account_last4: account.slice(-4), key_version: PAYOUT_KEY_VERSION } : {}) };
}

export async function savePayDetails(portal: 'va' | 'field' | 'payee' | 'suspended', p: PayDetailsInput): Promise<R<PayDetailsView>> {
  const fe = checkPayDetails(p);
  if (Object.keys(fe).length) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fe };
  try {
    // REQ-1272 (8014): a suspended person, by the pass of their own sign-in; the database checks who they are and what is on file
    if (portal === 'suspended') {
      const who = await suspendedPayUser();
      if (!who) return { ok: false, code: 'invalid', message: 'This page has expired. Sign in again.' };
      if (p.method !== 'bank_transfer') return { ok: false, code: 'invalid', message: 'Add a Canadian bank account.' };
      const r = (await rpc('server_suspended_pay_save', { p_user: who, p: (await fields(p)) as unknown as Json }, { role: 'service_role' })) as unknown as SuspendedPay;
      revalidatePath(SUSPENDED_PAY);
      return { ok: true, data: r.pay_details };
    }
    if (portal !== 'va' && portal !== 'field' && portal !== 'payee') return { ok: false, code: 'invalid', message: 'Unknown portal.' };
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    // REQ-1114: ended staff still owed money save through their own door call (My pay); the database checks it again
    if (portal === 'payee' ? !roles.payee_only : portal === 'va' ? !roles.va : !roles.field) throw new Error('Only staff may do this.');
    const aal = await sessionAal();
    if (portal !== 'payee' && roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
    const [call, name] = portal === 'payee' ? ['ops_do', 'payee_pay_details_save'] as const : [portal === 'va' ? 'va_do' : 'field_do', 'my_pay_details_save'] as const;
    const saved = await door<PayDetailsView | { pay_details: PayDetailsView }>(user.id, call, name, await fields(p), aal);
    const r = 'pay_details' in saved ? saved.pay_details : saved;
    revalidatePath(portal === 'va' ? '/staff/profile' : portal === 'payee' ? '/staff/my-pay' : '/staff/field/profile');
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}
