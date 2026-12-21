import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { PageHead } from '@/features/admin/ui';
import { TownhallLive } from '@/features/calls/TownhallLive';
import { ContentCalendar, type CalData } from '@/features/social/ContentCalendar';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Townhall call', path: '/admin/townhall/live', noindex: true, description: 'The weekly staff call, in the site: present the deck, see who is in.' });

// r50 (5010): the Admin presents the townhall: the call, the deck in sync for everyone, who is in and who is not.
export default async function AdminTownhallLive() {
  const { user, read } = await page('/admin/townhall/live');
  // REQ-765: social posts are approved on the call and then post by themselves
  const cal = await read<CalData>('social_calendar', { month: '' }).catch(() => null);
  return (<><PageHead title="Townhall call" purpose="You present: your slide is everyone's. Attendance is recorded as people join and leave." /><TownhallLive userId={user.id} base="/admin" />
    {cal && <section className="stack" data-testid="townhall-social" aria-label="Social posts to approve"><h2 className="d3">Social posts to approve</h2><p className="small muted">Approve here during the call. An approved post goes to Facebook and Instagram by itself at its time; nothing is posted by hand.</p><ContentCalendar d={cal} base="/admin/townhall/live" status="draft" /></section>}</>);
}
