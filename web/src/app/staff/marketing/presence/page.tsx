import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { vaPage } from '@/server/va';
import { WebPresence, type PresenceData } from '@/features/web-presence/WebPresence';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Web presence', path: '/staff/marketing/presence', noindex: true, description: 'Backlinks, business profiles and directories: the weekly work list and the links made each week.' });

// Sales > Marketing > Web presence (REQ-665, migration 5825): the backlink asks of the week; record each outcome.
export default async function StaffWebPresence() {
  const { read } = await vaPage('/staff/marketing/presence', ['sales']);
  const d = await read<PresenceData>('web_presence');
  return (<>
    <PageHead title="Web presence" kicker="Marketing" purpose="Ask each partner for a link to carmacars.ca and record what happened. The steps that need the owner's accounts are his." />
    <WebPresence d={d} refresh={['/staff/marketing/presence']} />
  </>);
}
