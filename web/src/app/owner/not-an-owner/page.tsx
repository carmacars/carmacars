import { pageMeta } from '@/features/seo/meta';
import { redirect } from 'next/navigation';
import { NoAccess } from '@/features/access/Access';
import { ownerHome, requireOwnerUser } from '@/server/owner/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner portal', path: '/owner', noindex: true, description: 'The CarmaCars owner portal.' });

export default async function NotAnOwner() {
  // an owner who opens this address (an old tab, a saved link) has an account: their portal, not "no owner account" (REQ-1307)
  if (await ownerHome(await requireOwnerUser('/owner'))) redirect('/owner');
  return <NoAccess portal="owner" />;
}
