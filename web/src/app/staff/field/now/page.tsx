import { pageMeta } from '@/features/seo/meta';
import { requireStaff, sessionAal } from '@/server/door';
import { BookingsNow } from '@/features/bookings-now/BookingsNow';
import { OutToday } from '@/features/bookings-now/OutToday';
import { Tabs } from '@/features/admin/ui';
import { bookingsNow, goingOutToday } from '@/server/bookings-now';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Cars now', path: '/staff/field/now', noindex: true, description: 'Which cars are out, coming back, going out and available.' });

// Field work > Cars now (Release 26, migration 0330): the cars out, coming back and going out and the free ones, read
// only and without the money; the renter's phone only on the field staff member's own jobs (the database decides).
// REQ-1361: Going out today is its own tab: every car leaving today and who has it.
export default async function FieldNow({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, aal, sp] = await Promise.all([requireStaff('field', '/staff/field/now'), sessionAal(), searchParams]);
  const day = sp.view === 'today';
  const opts = { field: true, aal };
  const [board, today] = await Promise.all([day ? null : bookingsNow(user.id, opts).catch(() => null), day ? goingOutToday(user.id, opts).catch(() => null) : null]);
  const at = new Date().getTime();
  return (
    <>
      <header className="fd-home"><h1 className="fd-home__h">Cars now</h1><p className="fd-home__sub">Out, coming back, going out and available. Toronto time.</p></header>
      <Tabs label="Cars now" current={`/staff/field/now${day ? '?view=today' : ''}`} items={[['/staff/field/now', 'Now'], ['/staff/field/now?view=today', 'Going out today']]} />
      {day ? <OutToday initial={today} at={at} src="/api/staff/bookings-now?as=field&view=today" base={null} jobs={null} />
        : <BookingsNow initial={board} at={at} src="/api/staff/bookings-now?as=field" base={null} />}
    </>
  );
}
