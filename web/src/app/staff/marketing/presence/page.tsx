import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { vaPage } from '@/server/va';
import { WebPresence, type PresenceData } from '@/features/web-presence/WebPresence';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Web presence', path: '/staff/marketing/presence', noindex: true, description: 'Backlinks, business profiles and directories: the weekly work list and the links made each week.' });

// Sales > Marketing > Web presence (REQ-665, migration 5825): the backlink asks of the week; record each outcome.
export default async function StaffWebPresence({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([vaPage('/staff/marketing/presence', ['sales']), searchParams]);
  const d = await read<PresenceData>('web_presence', sp.phrase ? { phrase: sp.phrase } : {});
  return (<>
    <PageHead title="Web presence" kicker="Marketing" purpose="Listings, posts and links: record what happened." />
    <WebPresence d={d} refresh={['/staff/marketing/presence']} base="/staff/marketing/presence" tab={sp.tab ?? 'links'} phrase={sp.phrase} />
  </>);
}
