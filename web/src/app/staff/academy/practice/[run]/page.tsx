import { pageMeta } from '@/features/seo/meta';
import { academyUser } from '@/server/academy';
import { PracticePage } from '@/features/academy/practice/pages';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Academy practice', path: '/staff/academy', noindex: true, description: 'Practice a job of your role on a copy of the real screen. Nothing is saved or sent.' });

// REQ-786: a practice run (under /staff/academy, so it opens while the academy holds the portal)
export default async function StaffAcademyPractice({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  const { user } = await academyUser(`/staff/academy/practice/${run}`);
  return <PracticePage userId={user.id} base="/staff/academy" code={run} />;
}
