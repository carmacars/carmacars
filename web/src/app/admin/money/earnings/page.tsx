import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { CarEarnings } from '@/features/car-earnings/CarEarnings';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Car earnings', path: '/admin/money/earnings', noindex: true, description: 'Every dollar each car made and cost in a month, tied to its bookings and payments.' });

// Money > Company > Car earnings (REQ-974, migration 6576): pick a car and a month and see every dollar; every car for the month sorted
// by money in; CSV and PDF. Finance has the same under Money > Car earnings.
export default async function Earnings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/money/earnings'), searchParams]);
  return <CarEarnings userId={user.id} sp={sp} base="/admin/money/earnings" bookingBase="/admin/bookings" />;
}
