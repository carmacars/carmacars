import { PortalTab } from '@/ui/screen/portal-page';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';

// REQ-844 slice 2: Admin Bookings (the website's /admin/bookings, opening on Now), native. Pull down: refresh; a short
// pull: search every booking; hold: add a rental, Now, every booking.
export default function BookingsTab() {
  return <PortalTab path="/admin/bookings" pull={PULL_LISTS['/admin/bookings']!} />;
}
