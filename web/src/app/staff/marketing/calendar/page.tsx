import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { PageHead } from '@/features/admin/ui';
import Link from '@/components/Link';
import { SocialQueue } from '@/features/social/SocialQueue';
import { ContentCalendar, type CalData } from '@/features/social/ContentCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Content calendar', path: '/staff/marketing/calendar', noindex: true, description: 'The month of social posts: approve, edit, reject or regenerate each before anything is published.' });

// Marketing > Content calendar (release 48, migration 3263), for Sales, customer service and Fleet (the staff who may
// schedule social posts): the same screen as Admin > Marketing > Content calendar.
export default async function StaffContentCalendar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, aal }, sp] = await Promise.all([vaPage('/staff/marketing/calendar', ['sales', 'cs', 'fleet', 'growth']), searchParams]);
  // REQ-1529: the one scheduled post an alert opened
  if (/^[0-9a-f-]{36}$/.test(sp.post ?? '')) return (<>
    <PageHead title="One scheduled post"><Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/marketing/calendar">The content calendar</Link></PageHead>
    <SocialQueue only={sp.post} />
  </>);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : undefined;
  const d = await door<CalData>(user.id, 'ops_read', 'social_calendar', { month: month ?? '' }, aal);
  return (<>
    <PageHead kicker="Marketing" title="Content calendar" purpose="A month of posts. Nothing is published until someone approves it." />
    <ContentCalendar d={d} base="/staff/marketing/calendar" status={sp.status} />
  </>);
}
