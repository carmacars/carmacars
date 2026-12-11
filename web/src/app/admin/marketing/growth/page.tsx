import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { GrowthHome, type GrowthData } from '@/features/growth/GrowthHome';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Growth', path: '/admin/marketing/growth', noindex: true, description: 'The Growth operator\'s page: leads, the salespeople, each car\'s numbers.' });

// REQ-682: the page the Growth operator works from, for Admins too (5841 growth_home)
export default async function AdminGrowth() {
  const { read } = await page('/admin/marketing/growth');
  const g = await read<GrowthData>('growth_home');
  return (<>
    <PageHead title="Growth" purpose="What the Growth operator sees: the last 30 days of leads, the salespeople, each car's numbers and the next meetings." />
    <GrowthHome g={g} base="/admin" />
  </>);
}
