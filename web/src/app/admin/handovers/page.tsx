import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { HandoversDue } from '@/features/handover/HandoversDue';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Check-ins and check-outs', path: '/admin/handovers', noindex: true, description: 'Check-ins and check-outs that are late or due in the next days, each opening its upload screen.' });

// REQ-714 (Dec 4): the same list as the staff tab, for an Admin.
export default async function AdminHandovers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/handovers'), searchParams]);
  return (<><PageHead title="Check-ins and check-outs" kicker="Bookings" purpose="What goes out, what comes back and what each one still needs." /><HandoversDue userId={user.id} base="/admin" show={sp.show} closeHref="/admin/bookings/past-trips" /></>);
}
