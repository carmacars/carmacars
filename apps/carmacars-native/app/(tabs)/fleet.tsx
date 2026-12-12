import { PortalTab } from '@/ui/screen/portal-page';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';

// REQ-844 slice 2: Admin Cars (the website's /admin/vehicles), native. Pull down: refresh; a short pull: search the
// fleet; hold: add a car, listings, the calendar.
export default function FleetTab() {
  return <PortalTab path="/admin/vehicles" pull={PULL_LISTS['/admin/vehicles']!} />;
}
