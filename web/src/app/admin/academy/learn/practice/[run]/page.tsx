import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PracticePage } from '@/features/academy/practice/pages';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Academy practice', path: '/admin/academy/learn', noindex: true, description: 'A practice run of a staff role, as staff see it. Nothing is saved or sent.' });

// REQ-786: an Admin opens every practice run, as staff see it
export default async function AdminAcademyPractice({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  const { user } = await requireAdmin(`/admin/academy/learn/practice/${run}`);
  return <PracticePage userId={user.id} base="/admin/academy/learn" code={run} />;
}
