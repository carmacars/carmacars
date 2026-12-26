import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { PromoViews, type PromoData } from '@/features/promos/PromoCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Promo calendar', path: '/admin/marketing/promos', noindex: true, description: 'A promo for every holiday, sale and GTA event: the code, the rewards, the email and the deal page.' });

// Admin > Marketing > Promo calendar (REQ-669, migration 5823). Sales sees the same list, read only.
export default async function AdminPromos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([page('/admin/marketing/promos'), searchParams]);
  const d = await read<PromoData>('promo_calendar');
  return (<>
    <PageHead title="Promo calendar" kicker="Sales and marketing" purpose="Discount, reward and end date of each promo." />
    <PromoViews d={d} path="/admin/marketing/promos" view={sp.view} />
  </>);
}
