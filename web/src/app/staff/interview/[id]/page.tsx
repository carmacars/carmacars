import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { academyUser } from '@/server/academy';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Interview call', path: '/staff/interview', noindex: true, description: 'A live interview call a manager can join, and the choice to manage the person.' });

interface Call {
  id: string; name: string; role: string; status: string; starts_at: string | null; ends_at: string | null; meet_url: string | null; phone_call: boolean;
  mine: boolean; picked: boolean; picked_by: string | null; is_admin: boolean;
}

// REQ-565 (5507): the page behind a manager's interview invite. A manager sees the name, the role, the time and the call link (no
// email, phone or answers) and says "I will manage this person"; the choice becomes their manager when they are hired.
export default async function ManagerInterview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, aal } = await academyUser(`/staff/interview/${id}`);
  const c = await door<Call>(user.id, 'ops_read', 'manager_interview', { id }, aal).catch(() => null);
  if (!c) return (
    <section className="stack" data-testid="mgr-interview-none">
      <h1 className="d3">Interview call</h1>
      <p>This call is not available to you. Only managers see interview calls.</p>
      <p><Link prefetch={false} className="link" href="/staff">Back to your portal</Link></p>
    </section>);
  const when = c.starts_at ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(c.starts_at)) : 'No time set';
  return (
    <section className="stack" data-testid="mgr-interview">
      <h1 className="d3">Interview call: {c.name}</h1>
      <div className="pt-card stack">
        <p><b>{c.role}</b></p>
        <p>{when} (Toronto time)</p>
        {c.phone_call
          ? <p className="small">A phone call: an Admin calls the applicant.</p>
          : c.meet_url ? <p><a className="btn btn--primary" href={c.meet_url} data-testid="mgr-interview-join">Join the call</a></p> : <p className="small">The call link is not set yet.</p>}
      </div>
      <div className="pt-card stack" data-testid="mgr-interview-pick">
        <h2 className="d4">Will you manage this person?</h2>
        {c.mine
          ? <><p>You chose to manage {c.name}. When they are hired, you are their manager.</p>
              <div><Act ops action="manager_interview_pick" payload={{ id, manage: false }} label="Take it back" variant="ghost" refresh={[`/staff/interview/${id}`]} done="Taken back." testId="mgr-interview-unpick" /></div></>
          : c.picked
            ? <p>{c.picked_by} chose to manage {c.name}.</p>
            : <><p>If you interview them and want them on your team, say so here. It takes effect when they are hired.</p>
                <div><Act ops action="manager_interview_pick" payload={{ id, manage: true }} label="I will manage this person" variant="primary" refresh={[`/staff/interview/${id}`]} done="Saved: you are their manager once they are hired." testId="mgr-interview-pick-btn" /></div></>}
      </div>
    </section>
  );
}
