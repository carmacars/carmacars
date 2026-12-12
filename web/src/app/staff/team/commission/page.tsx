import { pageMeta } from '@/features/seo/meta';
import { currentUser } from '@/server/portal/data';
import { requireStaff, rolesOf, sessionAal, door } from '@/server/door';
import { notFound } from 'next/navigation';
import { ManagerCommission, type CrData } from '@/features/team/CommissionRequests';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Team commission', path: '/staff/team/commission', noindex: true, description: 'Ask an Admin for a commission change for someone on your team.' });

// REQ-880 (6409): a manager's commission requests. The database refuses anyone who is not a manager.
export default async function StaffTeamCommission() {
  const u = await currentUser();
  const r = u ? await rolesOf(u.id).catch(() => null) : null;
  const { user, roles } = await requireStaff(r?.va ? 'va' : 'field', '/staff/team/commission');
  if (!roles.manager) notFound();
  const d = await door<CrData>(user.id, 'ops_read', 'commission_requests', {}, await sessionAal());
  return <ManagerCommission d={d} />;
}
