import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { CarsToBuy } from '@/features/cars-to-buy/CarsToBuy';
import type { CarsToBuyData } from '@/features/cars-to-buy/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Cars to buy', path: '/admin/marketing/cars-to-buy', noindex: true, description: 'Which cars to buy next, from requests, views, bookings, offers, calls, messages, emails and leads.' });

// REQ-858 (6330 cars_to_buy)
export default async function AdminCarsToBuy({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([page('/admin/marketing/cars-to-buy'), searchParams]);
  const data = await read<CarsToBuyData>('cars_to_buy', { days: sp.days ?? '90' });
  return (<>
    <PageHead title="Cars to buy" purpose="Which kinds of car to buy next, from the requests, views, bookings, offers, calls, messages, emails and leads of the last weeks." />
    <CarsToBuy data={data} base="/admin" />
  </>);
}
