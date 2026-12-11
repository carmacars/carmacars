import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { CarsToBuy } from '@/features/cars-to-buy/CarsToBuy';
import type { CarsToBuyData } from '@/features/cars-to-buy/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Cars to buy', path: '/staff/cars-to-buy', noindex: true, description: 'Which cars to buy next, from requests, views, bookings, offers, calls, messages, emails and leads.' });

// REQ-853: Fleet and Growth (6330 cars_to_buy; the database refuses anyone else)
export default async function CarsToBuyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([vaPage('/staff/cars-to-buy', ['fleet', 'growth']), searchParams]);
  const data = await read<CarsToBuyData>('cars_to_buy', { days: sp.days ?? '90' });
  return (<>
    <PageHead title="Cars to buy" purpose="Which kinds of car to buy next, from the requests, views, bookings, offers, calls, messages, emails and leads of the last weeks." />
    <CarsToBuy data={data} base="/staff" />
  </>);
}
