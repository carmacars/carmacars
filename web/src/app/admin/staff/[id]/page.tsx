import type { ReactNode } from 'react';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { Badge, Card, Kv, PageHead, d, t } from '@/features/admin/ui';
import { accountRoleWords, type StaffKindFacts } from '@/features/access/roles';
import { STAFF_FN_LABEL, profileFunctions } from '@/features/staff/nav';
import { resignBadge, type StaffResignation } from '@/features/staff/resign';
import { STEP_LABEL, academyWords, type OnboardingRow } from '@/features/staff-onboarding/model';
import type { StaffAgreementRow } from '@/features/manual/StaffAgreements';
import { ContactButtons } from '@/features/phone/QuoButtons';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Staff member', path: '/admin/staff', noindex: true, description: 'One staff member: status, functions, contact and their work.' });

type User = { id: string; email: string; full_name: string | null; phone: string | null; status: string; last_sign_in_at: string | null };
type Access = { last_active_at: string | null; locked_at: string | null; ended_on: string | null; end_reason: string | null; location: string | null };
type Teams = { people: Record<string, { is_manager: boolean; team: number; manager: string | null }> };

// REQ-990: one page per staff member, opened from their name on a booking, a task and a receipt. It shows who they are and
// where they stand; their work, hours, agreement and sales stay on their own pages, one tap away.
export default async function StaffPerson({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) notFound();
  const { user, list, read } = await page(`/admin/staff/${id}`);
  const [u, profile, roles] = await Promise.all([list<User>('users', { eq: { id } }).then((x) => x.rows[0]), list<Record<string, unknown>>('staff_profiles', { eq: { user_id: id } }).then((x) => x.rows[0]),
    list<{ role: string }>('user_roles', { eq: { user_id: id } }).then((x) => x.rows.map((r) => r.role))]);
  // the team only: a renter or an owner has their own page
  if (!u || (!profile && !roles.includes('admin'))) notFound();
  const [access, resigned, teams, onboarding, agreements, tasks] = await Promise.all([
    read<Record<string, Access>>('staff_access_facts').then((x) => x[id]).catch(() => undefined),
    read<Record<string, StaffResignation>>('staff_resignations').then((x) => x[id]).catch(() => undefined),
    read<Teams>('staff_teams').then((x) => x.people[id]).catch(() => undefined),
    door<OnboardingRow[]>(user.id, 'ops_read', 'staff_onboarding_list', {}).then((x) => x.find((r) => r.user_id === id)).catch(() => undefined),
    door<StaffAgreementRow[]>(user.id, 'ops_read', 'staff_agreements', {}).then((x) => x.find((r) => r.user_id === id)).catch(() => undefined),
    list('tasks', { eq: { assigned_to: id, status: ['open', 'in_progress', 'waiting'] }, limit: 1 }).then((x) => x.count).catch(() => null)]);
  const fns = profile ? profileFunctions(profile) : [];
  const office = fns.some((f) => f !== 'field');
  const leaving = resignBadge(resigned, u.status === 'active');
  const file = agreements?.signed?.document_id ?? agreements?.agreement_document_id;
  const go = (href: string, text: ReactNode) => <Link prefetch={false} className="link" href={href}>{text}</Link>;
  return (<>
    <PageHead title={u.full_name || u.email} kicker={go('/admin/settings/staff', 'Staff')}>
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/settings/staff?all=1&q=${encodeURIComponent(u.email)}`} data-testid="staff-manage">Manage access</Link>
    </PageHead>
    <Card title="Status" testId="staff-status">
      <p><Badge s={u.status} />{access?.locked_at ? <> <span className="adm-flag adm-flag--red">Locked</span></> : null}{leaving ? <> <span className={`adm-flag${leaving.tone === 'amber' ? ' adm-flag--red' : ''}`}>{leaving.label}</span></> : null}</p>
      <Kv rows={[
        ['Functions', fns.map((f) => STAFF_FN_LABEL[f]).join(', ') || accountRoleWords(roles, profile as StaffKindFacts | undefined)],
        ['Manager', teams?.is_manager ? `Manages a team of ${teams.team}` : teams?.manager],
        ['Email', <a key="e" className="link" href={`mailto:${u.email}`}>{u.email}</a>],
        ['Phone', u.phone ? <ContactButtons key="p" phone={u.phone} name={u.full_name} look="link" testId="staff-phone">{u.phone}</ContactButtons> : null],
        ['Lives in', access?.location], ['Started', profile?.started_on ? d(profile.started_on) : null],
        ['Access ended', access?.ended_on ? `${d(access.ended_on)}${access.end_reason ? `: ${access.end_reason}` : ''}` : null],
        ['Last active', t(access?.last_active_at ?? u.last_sign_in_at)]]} />
    </Card>
    <Card title="Work and records" testId="staff-records">
      <Kv rows={[
        ['Tasks', go(`/admin/tasks?who=${id}`, tasks === null ? 'Open' : `${tasks} open`)],
        ['Hours', fns.some((f) => f === 'cs' || f === 'fleet' || f === 'finance') ? go(`/admin/timesheet#timesheet-${id}`, 'Timesheet') : null],
        ['Shifts', fns.length ? go('/admin/schedules', 'Schedule') : null],
        ['Onboarding', onboarding ? go('/admin/hiring?tab=stages', onboarding.state.exempt ? 'Not needed' : onboarding.onboarded ? STEP_LABEL.done : STEP_LABEL[onboarding.state.step]) : null],
        ['Academy', profile ? go(`/admin/academy/staff/${id}`, (onboarding && academyWords(onboarding)) || 'Progress') : null],
        ['Agreement', agreements ? <>{agreements.signed ? `Signed ${d(agreements.signed.on)}` : agreements.open ? 'Sent, not signed yet' : 'Not sent'}{' '}
          {file ? <a className="link" href={`/admin/documents/${file}`} target="_blank" rel="noreferrer">Open</a> : go(`/admin/settings/staff#staff-agr-${id}`, 'Staff agreements')}</> : null],
        ['Sales', office ? go(`/admin/staff/${id}/sales`, 'Sales and commissions') : null],
        ['Scorecard', office ? go(`/admin/staff/${id}/scorecard`, 'Weekly measures') : null]]} />
    </Card>
  </>);
}
