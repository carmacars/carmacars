import Link from '@/components/Link';
import { door } from '@/server/door';
import { Card } from '@/features/admin/ui';
import { callLinkLabel, type InterviewCall } from '@/features/careers/model';

// 2590: Admin Today: the day's interview calls (booked, and the ones already held), with the call link of each.
// REQ-620: each call also shows the screening score and a short note on the applicant (the Admin's note, else the AI summary).
export async function InterviewsToday({ userId }: { userId: string }) {
  const calls = await door<Array<InterviewCall & { score?: number | null; note?: string | null }>>(userId, 'admin_read', 'interviews_today').catch(() => null);
  if (!calls?.length) return null;
  const time = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  const booked = calls.filter((c) => c.status === 'booked').length;
  return (
    <Card title={`Interviews today (${calls.length})`} testId="interviews-today" tone={booked ? 'next' : undefined} aside={<Link prefetch={false} className="link small" href="/admin/hiring?tab=calls">Calls</Link>}>
      <ul className="adm-sched">{/* order: the day's calls by time */ calls.map((c) => (
        <li key={c.id} data-testid={`interview-${c.id}`}><time className="adm-sched__time">{time(c.starts_at)}</time>
          <span className="adm-sched__body"><span><Link prefetch={false} className="link" href={`/admin/hiring/${c.id}`}>{c.name}</Link></span><span className="adm-sub">{c.role}{c.score != null ? ` · screening ${c.score}` : ''}</span>
            {c.note && <span className="adm-sub" data-testid={`interview-note-${c.id}`}>{c.note}</span>}</span>
          {c.status === 'booked' && c.link?.includes('/call/i/')
            ? <Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/hiring/${c.id}/call`}>Join the call</Link>
            : c.status === 'booked' && c.link
            ? <a className="btn btn--primary btn--sm" href={c.link} target={c.link.startsWith('tel:') ? undefined : '_blank'} rel="noopener noreferrer">{callLinkLabel(c)}</a>
            : <span className={c.status === 'booked' ? 'adm-pill adm-pill--red' : 'adm-pill'}>{c.status === 'booked' ? 'no link' : c.status === 'no_show' ? 'no show' : 'done'}</span>}
        </li>))}</ul>
    </Card>
  );
}
