'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import { loadPortal } from '@/server/referral/portal';
import type { ActionResult } from '@/features/forms/schemas';
import { checkPartnerContact, type PartnerContactInput } from '@/features/referral/partner-bank';

// REQ-473 (7021): a referral partner changes their contact name, mobile and email from their own page (the signed link only
// they hold). The name and the mobile change at once; a new email waits for the link sent to it (the database sends it).
const SR = { role: 'service_role' as const };
export interface PartnerContactView { contact_name: string | null; phone: string | null; email: string | null; pending_email: string | null }

export async function savePartnerContact(id: string, key: string, p: PartnerContactInput): Promise<ActionResult<PartnerContactView>> {
  const { fe, phone } = checkPartnerContact(p);
  if (Object.keys(fe).length) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fe };
  if (!(await loadPortal(id, key))) return { ok: false, code: 'refused', message: 'This link is no longer valid. Ask us for a new one.' };
  try {
    const v = (await rpc('server_partner_contact_save' as never, { p_partner: id, p: { contact_name: p.contact_name.trim(), phone, email: p.email.trim() } } as never, SR)) as unknown as PartnerContactView;
    revalidatePath(`/partners/portal/${id}/${key}`);
    return { ok: true, data: v };
  } catch (e) {
    return { ok: false, code: 'refused', message: (e instanceof Error ? e.message : 'Something went wrong.').replace(/^.*?ERROR:\s*/, '') };
  }
}
