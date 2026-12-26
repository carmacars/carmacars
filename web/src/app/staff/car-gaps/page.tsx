import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { CarGaps } from '@/features/car-gaps/CarGaps';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Missing details', path: '/staff/car-gaps', noindex: true, description: 'Cars with no value, seats, plate, photos, rate or owner terms, filled in on one list.' });

// REQ-1300: Fleet's list of cars with something missing.
export default async function StaffCarGaps({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, aal }, sp] = await Promise.all([vaPage('/staff/car-gaps', ['fleet']), searchParams]);
  return (<><PageHead title="Missing details" purpose="Cars with something missing. Type it on the line." /><CarGaps userId={user.id} aal={aal} base="/staff" show={sp.show} /></>);
}
