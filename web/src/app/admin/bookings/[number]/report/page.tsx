import Link from '@/components/Link';
import { bookingWord } from '@/lib/booking-word';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { PageHead } from '@/features/admin/ui';
import { HandoverReport } from '@/features/handover/HandoverReport';
import type { HandoverReportData } from '@/features/handover/types';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Photo report', path: '/admin/bookings', noindex: true, description: 'The check-in and check-out of a booking: times, readings, photos, damage and the return charges.' });

export default async function AdminReport({ params }: { params: Promise<{ number: string }> }) {
  const n = decodeURIComponent((await params).number);
  const { user } = await page(`/admin/bookings/${n}/report`);
  const r = await door<HandoverReportData | null>(user.id, 'ops_read', 'handover_report', { booking: n }).catch(() => null);
  if (!r?.booking_id) notFound();
  const base = `/admin/bookings/${encodeURIComponent(n)}`;
  return (<>
    <PageHead kicker={<><Link prefetch={false} className="link" href="/admin/bookings">Bookings</Link> · <Link prefetch={false} className="link" href={base}>{bookingWord(n)}</Link></>} title="Photo report" purpose="Check-in and check-out: times, km, fuel, photos, damage, charges." />
    <HandoverReport r={r} staff canWaive canCorrect canReadings refresh={[`${base}/report`, base]} />
  </>);
}
