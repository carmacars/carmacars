'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { rolesOf, sessionAal } from '@/server/door';

// REQ-555, REQ-873: a staff member (a manager or not) invites a salesperson under themselves. The session is checked here, and the database checks it again
// (app.manager_invite_account, 5670): role staff, sales only, the new person joins this manager's team.
export async function inviteSalesperson(i: { email: string; full_name: string; work_mode: 'in_person' | 'remote'; phone?: string; city?: string }): Promise<ActionResult<{ email: string }>> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, code: 'refused', message: 'Sign in first.' };
    const roles = await rolesOf(user.id);
    if (!roles.manager && !roles.va && !roles.field) return { ok: false, code: 'refused', message: 'Staff only.' };
    if (roles.two_step_required && (await sessionAal()) !== 'aal2') return { ok: false, code: 'refused', message: 'Two-step sign-in is required.' };
    const { inviteAs } = await import('@/server/invite');
    const r = await inviteAs(user.id, { email: i.email, full_name: i.full_name, role: 'staff', functions: ['sales'], work_mode: i.work_mode,
      basic: { phone: i.phone?.trim() || undefined, city: i.city?.trim() || undefined, country: 'CA' } }, true);
    if (!r.ok) return r;
    revalidatePath('/staff/team');
    return { ok: true, data: { email: r.data.email } };
  } catch (e) {
    return { ok: false, code: 'refused', message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Something went wrong.' };
  }
}
