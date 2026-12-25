import { notFound } from 'next/navigation';
import Link from '@/components/Link';
import { Card, Kv } from '@/features/admin/ui';
import { door } from '@/server/door';
import { mediaConfig } from '@/server/calls';
import { CallRoom } from '@/features/calls/CallRoom';
import { span, type Meeting } from './model';

// Meetings (REQ-787, 6040): one meeting and its call in the site (video with screen sharing; a phone meeting between staff
// can use the same room with the camera off). With an owner lead on a phone meeting, the call is made from the lead page.
export async function MeetingPage({ userId, id, portal }: { userId: string; id: string; portal: '/admin' | '/staff' }) {
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  // a refusal (not on it, or no such meeting) is answered below; any other failure shows the error page
  const m = await door<Meeting & { in_site: boolean }>(userId, 'ops_read', 'meeting', { id })
    .catch((e: unknown) => { if (/not found|for Admins and staff/i.test(e instanceof Error ? e.message : '')) return null; throw e; });
  const back = `${portal}/meetings`;
  // co-owner doc 2 edit 8: a person not invited (or a meeting that is gone) is told who to ask, not shown a blank 404
  if (!m) return (
    <Card title="Meeting" testId="meeting-not-invited" aside={<Link prefetch={false} className="link small" href={back}>All meetings</Link>}>
      <p className="small">You are not on this meeting. Ask the office to add you.</p>
    </Card>);
  const v = { in_site: m.in_site };
  const media = v.in_site && mediaConfig().provider !== 'off';
  const leadPhone = m.mode === 'phone' && m.lead;
  return (
    <div className="stack-lg">
      <Card title={m.title} testId="meeting-page" aside={<Link prefetch={false} className="link small" href={back}>All meetings</Link>}>
        <Kv rows={[
          ['When', span(m.starts_at, m.ends_at)],
          ['Call', m.mode === 'video' ? 'Video call in the site, with screen sharing' : 'Phone call'],
          ['With', [...m.people.map((p) => p.name), ...(m.lead ? [`${m.lead.name} (owner lead)`] : [])].join(', ')],
          ['Booked by', m.booked_by === 'lead' ? 'The owner, on their booking page' : m.organizer.name],
          ...(m.note ? [['Note', m.note] as [string, string]] : []),
          ...(m.status === 'cancelled' ? [['Status', `Cancelled${m.cancel_reason ? `: ${m.cancel_reason}` : ''}`] as [string, string]] : []),
        ]} />
        {leadPhone && <p className="small" data-testid="meeting-call-lead">At the time, open <Link prefetch={false} className="link" href={`${portal}/sales-leads/${m.lead!.id}`}>the lead</Link> and press Call: the browser phone calls the owner and their number stays hidden.</p>}
      </Card>
      {m.status === 'booked' && !leadPhone && (
        !m.join_open
          ? <p className="small" data-testid="meeting-call-wait">The call opens here 15 minutes before the meeting.</p>
          : !media
            ? <p className="alert alert--warn" role="status"><span>Calls in the site are off right now. Call each other on the browser phone instead.</span></p>
            : <div className="call-layout" data-testid="meeting-call">
                {m.mode === 'phone' && <p className="small muted">A phone meeting: join with your microphone and turn the camera off.</p>}
                <CallRoom join={{ as: { room: 'meeting', meeting_id: m.id } }} title={m.title} fallbackUrl={null} leaveHref={back} />
              </div>
      )}
    </div>
  );
}
