import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { Messenger } from '@/features/messenger/Messenger';
import { requireUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Messages', path: '/account/messages', noindex: true, description: 'Your messages with CarmaCars, one conversation per booking.' });

// REQ-982 (co-owner doc 2 edit 30): the renter's Messages, one conversation per booking, with photos, files and voice notes.
export default async function RenterMessages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [, sp] = await Promise.all([requireUser('/account/messages'), searchParams]);
  return (<><ChromePageHeader title="Messages" purpose="Your conversations with CarmaCars, one for each booking." />
    <Messenger side="renter" base="/account" initialKey={sp.c ?? null} /></>);
}
