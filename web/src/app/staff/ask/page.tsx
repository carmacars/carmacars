import { pageMeta } from '@/features/seo/meta';
import { AskPage } from '@/features/ask/AskPage';
import { vaPage } from '@/server/va';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'An agent needs your answer', path: '/staff/ask', noindex: true, description: 'One question of an agent: tap an answer, type one, or open the record.' });

export default async function Ask({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, aal }, sp] = await Promise.all([vaPage('/staff/ask'), searchParams]);
  return <AskPage userId={user.id} aal={aal} q={sp.q} base="/staff" path="/staff/ask" />;
}
