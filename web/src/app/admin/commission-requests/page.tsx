import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { AdminCommission, type CrData } from '@/features/team/CommissionRequests';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Commission requests', path: '/admin/commission-requests', noindex: true, description: 'Commission changes managers ask for their team.' });

// REQ-880 (6409): approve, change or reject what a manager asks for.
export default async function AdminCommissionRequests() {
  const { user } = await page('/admin/commission-requests');
  return <AdminCommission d={await door<CrData>(user.id, 'admin_read', 'commission_requests', {})} />;
}
