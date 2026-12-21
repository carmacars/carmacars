import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { GrowthHome, type GrowthData } from '@/features/growth/GrowthHome';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Growth', path: '/staff/growth', noindex: true, description: 'Leads, the salespeople, each car\'s numbers and the next meetings.' });

// REQ-682: the Growth operator's page (5841 growth_home; the database refuses anyone else)
export default async function Growth() {
  const { read } = await vaPage('/staff/growth', ['growth']);
  const g = await read<GrowthData>('growth_home');
  return (<>
    <PageHead title="Growth" purpose="The last 30 days: where leads came from, the salespeople, each car's numbers, and the next town hall and Admin weekly call." />
    <GrowthHome g={g} base="/staff" />
  </>);
}
