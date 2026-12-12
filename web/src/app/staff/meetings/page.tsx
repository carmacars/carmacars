import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { requireStaff, rolesOf, door } from '@/server/door';
import { currentUser } from '@/server/portal/data';
import { PageHead } from '@/features/admin/ui';
import { MeetingsDesk } from '@/features/meetings/MeetingsDesk';
import { leadForMeeting } from '@/features/meetings/lead';
import type { MeetingsPage } from '@/features/meetings/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Meetings', path: '/staff/meetings', noindex: true, description: 'Book calls with the team and owner leads, by video or phone.' });

// REQ-787 (6040): every staff member (office and field) books and joins meetings, as Admins do.
export default async function StaffMeetings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [me, sp] = await Promise.all([currentUser(), searchParams]);
  if (!me) redirect('/sign-in?next=/staff/meetings');
  const { user } = await requireStaff((await rolesOf(me.id)).va ? 'va' : 'field', '/staff/meetings');
  const [v, lead] = await Promise.all([door<MeetingsPage>(user.id, 'ops_read', 'meetings', { scope: 'mine' }), leadForMeeting(user.id, sp.lead)]);
  return (<><PageHead title="Meetings" purpose="Book a video or phone call with anyone on the team or an owner lead. Everyone gets the calendar invite and a reminder." />
    <MeetingsDesk v={v} portal="/staff" lead={lead} withId={sp.with ?? null} /></>);
}
