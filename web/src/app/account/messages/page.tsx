import { pageMeta } from '@/features/seo/meta';
import { PageHeader } from '@/features/portal/Chrome';
import { Messenger } from '@/features/messenger/Messenger';
import { requireUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Messages', path: '/account/messages', noindex: true, description: 'Your messages with CarmaCars, one conversation per booking.' });

// REQ-982 (Mahad doc 2 edit 30): the renter's Messages, one conversation per booking, with photos, files and voice notes.
export default async function RenterMessages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, sp] = await Promise.all([requireUser('/account/messages'), searchParams]);
  return (<><PageHeader title="Messages" purpose="Your conversations with CarmaCars, one for each booking. We answer here, and by text or email when you wrote that way." />
    <Messenger side="renter" base="/account" initialKey={sp.c ?? null} /></>);
}
