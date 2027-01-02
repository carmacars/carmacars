import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { Outreach, type OutreachData } from '@/features/outreach/Outreach';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Outreach', path: '/admin/marketing/outreach', noindex: true, description: 'Letters to newspapers, rental companies, car owners and body shops, and their answers.' });

// Admin > Marketing > Outreach (REQ-1562, migration 8015): each kind has its own switch. Admins only.
export default async function AdminOutreach({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([page('/admin/marketing/outreach'), searchParams]);
  const d = await read<OutreachData>('outreach', {});
  return (<>
    <PageHead title="Outreach" kicker="Sales and marketing" purpose="Letters to the press and to businesses." />
    <Outreach d={d} tab={sp.tab} />
  </>);
}
