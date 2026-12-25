import { pageMeta } from '@/features/seo/meta';
import { InPersonPage } from '@/features/shared-pages/InPersonPage';
import { staffCtx } from '@/features/shared-pages/context';
import { STAFF_ONLY } from '@/server/portal-access';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'In person', path: '/staff/in-person', noindex: true, description: 'Customers in the shop: the customer tablet and its requests.' });

// REQ-574, REQ-1306: customers in the shop: start the customer tablet, and its requests as they come in.
export default async function InPerson() {
  return <InPersonPage ctx={await staffCtx('/staff/in-person', STAFF_ONLY.requests)} />;
}
