import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PartnersView } from '@/features/partners-section/Partners';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Partners', path: '/staff/partners', noindex: true, description: 'Partner rental companies whose cars CarmaCars rents out on commission.' });

// 1061: Finance has the whole Partners section, as Admin does.
export default async function StaffPartners({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([vaPage('/staff/partners', ['finance']), searchParams]);
  return <PartnersView userId={user.id} base="/staff" month={sp.month} />;
}
