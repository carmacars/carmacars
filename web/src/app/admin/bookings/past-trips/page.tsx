import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { BookingsHead, tabsOf } from '@/features/bookings-now/BookingsTabs';
import { bookingsCounts } from '@/server/bookings-now';
import { EndedTrips } from '@/features/past-trips/EndedTrips';
import type { EndedRow } from '@/features/past-trips/ended';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Unfinished check-outs', path: '/admin/bookings/past-trips', noindex: true, description: 'Bookings past their return time and not closed: marked and closed, deposits decided.' });

// Release 35 (0910, 1063): ended trips never left open. REQ-1362: the Unfinished check-outs tab of Bookings.
export default async function AdminEndedTrips() {
  const { user } = await page('/admin/bookings/past-trips');
  const [counts, v] = await Promise.all([bookingsCounts(user.id, tabsOf(null).filter((t) => t !== 'returns')), door<{ admin: boolean; can_no_show: boolean; rows: EndedRow[] }>(user.id, 'ops_read', 'ended_trips', {})]);
  return (<>
    <BookingsHead current="returns" counts={{ ...counts, returns: v.rows.length }} />
    <EndedTrips rows={v.rows} base="/admin" admin={v.admin} canNoShow={v.can_no_show} />
  </>);
}
