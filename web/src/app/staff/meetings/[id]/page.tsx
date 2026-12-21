import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';
import { PageHead } from '@/features/admin/ui';
import { MeetingPage } from '@/features/meetings/MeetingPage';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Meeting', path: '/staff/meetings', noindex: true, description: 'A meeting and its call in the site.' });

// REQ-787 (6040): one meeting and its call.
export default async function StaffMeeting({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, currentUser()]);
  if (!me) redirect('/sign-in?next=/staff/meetings');
  const { user } = await requireStaff((await rolesOf(me.id)).va ? 'va' : 'field', '/staff/meetings');
  return (<><PageHead title="Meeting" /><MeetingPage userId={user.id} id={id} portal="/staff" /></>);
}
