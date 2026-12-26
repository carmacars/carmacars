import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { vaPage } from '@/server/va';
import { PromoViews, type PromoData } from '@/features/promos/PromoCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Promo calendar', path: '/staff/marketing/promos', noindex: true, description: 'A promo for every holiday, sale and GTA event: the code, the rewards, the email and the deal page.' });

// Sales > Marketing > Promo calendar (REQ-669, migration 5823): the Admin's list, read only. The database checks the person again.
export default async function StaffPromos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([vaPage('/staff/marketing/promos', ['sales']), searchParams]);
  const d = await read<PromoData>('promo_calendar');
  return (<>
    <PageHead title="Promo calendar" kicker="Marketing" purpose="Coming promos, their codes and emails. Read only." />
    <PromoViews d={d} path="/staff/marketing/promos" view={sp.view} />
  </>);
}
