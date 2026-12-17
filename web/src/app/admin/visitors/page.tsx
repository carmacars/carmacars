import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { liveMap } from '@/server/admin/live-map';
import { VisitorsPage } from '@/features/visitors/VisitorsPage';
import { visitorsData } from '@/features/visitors/load';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Visitors', path: '/admin/visitors', noindex: true, description: 'Who is on the site now, the chats and texts with them, and who came before.' });

// Today > Visitors (Release 26; r27 consolidation: Live chat is its Chat tab): Live now, Chat and History on one page
// (features/visitors/VisitorsPage.tsx). The old addresses (/admin/live, /admin/live/history, /admin/live-map without
// ?tv=1, /admin/chat) send here with their query kept. Admins only, as before; the map and Live now are drawn without
// any phone or email ("Show contact" asks for them).
export default async function Visitors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ user, read }, sp] = await Promise.all([page('/admin/visitors'), searchParams]);
  const { view, id, d } = await visitorsData('/admin/visitors', read, sp, () => liveMap(user.id, false).catch(() => null));
  return <VisitorsPage portal="admin" view={view} sp={sp} kicker="Today" openId={id} d={d} />;
}
