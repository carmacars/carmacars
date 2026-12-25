import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { Badge, Card, Kv, PageHead, d, t } from '@/features/admin/ui';
import { accountRoleWords, type StaffKindFacts } from '@/features/access/roles';
import { profileFunctions, STAFF_FN_LABEL } from '@/features/staff/nav';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Staff member', path: '/admin/staff', noindex: true, description: 'One staff member: role, contact, tasks and records.' });

type Person = { id: string; full_name: string | null; email: string; phone?: string | null; status: string; roles: string[] | null; last_sign_in_at: string | null; profile: Record<string, unknown> | null };
type Access = Record<string, { last_active_at: string | null; preferred_name: string | null; location?: string | null; end_reason?: string | null; ended_on?: string | null }>;
type Teams = { people: Record<string, { is_manager: boolean; manager: string | null; team: number }> };
type Academy = { staff: Array<{ id: string; passed: number; sections: number; done: boolean }> };

const L = ({ href, children }: { href: string; children: React.ReactNode }) => <Link prefetch={false} className="btn btn--ghost btn--sm" href={href}>{children}</Link>;

// One page per person (REQ-990, Dec 11 2026): who they are, and the way to every record of theirs. The staff list, a booking,
// a task and a receipt link here. Changes to the person stay on their row in Staff and roles (Manage).
export default async function StaffPerson({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { read, list, user } = await page(`/admin/staff/${id}`);
  const [s, access, teams, academy, todos] = await Promise.all([
    read<{ staff: Person[] }>('settings'),
    door<Access>(user.id, 'admin_read', 'staff_access_facts', {}).catch((): Access => ({})),
    door<Teams>(user.id, 'admin_read', 'staff_teams', {}).catch((): Teams => ({ people: {} })),
    door<Academy>(user.id, 'admin_read', 'academy_progress').catch((): Academy => ({ staff: [] })),
    list('tasks', { eq: { status: ['open', 'in_progress', 'waiting'], assigned_to: id }, limit: 1 }).catch(() => null)]);
  const p = s.staff.find((x) => x.id === id);
  if (!p) notFound();
  const a = access[id]; const team = teams.people[id]; const ac = academy.staff.find((x) => x.id === id);
  const fns = p.profile ? profileFunctions(p.profile) : [];
  return (<>
    <PageHead record title={p.full_name ?? p.email} kicker={<Link prefetch={false} className="link" href="/admin/settings/staff">Staff and roles</Link>}>
      <Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/settings/staff?q=${encodeURIComponent(p.email)}&all=1`} data-testid="staff-manage">Manage</Link>
    </PageHead>
    <Card title="Person" testId="staff-person" aside={<Badge s={p.status} />}>
      <Kv rows={[['Goes by', a?.preferred_name], ['Role', accountRoleWords(p.roles, p.profile as StaffKindFacts | null)], ['Functions', fns.map((f) => STAFF_FN_LABEL[f]).join(', ')],
        ['Email', p.email], ['Location', a?.location], ['Manager', team?.is_manager ? `Manages a team of ${team.team}` : team?.manager],
        ['Last sign-in', t(p.last_sign_in_at ?? a?.last_active_at ?? null)], ['Access ended', a?.ended_on ? `${d(a.ended_on)}${a.end_reason ? `: ${a.end_reason}` : ''}` : null]]} />
    </Card>
    <Card title="Records" testId="staff-records">
      <p className="row">
        <L href={`/admin/tasks?person=${id}`}>{`Open tasks${todos ? ` (${todos.count})` : ''}`}</L>
        <L href={`/admin/staff/${id}/sales`}>Sales and commissions</L>
        {fns.some((f) => f !== 'field') && <L href={`/admin/staff/${id}/scorecard`}>Scorecard</L>}
        <L href={`/admin/academy/staff/${id}`}>{ac?.sections ? `Academy (${ac.done ? 'passed' : `${ac.passed} of ${ac.sections}`})` : 'Academy'}</L>
        {!a?.ended_on && <L href={`/admin/settings/staff#staff-agr-${id}`}>Agreement</L>}
      </p>
    </Card>
  </>);
}
