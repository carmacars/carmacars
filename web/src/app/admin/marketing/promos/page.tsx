import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { PromoCalendar, type PromoData } from '@/features/promos/PromoCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Promo calendar', path: '/admin/marketing/promos', noindex: true, description: 'A promo for every holiday, sale and GTA event: the code, the rewards, the email and the deal page.' });

// Admin > Marketing > Promo calendar (REQ-669, migration 5823). Sales sees the same list, read only.
export default async function AdminPromos() {
  const { read } = await page('/admin/marketing/promos');
  const d = await read<PromoData>('promo_calendar');
  return (<>
    <PageHead title="Promo calendar" kicker="Sales and marketing" purpose="Set the discount, the reward and the end date of each holiday, sale and event promo. Each goes by itself once they are filled in." />
    <PromoCalendar d={d} refresh={['/admin/marketing/promos']} />
  </>);
}
