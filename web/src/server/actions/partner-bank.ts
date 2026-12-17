'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import { loadPortal } from '@/server/referral/portal';
import { encryptField, PAYOUT_KEY_VERSION } from '@/server/crypto';
import type { ActionResult } from '@/features/forms/schemas';
import { checkPartnerBank, type PartnerBankInput } from '@/features/referral/partner-bank';

// REQ-793 (6060): a referral partner's bank account for commission payouts, from their own page (the signed link only they
// hold). The account number is encrypted here before it reaches the database and is never shown again (last 4 digits
// only); an Admin confirms it by phone before it is paid.
const SR = { role: 'service_role' as const };

export async function savePartnerBank(id: string, key: string, p: PartnerBankInput): Promise<ActionResult<{ last4: string }>> {
  const fe = checkPartnerBank(p);
  if (Object.keys(fe).length) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fe };
  if (!(await loadPortal(id, key))) return { ok: false, code: 'refused', message: 'This link is no longer valid. Ask us for a new one.' };
  try {
    const account = p.account_no.replace(/[\s-]/g, '');
    await rpc('server_partner_bank_submit' as never, { p_partner: id, p: { holder: p.holder.trim(), institution_no: p.institution_no.trim(), transit_no: p.transit_no.trim(),
      account_no: await encryptField(account), account_last4: account.slice(-4), key_version: PAYOUT_KEY_VERSION } } as never, SR);
    revalidatePath(`/partners/portal/${id}/${key}`);
    return { ok: true, data: { last4: account.slice(-4) } };
  } catch (e) {
    return { ok: false, code: 'refused', message: (e instanceof Error ? e.message : 'Something went wrong.').replace(/^.*?ERROR:\s*/, '') };
  }
}
