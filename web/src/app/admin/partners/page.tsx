import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PartnersView } from '@/features/partners-section/Partners';
import { PartnerSignups } from '@/features/partner-pages/PartnerSignups';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Partners', path: '/admin/partners', noindex: true, description: 'Partner rental companies whose cars CarmaCars rents out on commission.' });

// Admin > Partners (migration 0046); the same page for Finance in the staff portal (1061).
export default async function Partners({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/partners'), searchParams]);
  return (<><PartnerSignups userId={user.id} /><PartnersView userId={user.id} base="/admin" month={sp.month} /></>);
}
