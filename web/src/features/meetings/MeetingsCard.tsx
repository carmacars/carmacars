import Link from '@/components/Link';
import { door } from '@/server/door';
import { Card } from '@/features/admin/ui';
import { requestNow } from '@/features/va/lanes';
import { span, type MeetingsPage } from './model';

// the co-owner doc 2 edit 8: the meetings a staff member is invited to, on their portal home (office staff and field staff), like
// the townhall card: today and the next days, with Join from 15 minutes before. Join opens the staff page of the meeting
// (/staff/meetings/<id>), never an Admin page. Nothing shows when the person has no meeting coming.
export function homeMeetings(v: MeetingsPage | null, now: number, days = 7) {
  const until = now + days * 86_400_000;
  return (v?.upcoming ?? []).filter((m) => m.status === 'booked' && new Date(m.ends_at).getTime() > now && new Date(m.starts_at).getTime() < until).slice(0, 3);
}

export async function MeetingsCard({ userId }: { userId: string }) {
  const now = requestNow();
  const v = await door<MeetingsPage>(userId, 'ops_read', 'meetings', { scope: 'mine' }).catch(() => null);
  const list = homeMeetings(v, now);
  if (!list.length) return null;
  const open = list.some((m) => m.join_open);
  return (
    <Card title={list.length === 1 ? 'Your meeting' : 'Your meetings'} testId="meetings-card" tone={open ? 'warn' : 'next'}
      aside={<Link prefetch={false} className="link small" href="/staff/meetings">All meetings</Link>}>
      <ul className="stack">
        {/* order: the next meeting first */ list.map((m) => (
          <li key={m.id} className="row" data-testid={`meetings-card-${m.id.slice(0, 8)}`}>
            <span className="small"><b>{m.title}</b>, {span(m.starts_at, m.ends_at)}</span>
            {m.join_open
              ? <Link prefetch={false} className="btn btn--primary btn--sm" href={`/staff/meetings/${m.id}`} data-testid="meetings-card-join">Join</Link>
              : <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/staff/meetings/${m.id}`} data-testid="meetings-card-open">Open</Link>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
