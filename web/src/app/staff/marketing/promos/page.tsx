import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { vaPage } from '@/server/va';
import { PromoCalendar, type PromoData } from '@/features/promos/PromoCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Promo calendar', path: '/staff/marketing/promos', noindex: true, description: 'A promo for every holiday, sale and GTA event: the code, the rewards, the email and the deal page.' });

// Sales > Marketing > Promo calendar (REQ-669, migration 5823): the Admin's list, read only. The database checks the person again.
export default async function StaffPromos() {
  const { read } = await vaPage('/staff/marketing/promos', ['sales']);
  const d = await read<PromoData>('promo_calendar');
  return (<>
    <PageHead title="Promo calendar" kicker="Marketing" purpose="The holiday, sale and event promos coming up, their codes and their emails. Read only: the Admin sets the amounts." />
    <PromoCalendar d={d} refresh={['/staff/marketing/promos']} />
  </>);
}
