import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { WebPresence, type PresenceData } from '@/features/web-presence/WebPresence';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Web presence', path: '/admin/marketing/presence', noindex: true, description: 'Backlinks, business profiles and directories: the weekly work list and the links made each week.' });

// Admin > Marketing > Web presence (REQ-665, migration 5825). Sales has the same page.
export default async function AdminWebPresence({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([page('/admin/marketing/presence'), searchParams]);
  const d = await read<PresenceData>('web_presence', sp.phrase ? { phrase: sp.phrase } : {});
  return (<>
    <PageHead title="Web presence" kicker="Sales and marketing" purpose="Business listings, posts and links to us." />
    <WebPresence d={d} refresh={['/admin/marketing/presence']} base="/admin/marketing/presence" tab={sp.tab} phrase={sp.phrase} />
  </>);
}
