import { pageMeta } from '@/features/seo/meta';
import { AskPage } from '@/features/ask/AskPage';
import { requireStaff } from '@/server/door';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'An agent needs your answer', path: '/staff/field/ask', noindex: true, description: 'One question of an agent: tap an answer, type one, or open the record.' });

export default async function Ask({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([requireStaff('field', '/staff/field/ask'), searchParams]);
  return <AskPage userId={user.id} q={sp.q} base="/staff" path="/staff/field/ask" />;
}
