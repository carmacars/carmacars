import { Suspense } from 'react';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { RequestWizard } from '@/features/booking/RequestWizard';
import { wizardProps } from '@/features/booking/wizard-props';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Customer tablet', path: '/staff/in-person', noindex: true, description: 'The request form for a customer who is in the shop: they pick the car and fill it in on this device.' });

// REQ-574 (owner, Dec 4): "a customer-facing tablet screen if a customer wants to pick a car on a device and do everything
// on a device". The customer's own request form on a staff device: no payment, no ID needed. When they press Send, the
// request is in the Requests list for staff to send the offer; the customer approves it themselves.
export default async function InPersonTablet() {
  await vaPage('/staff/in-person', ['cs', 'sales']);
  const props = await wizardProps(null);
  return (<>
    <p className="small muted" data-testid="in-person-bar">Customer tablet. Hand this device to the customer. When they press Send, come back to <Link prefetch={false} className="link" href="/staff/requests">Requests</Link> and send their offer. <Link prefetch={false} className="link" href="/staff/offers/new">Back to Send an offer</Link></p>
    <div className="p-request"><Suspense fallback={null}><RequestWizard {...props} /></Suspense></div>
  </>);
}
