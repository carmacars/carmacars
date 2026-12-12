import '@/components/portal-ui/portal-ui.css';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { CompanyClaims } from '@/features/company-claims/CompanyClaims';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Our claims', path: '/admin/company-claims', noindex: true, description: 'Repairs and damage CarmaCars handles: costs and recoveries.' });

// REQ-978 (Mahad doc 2 edit 26): Admin > Damage and claims > Our claims
export default async function AdminCompanyClaims({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/company-claims'), searchParams]);
  return <CompanyClaims userId={user.id} base="/admin/company-claims" sp={sp} financeBase="/admin/finance" />;
}
