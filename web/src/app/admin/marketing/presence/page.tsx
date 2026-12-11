import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { WebPresence, type PresenceData } from '@/features/web-presence/WebPresence';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Web presence', path: '/admin/marketing/presence', noindex: true, description: 'Backlinks, business profiles and directories: the weekly work list and the links made each week.' });

// Admin > Marketing > Web presence (REQ-665, migration 5825). Sales has the same page.
export default async function AdminWebPresence() {
  const { read } = await page('/admin/marketing/presence');
  const d = await read<PresenceData>('web_presence');
  return (<>
    <PageHead title="Web presence" kicker="Sales and marketing" purpose="Backlinks and business profiles, built every week. Record each link once it is live." />
    <WebPresence d={d} refresh={['/admin/marketing/presence']} />
  </>);
}
