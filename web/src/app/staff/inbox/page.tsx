import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { Inbox } from '@/features/inbox/Inbox';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Inbox', path: '/staff/inbox', noindex: true, description: 'Every message, text, chat and lead for you.' });

// REQ-698: the central inbox. Office staff and field staff both open it; the database filters it by role.
export default async function StaffInbox() {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=%2Fstaff%2Finbox');
  const roles = await rolesOf(me.id);
  if (!roles.va && !roles.field) redirect('/staff/no-access');
  const { user } = await requireStaff(roles.va ? 'va' : 'field', '/staff/inbox');
  return (<><PageHead title="Inbox" purpose="Every message, text, live chat and lead that came in, filtered to the ones that are yours to answer." /><Inbox userId={user.id} base="/staff" /></>);
}
