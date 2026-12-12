'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { encryptField, PAYOUT_KEY_VERSION } from '@/server/crypto';
import { checkPayDetails, type PayDetailsInput, type PayDetailsView } from '@/features/staff/pay-details';
import { fail } from './common';

// A staff member's own pay details (release 33, migration 0730): asked for by one-step Hire (the welcome email's link and a
// first-day To do), entered here in their profile. The account number is encrypted before it leaves the server (as an
// owner's, 0022) and only its last 4 digits are ever shown again; an Admin verifies new details.
type R<T = unknown> = ActionResult<T>;

export async function savePayDetails(portal: 'va' | 'field' | 'payee', p: PayDetailsInput): Promise<R<PayDetailsView>> {
  const fe = checkPayDetails(p);
  if (Object.keys(fe).length) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fe };
  try {
    if (portal !== 'va' && portal !== 'field' && portal !== 'payee') return { ok: false, code: 'invalid', message: 'Unknown portal.' };
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    // REQ-1098: ended staff still owed money save through their own door call (My pay); the database checks it again
    if (portal === 'payee' ? !roles.payee_only : portal === 'va' ? !roles.va : !roles.field) throw new Error('Only staff may do this.');
    const aal = await sessionAal();
    if (portal !== 'payee' && roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
    const account = (p.account_no ?? '').replace(/[\s-]/g, '');
    const withNumber = p.method === 'bank_transfer' || p.method === 'gcash';
    const [call, name] = portal === 'payee' ? ['ops_do', 'payee_pay_details_save'] as const : [portal === 'va' ? 'va_do' : 'field_do', 'my_pay_details_save'] as const;
    const saved = await door<PayDetailsView | { pay_details: PayDetailsView }>(user.id, call, name, {
      method: p.method, account_holder: p.account_holder.trim(), country: p.country?.trim() || null, bank_name: p.bank_name?.trim() || null,
      institution_no: p.institution_no?.trim() || null, transit_no: p.transit_no?.trim() || null, email: p.email?.trim() || null,
      ...(withNumber ? { account_no: await encryptField(account), account_last4: account.slice(-4), key_version: PAYOUT_KEY_VERSION } : {}) }, aal);
    const r = 'pay_details' in saved ? saved.pay_details : saved;
    revalidatePath(portal === 'va' ? '/staff/profile' : portal === 'payee' ? '/staff/my-pay' : '/staff/field/profile');
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}
