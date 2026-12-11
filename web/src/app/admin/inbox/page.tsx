import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { Inbox } from '@/features/inbox/Inbox';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Inbox', path: '/admin/inbox', noindex: true, description: 'Every message, text, chat and lead.' });

// REQ-698: the central inbox, everything, for Admins.
export default async function AdminInbox() {
  const { user } = await page('/admin/inbox');
  return (<><PageHead title="Inbox" purpose="Every message, text, live chat and lead that came in, newest first." /><Inbox userId={user.id} base="/admin" /></>);
}
