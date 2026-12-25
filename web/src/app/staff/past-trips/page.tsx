import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { PageHead } from '@/features/admin/ui';
import { BookingsTabs, tabsOf } from '@/features/bookings-now/BookingsTabs';
import { bookingsCounts } from '@/server/bookings-now';
import { EndedTrips } from '@/features/past-trips/EndedTrips';
import type { EndedRow } from '@/features/past-trips/ended';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Unfinished check-outs', path: '/staff/past-trips', noindex: true, description: 'Bookings past their return time and not closed: marked and closed, deposits decided.' });

// Release 35 (0910, 1063): Fleet and Finance close the trips left open after their return time.
export default async function StaffEndedTrips() {
  const { user, aal, fn } = await vaPage('/staff/past-trips', ['fleet', 'finance']);
  const [counts, v] = await Promise.all([bookingsCounts(user.id, tabsOf(fn).filter((t) => t !== 'returns'), { va: fn, aal }), door<{ admin: boolean; can_no_show: boolean; rows: EndedRow[] }>(user.id, 'ops_read', 'ended_trips', {}, aal)]);
  return (<>
    <PageHead title="Bookings" />
    <BookingsTabs current="returns" fn={fn} counts={{ ...counts, returns: v.rows.length }} />
    <EndedTrips rows={v.rows} base="/staff" admin={v.admin} canNoShow={v.can_no_show} />
  </>);
}
