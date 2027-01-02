import { pageMeta } from '@/features/seo/meta';
import { AskPage } from '@/features/ask/AskPage';
import { page } from '@/server/admin/api';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'An agent needs your answer', path: '/admin/ask', noindex: true, description: 'One question of an agent: tap an answer, type one, or open the record.' });

export default async function Ask({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/ask'), searchParams]);
  return <AskPage userId={user.id} q={sp.q} base="/admin" path="/admin/ask" />;
}
