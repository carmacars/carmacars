import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { staffToStaffPage } from '@/features/meetings/staff-redirect';
import { door } from '@/server/door';
import { PageHead } from '@/features/admin/ui';
import { MeetingsDesk } from '@/features/meetings/MeetingsDesk';
import { leadForMeeting } from '@/features/meetings/lead';
import type { MeetingsPage } from '@/features/meetings/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Meetings', path: '/admin/meetings', noindex: true, description: 'Book calls with the team and owner leads, by video or phone.' });

// REQ-787 (6040): meetings with the team and with owner leads, on the platform.
export default async function AdminMeetings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await staffToStaffPage('/admin/meetings', '/staff/meetings');
  const [{ user }, sp] = await Promise.all([page('/admin/meetings'), searchParams]);
  const [v, lead] = await Promise.all([door<MeetingsPage>(user.id, 'admin_read', 'meetings', { scope: sp.scope === 'all' ? 'all' : 'mine' }), leadForMeeting(user.id, sp.lead)]);
  return (<><PageHead title="Meetings" purpose="Book a video or phone call with anyone on the team or an owner lead. Everyone gets the calendar invite and a reminder." />
    <MeetingsDesk v={v} portal="/admin" lead={lead} /></>);
}
