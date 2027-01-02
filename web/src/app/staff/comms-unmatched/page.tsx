import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { door, requireStaff } from '@/server/door';
import { UnmatchedComms, type Unmatched } from '@/features/comms-match/UnmatchedComms';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Unmatched calls, texts and emails', path: '/staff/comms-unmatched', noindex: true, description: 'Calls, texts and emails tied to no booking or renter yet.' });

// REQ-999 (6394): the calls and texts staff (customer service, Sales, Fleet) tie what came in to its booking; the Admin has
// the same page. The database refuses anyone else (app.assert_phone_staff), who is sent to No access.
export default async function StaffCommsUnmatched({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const [{ user }, sp] = await Promise.all([requireStaff('va', '/staff/comms-unmatched'), searchParams]);
  const d = await door<Unmatched>(user.id, 'ops_read', 'comms_unmatched', { email: sp.id }).catch(() => null);
  if (!d) redirect('/staff/no-access');
  return <UnmatchedComms d={d} base="/staff" />;
}
