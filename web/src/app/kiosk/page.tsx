import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { RequestWizard } from '@/features/booking/RequestWizard';
import { wizardProps } from '@/features/booking/wizard-props';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Request to book', path: '/kiosk', noindex: true, description: 'The request form for a customer who is in the shop.' });

// REQ-574 (owner, Dec 4): "a customer-facing tablet screen if a customer wants to pick a car on a device and do everything
// on a device". The customer's own request form, full screen, on a device a staff member signed in to: no staff
// navigation, no payment, no ID needed. The staff member leaves with the small Exit link; the request is in Requests.
export default async function Kiosk() {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent('/kiosk')}`);
  const roles = await rolesOf(user.id);
  if (!roles.admin && !roles.va) notFound();
  const props = await wizardProps(null);
  return (<>
    <div className="p-request"><Suspense fallback={null}><RequestWizard {...props} /></Suspense></div>
    <p className="small muted" style={{ textAlign: 'center', padding: 'var(--s-3)' }}><Link prefetch={false} className="link" href={roles.admin ? '/admin/offers/new' : '/staff/offers/new'} data-testid="kiosk-exit">Staff: exit</Link></p>
  </>);
}
