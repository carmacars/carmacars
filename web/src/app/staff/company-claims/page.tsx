import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { CompanyClaims } from '@/features/company-claims/CompanyClaims';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Our claims', path: '/staff/company-claims', noindex: true, description: 'Repairs and damage CarmaCars handles: costs and recoveries.' });

// REQ-978 (co-owner doc 2 edit 26): Admin's Our claims for Finance and Fleet (the database checks each read and change)
export default async function StaffCompanyClaims({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ user, aal, fn }, sp] = await Promise.all([vaPage('/staff/company-claims', ['finance', 'fleet']), searchParams]);
  const q = Object.fromEntries(['claim', 'status', 'car', 'booking', 'parts'].map((k) => [k, typeof sp[k] === 'string' ? (sp[k] as string) : undefined]));
  return <CompanyClaims userId={user.id} aal={aal} base="/staff/company-claims" sp={q} financeBase={fn === 'finance' ? '/staff/finance' : null} />;
}
