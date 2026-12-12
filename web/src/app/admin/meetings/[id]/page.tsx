import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { staffToStaffPage } from '@/features/meetings/staff-redirect';
import { PageHead } from '@/features/admin/ui';
import { MeetingPage } from '@/features/meetings/MeetingPage';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Meeting', path: '/admin/meetings', noindex: true, description: 'A meeting and its call in the site.' });

// REQ-787 (6040): one meeting and its call.
export default async function AdminMeeting({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await staffToStaffPage(`/admin/meetings/${id}`, `/staff/meetings/${encodeURIComponent(id)}`);
  const { user } = await page('/admin/meetings');
  return (<><PageHead title="Meeting" /><MeetingPage userId={user.id} id={id} portal="/admin" /></>);
}
