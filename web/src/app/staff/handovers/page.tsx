import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { HandoversDue } from '@/features/handover/HandoversDue';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Check-ins and check-outs', path: '/staff/handovers', noindex: true, description: 'Check-ins and check-outs that are late or due in the next days, each opening its upload screen.' });

// REQ-714 (Dec 4): one tab for the check-ins and check-outs of Fleet, customer service and Sales; each row opens its screen.
export default async function StaffHandovers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, aal, fn }, sp] = await Promise.all([vaPage('/staff/handovers', ['fleet', 'cs', 'sales']), searchParams]);
  return (<><PageHead title="Check-ins and check-outs" purpose="What goes out, what comes back and what each one still needs." /><HandoversDue userId={user.id} aal={aal} base="/staff" show={sp.show} closeHref={fn === 'fleet' || fn === 'finance' ? '/staff/past-trips' : undefined} /></>);
}
