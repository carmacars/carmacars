import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { Messenger } from '@/features/messenger/Messenger';
import { requireOwner } from '@/server/owner/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Messages', path: '/owner/messages', noindex: true, description: 'Your messages with CarmaCars.' });

// REQ-982 (co-owner doc 2 edit 30): the owner's (and partner's) one conversation with CarmaCars.
export default async function OwnerMessages() {
  await requireOwner('/owner/messages');
  return (<><ChromePageHeader title="Messages" purpose="Your conversation with the CarmaCars team." />
    <Messenger side="owner" base="/owner" /></>);
}
