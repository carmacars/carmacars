import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { Messenger } from '@/features/messenger/Messenger';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Messages', path: '/admin/messages', noindex: true, description: 'Every conversation: renters, owners, leads, live chats and staff chats.' });

// REQ-982, REQ-983 (Mahad doc 2 edit 30): Messages for Admins: every conversation (an Admin can read any, for a
// dispute), the staff team chats and the quick replies. It replaced the Inbox (REQ-698). The email log that lived at
// this address until r27 is Settings > Logs > Emails.
export default async function AdminMessages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, sp] = await Promise.all([page('/admin/messages'), searchParams]);
  return (<><PageHead title="Messages" purpose="Every conversation, newest first: renters, owners, leads, live chats and staff chats. The reply goes back the way the person wrote." />
    <Messenger side="staff" base="/admin" initialKey={sp.c ?? null} initialQ={(sp.q ?? '').slice(0, 80)} initialNew={sp.new === '1'} /></>);
}
