import { pageMeta } from '@/features/seo/meta';
import { adminCtx } from '@/features/shared-pages/context';
import { RidesharePage } from '@/features/rideshare/RidesharePage';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Rideshare documents', path: '/admin', noindex: true, description: 'The rideshare documents the renter made for this booking.' });

export default async function StaffRideshare({ params }: { params: Promise<{ number: string }> }) {
  const n = decodeURIComponent((await params).number);
  const ctx = await adminCtx(`/admin/bookings/${n}/rideshare`);
  return <RidesharePage n={n} base="/admin" ops={ctx.ops} />;
}
