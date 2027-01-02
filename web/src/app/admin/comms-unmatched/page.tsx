import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { UnmatchedComms, type Unmatched } from '@/features/comms-match/UnmatchedComms';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Unmatched calls, texts and emails', path: '/admin/comms-unmatched', noindex: true, description: 'Calls, texts and emails tied to no booking or renter yet.' });

// REQ-999 (6394): the same page as staff's (/staff/comms-unmatched).
export default async function AdminCommsUnmatched({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/comms-unmatched'), searchParams]);
  return <UnmatchedComms d={await door<Unmatched>(user.id, 'ops_read', 'comms_unmatched', { email: sp.id })} />;
}
