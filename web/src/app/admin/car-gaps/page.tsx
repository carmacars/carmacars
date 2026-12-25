import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { CarGaps } from '@/features/car-gaps/CarGaps';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Missing details', path: '/admin/car-gaps', noindex: true, description: 'Cars with no value, seats, plate, photos, rate or owner terms, filled in on one list.' });

// REQ-1300: the same list as Fleet's, for an Admin.
export default async function AdminCarGaps({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/car-gaps'), searchParams]);
  return (<><PageHead title="Missing details" kicker="Vehicles" purpose="Cars with something missing. Type it on the line." /><CarGaps userId={user.id} base="/admin" show={sp.show} /></>);
}
