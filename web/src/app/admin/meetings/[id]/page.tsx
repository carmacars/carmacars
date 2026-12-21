import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { MeetingPage } from '@/features/meetings/MeetingPage';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Meeting', path: '/admin/meetings', noindex: true, description: 'A meeting and its call in the site.' });

// REQ-787 (6040): one meeting and its call.
export default async function AdminMeeting({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { user }] = await Promise.all([params, page('/admin/meetings')]);
  return (<><PageHead title="Meeting" /><MeetingPage userId={user.id} id={id} portal="/admin" /></>);
}
