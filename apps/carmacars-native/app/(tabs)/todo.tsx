import { PortalTab } from '@/ui/screen/portal-page';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';

// REQ-844 slice 2: the Admin's To do (the website's /admin), native. Pull down: refresh; hold: add a rental, send an offer, Bookings now.
export default function TodoTab() {
  return <PortalTab path="/admin" pull={PULL_LISTS['/admin']!} />;
}
