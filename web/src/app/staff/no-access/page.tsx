import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { NoAccess } from '@/features/access/Access';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { PAYEE_HOME } from '@/server/portals';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'No access', path: '/staff', noindex: true, description: 'This area is for CarmaCars staff.' });
// REQ-1098: ended staff still owed money are sent to My pay, the one page open to them
export default async function Page() {
  const user = await currentUser();
  if (user && (await rolesOf(user.id).catch(() => null))?.payee_only) redirect(PAYEE_HOME);
  return <NoAccess portal="va" />;
}
