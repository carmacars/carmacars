import { pageMeta } from '@/features/seo/meta';
import { vaPage, FN_LABEL } from '@/server/va';
import { VisitorsPage } from '@/features/visitors/VisitorsPage';
import { visitorsData } from '@/features/visitors/load';
import { toView, type RawMap } from '@/features/live-map/model';
import { caught } from '@/server/caught';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Visitors', path: '/staff/visitors', noindex: true, description: 'Who is on the site now, the chats and texts with them, and who came before.' });

// Visitors for customer service and Sales (r27 consolidation, the owner: every Admin upgrade reaches each staff role's
// portal): Admin's page (the live map with its clusters, Live now, Chat with Texts and calls, History, the roles, Show
// contact) in place of Live visitors and Live chat. The database scopes the reads to the function (migration 0500: the map
// without the fleet layer and the money); the old /staff/live and /staff/chat addresses redirect here.
export default async function StaffVisitors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ read, fn }, sp] = await Promise.all([vaPage('/staff/visitors', ['cs', 'sales']), searchParams]);
  const { view, id, d } = await visitorsData('/staff/visitors', read, sp, () => read<RawMap>('live_map').then((r) => toView(r, false)).catch(caught('/staff/visitors', 'live_map', null)));
  return <VisitorsPage portal="staff" view={view} sp={sp} kicker={FN_LABEL[fn]} openId={id} d={d} />;
}
