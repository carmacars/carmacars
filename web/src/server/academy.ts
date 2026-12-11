import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import type { AcademyCounts, PathRow, Required, SectionView } from '@/features/academy/model';
import type { PracticeState } from '@/features/academy/practice/model';

// The academy's reads (0207): the person's paths and a section to study. Staff (office or field) at /staff/academy; Admins
// take the Admin path at /admin/academy/learn.
export async function academyUser(next: string, admin = false) {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const roles = await rolesOf(user.id);
  if (admin ? !roles.admin : !(roles.va || roles.field)) redirect(admin ? '/admin/no-access' : roles.admin ? '/admin/academy/learn' : '/staff/no-access');
  // a locked account (days away, or two townhalls missed) sees the sign-in notice with the restore steps; the database refuses every call for it
  if (roles.inactive_locked) redirect('/sign-in?locked=inactivity');
  const aal = await sessionAal();
  if (roles.two_step_required && aal !== 'aal2') redirect(`/two-step?next=${encodeURIComponent(next)}`);
  return { user, roles, aal };
}
export async function academyHome(userId: string) {
  return door<{ paths: PathRow[]; gate: boolean; locked: boolean; pass_bps: number; /** 0840: when the hold starts (2990: the due date of new sections) */ lock_from?: string | null;
    /** 5170 */ counts?: AcademyCounts; basics_done?: boolean; pay_hold?: string | null; all_paths?: boolean; /** 5171 */ required?: Required[]; /** REQ-786 */ practice?: PracticeState }>(userId, 'ops_read', 'academy_home');
}
export async function academySection(userId: string, path: string, section: string): Promise<SectionView | { closed: string }> {
  try { return await door<SectionView>(userId, 'ops_read', 'academy_section', { path, section }); }
  catch (e) {
    const m = (e as Error).message ?? '';
    if (/No such section/.test(m)) notFound();
    if (/Pass the section|not one of yours/.test(m)) return { closed: m };
    throw e;
  }
}
/** REQ-786: the person's practice runs (an Admin: every run), each done or not. */
export async function academyPractice(userId: string) {
  return door<PracticeState>(userId, 'ops_read', 'academy_practice');
}
