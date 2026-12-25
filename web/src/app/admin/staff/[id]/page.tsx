import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { listOrder } from '@/server/list-sorts';
import { $, Badge, Card, Kv, PageHead, Table, d, label, t } from '@/features/admin/ui';
import { adminTaskHref } from '@/features/va/tasks';
import { accountRoleWords, type StaffKindFacts } from '@/features/access/roles';
import { profileFunctions, STAFF_FN_LABEL } from '@/features/staff/nav';
import { ViewAsButton } from '@/features/admin/ViewAs';
import { pctBps } from '@/features/sales/Commissions';
import type { StaffSales } from '@/features/va/SalesBoard';
import { stateWords, type AgreementGateRow } from '@/features/manual/AgreementGate';
import type { StaffAgreementRow } from '@/features/manual/StaffAgreements';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Staff member', path: '/admin/staff', noindex: true, description: 'One person on the team: their work, pay and documents.' });

type R = Record<string, unknown>;

// REQ-990: one page per person on the team: who they are, their open tasks, their pay and commissions, their documents and
// their expenses. Every name in Staff, Staff tasks and a booking's sales credit leads here. It only reads: a change to the
// person (functions, limits, name, access) is in their Actions on the staff list, one tap away.
export default async function StaffPerson({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { read, list, user } = await page(`/admin/staff/${id}`);
  const none = { rows: [] as R[], count: 0 };
  const [settings, access, teams, sales, tasks, spent, gates, agreements, academy] = await Promise.all([
    read<{ staff: R[] }>('settings'),
    door<Record<string, { last_active_at: string | null; locked_at: string | null; preferred_name: string | null; location?: string | null; ended_on?: string | null; end_reason?: string | null }>>(user.id, 'admin_read', 'staff_access_facts', {}).catch(() => null),
    door<{ people: Record<string, { is_manager?: boolean; manager?: string | null; team?: number }> }>(user.id, 'admin_read', 'staff_teams', {}).catch(() => null),
    read<StaffSales | null>('staff_sales', { staff: id, period: 'month' }).catch(() => null),
    list('tasks', { eq: { assigned_to: id, status: ['open', 'in_progress', 'waiting'] }, order: 'due_at', asc: true, limit: 100 }).catch(() => none),
    list('company_expenses', { eq: { staff_user_id: id }, ...(await listOrder((await searchParams).sort, 'expenses')), limit: 50 }).catch(() => none),
    door<AgreementGateRow[]>(user.id, 'ops_read', 'staff_agreements_status', {}).catch(() => [] as AgreementGateRow[]),
    door<StaffAgreementRow[]>(user.id, 'ops_read', 'staff_agreements', {}).catch(() => [] as StaffAgreementRow[]),
    door<{ staff: Array<{ id: string; passed: number; sections: number; done: boolean }> }>(user.id, 'admin_read', 'academy_progress').catch(() => null)]);
  const p = settings.staff.find((r) => String(r.id) === id);
  if (!p) notFound();
  const profile = p.profile as R | null;
  const fns = profile ? profileFunctions(profile) : [];
  const office = fns.filter((f) => f !== 'field');
  const a = access?.[id];
  const team = teams?.people[id];
  const name = String(p.full_name ?? p.email ?? '');
  const active = p.status === 'active';
  const pay = sales?.commissions;
  const agreement = agreements.find((r) => r.user_id === id);
  const gate = gates.find((r) => r.user_id === id);
  const ac = academy?.staff.find((x) => x.id === id);
  const agreementDoc = agreement?.signed?.document_id ?? agreement?.agreement_document_id ?? null;
  return (
    <>
      <PageHead record title={<>{name} <Badge s={active ? 'active' : 'ended'}>{active ? 'Active' : 'Access ended'}</Badge></>}
        kicker={<><Link prefetch={false} className="link" href="/admin/settings/staff">Staff</Link> · {fns.length ? fns.map((f) => STAFF_FN_LABEL[f]).join(', ') : accountRoleWords(p.roles as string[] | null, profile as StaffKindFacts | null)}</>}>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/settings/staff?q=${encodeURIComponent(String(p.email ?? name))}${active ? '' : '&all=1'}`} data-testid="person-change">Change functions, limits or access</Link>
        {active && id !== user.id && fns.map((f) => <ViewAsButton key={f} user={id} portal={f === 'field' ? 'field' : 'va'} fn={f === 'field' ? undefined : f} label={`View as (${STAFF_FN_LABEL[f]})`} testId={`person-view-as-${f}`} />)}
      </PageHead>
      <Card title="About" testId="person-about">
        <Kv rows={[
          ['Name they go by', a?.preferred_name], ['Email', p.email as string], ['Lives in', a?.location],
          ['Role', accountRoleWords(p.roles as string[] | null, profile as StaffKindFacts | null)],
          ['Manager', team?.is_manager ? `Manager, team of ${team.team ?? 0}` : team?.manager ?? null],
          ['Last active', t(a?.last_active_at ?? p.last_sign_in_at)],
          ['Locked', a?.locked_at ? t(a.locked_at) : null],
          ['Access ended', active ? null : [a?.ended_on ? d(a.ended_on) : '', a?.end_reason ?? ''].filter(Boolean).join(': ')],
          ['Approval limits', profile ? `${$(profile.single_limit_cents)} alone, a second approval above ${$(profile.dual_approval_threshold_cents)}` : null]]} />
      </Card>
      <Card title={`Open tasks (${tasks.rows.length})`} testId="person-tasks" aside={<Link prefetch={false} className="link small" href={`/admin/tasks?person=${id}`}>All of them</Link>}>
        <Table<R> list="tasks" order="To do: what is due first" rows={tasks.rows} limit={10} empty="No open tasks." cols={[
          { key: 'due_at', label: 'Due', render: (r) => <span className={typeof r.due_at === 'string' && new Date(r.due_at) < new Date() ? 'adm-late' : undefined}>{t(r.due_at)}</span> },
          { key: 'title', label: 'Task', className: 'wrap', render: (r) => <Link prefetch={false} className="link" href={adminTaskHref({ task_type: String(r.task_type ?? ''), booking_number: (r.booking_number as string | null) ?? null,
            vehicle_id: (r.vehicle_id as string | null) ?? null, related_table: (r.related_table as string | null) ?? null, related_id: (r.related_id as string | null) ?? null, owner_id: (r.owner_id as string | null) ?? null })}>{String(r.title)}</Link> },
          { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }]} />
      </Card>
      {pay && <Card title="Pay and commissions" testId="person-pay" aside={<span className="row"><Link prefetch={false} className="link small" href={`/admin/staff/${id}/sales`}>All sales and commissions</Link>
        {office.length > 0 && <Link prefetch={false} className="link small" href={`/admin/staff/${id}/scorecard`}>Scorecard</Link>}</span>}>
        <Kv rows={[['Earned', $(pay.totals.earned)], ['Waiting for approval', $(pay.totals.pending)], ['Approved, to pay', $(pay.totals.approved)], ['Paid', $(pay.totals.paid)],
          ['Own commission rate', sales?.staff.commission_bps ? pctBps(sales.staff.commission_bps) : null]]} />
      </Card>}
      <Card title="Documents" testId="person-documents" aside={<span className="row"><Link prefetch={false} className="link small" href={`/admin/academy/staff/${id}`}>{ac?.sections ? `Academy (${ac.done ? 'passed' : `${ac.passed} of ${ac.sections}`})` : 'Academy'}</Link><Link prefetch={false} className="link small" href={active ? `/admin/settings/staff#staff-agr-${id}` : '/admin/settings/staff#c-staff-agreements'}>Staff agreements</Link></span>}>
        <Kv rows={[['Staff agreement', gate ? stateWords(gate) : agreement?.signed ? `Signed ${d(agreement.signed.on)}` : agreement?.open ? `Sent ${d(agreement.open.sent_at)}, not signed` : 'Not signed'],
          ['Copy', agreementDoc ? <a className="link" href={`/admin/documents/${agreementDoc}`} target="_blank" rel="noreferrer">Open the agreement</a> : null]]} />
      </Card>
      {spent.rows.length > 0 && <Card title="Paid for them" testId="person-expenses" aside={<Link prefetch={false} className="link small" href="/admin/expenses">Expenses</Link>}>
        <Table<R> list="expenses" rows={spent.rows} limit={10} cols={[{ key: 'expense_on', label: 'Date', render: (r) => d(r.expense_on) }, { key: 'category', label: 'Category', render: (r) => label(r.category) },
          { key: 'description', label: 'What', className: 'wrap' }, { key: 'amount_cents', label: 'Total', num: true, render: (r) => $(Number(r.amount_cents) + Number(r.hst_cents ?? 0)) }]} />
      </Card>}
    </>
  );
}
