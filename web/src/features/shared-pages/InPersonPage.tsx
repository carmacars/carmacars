import Link from '@/components/Link';
import { PageHeader } from '@/components/ui';
import { InPersonList } from '@/features/kiosk/InPersonList';
import { KIOSK } from '@/features/kiosk/kiosk-copy';
import type { PageCtx } from '@/features/shared-pages/context';
import { RequestTabs } from '@/features/shared-pages/RequestsPage';
import { portalBase } from '@/features/shared-pages/viewer';
import { inPersonBoard } from '@/server/kiosk';

// REQ-1306: the customers in the shop, one page for an Admin and for customer service and Sales: the customer tablet is
// started here, and what a customer sends from it shows here at once with the one next step.
export async function InPersonPage({ ctx }: { ctx: PageCtx }) {
  const base = portalBase(ctx.viewer);
  const board = await inPersonBoard(ctx.user.id);
  return (<>
    <PageHeader title="In person" lead="Customers in the shop, last 24 hours"
      actions={<>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/offers/new`}>Send an offer</Link>
        <Link prefetch={false} className="btn btn--primary btn--sm" href="/kiosk" data-testid="open-customer-tablet">{KIOSK.modeStart}</Link></>}
      tabs={ctx.viewer.role === 'admin' ? <RequestTabs current="shop" /> : undefined} />
    <InPersonList first={board} base={base} at={new Date().getTime()} />
  </>);
}
