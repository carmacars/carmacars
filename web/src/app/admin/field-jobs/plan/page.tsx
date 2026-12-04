import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { Badge, Card, PageHead, Table, d, t } from '@/features/admin/ui';
import Link from '@/components/Link';
import { jobKindWords, nextMonday, pickable, publishWords, weekWords, type Plan, type PlanJob, type PlanSlot } from '@/features/shift-plan/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: "Plan next week's shifts", path: '/admin/field-jobs/plan', noindex: true, description: "Plan next week's field shifts by hand: add the shifts, put people on them, then publish." });

// REQ-483 (5675): "this should be a thing that we do manually on Sundays during the admin call". Nothing offers, claims or
// assigns a field shift by itself: the Admin adds the shifts and puts people on them here, and staff see them (and are
// told) only after Publish. The database does the checks; this page only shows and asks.
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
const hours = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

export default async function PlanWeek({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/field-jobs/plan'), searchParams]);
  const week = sp.week && WEEK.test(sp.week) ? sp.week : null;
  const p = await door<Plan>(user.id, 'admin_read', 'shift_plan', week ? { week_start: week } : {});
  const refresh = ['/admin/field-jobs/plan'];
  const slotOf = new Map(p.slots.map((s) => [s.id, s]));
  const noShift = new Set(p.no_shift);
  return (<>
    <PageHead title="Plan next week's shifts" kicker={weekWords(p.week_start)} purpose="Add the shifts and put people on them. Staff see a shift, and are told, only after you publish the week.">
      <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/field-jobs">Field jobs</Link>
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/field-jobs/plan?week=${nextMonday(p.week_start)}`} data-testid="plan-later">The week after</Link>
    </PageHead>

    <Card title="Pickups and returns that need field staff" testId="plan-jobs">
      <Table<PlanJob & Record<string, unknown>> testId="plan-jobs-table" sort={false} empty="No pickup or return planned for this week yet."
        cols={[
          { key: 'at', label: 'When', render: (j) => <>{d(j.at)} {t(j.at)}</> },
          { key: 'kind', label: 'Job', render: (j) => jobKindWords(j.kind) },
          { key: 'car', label: 'Car', render: (j) => <>{j.car}{j.booking ? ` (${j.booking})` : ''}</> },
          { key: 'place', label: 'Where', render: (j) => j.place ?? '' },
          { key: 'slot_id', label: 'Shift', render: (j) => noShift.has(j.id) ? <Badge s="open">No shift that day</Badge> : (j.slot_id && slotOf.get(j.slot_id) ? `${hours(slotOf.get(j.slot_id)!.starts_at)} to ${hours(slotOf.get(j.slot_id)!.ends_at)}` : 'On a shift') }]}
        rows={p.jobs as Array<PlanJob & Record<string, unknown>>} />
    </Card>

    <Card title="Shifts" testId="plan-slots"
      aside={<Act action="shift_plan_add" payload={{ week_start: p.week_start }} label="Add a shift" title="Add a shift" submitLabel="Add" refresh={refresh} done="Shift added (not published yet)." testId="plan-add"
        fields={[{ name: 'starts_at', label: 'Starts', type: 'datetime', required: true }, { name: 'ends_at', label: 'Ends', type: 'datetime', required: true },
          { name: 'capacity', label: 'How many people', type: 'number', min: 1, max: 50, value: 1, required: true }, { name: 'note', label: 'Note (optional)', type: 'text' }]} />}>
      <p className="small" data-testid="plan-state">{publishWords(p.state)}</p>
      {!p.slots.length ? <p className="ad-empty" data-testid="plan-slots-empty">No shift yet. Add the first one.</p> : (
        <ul className="stack" aria-label="Shifts of the week">{p.slots.map((s: PlanSlot) => (
          <li key={s.id} className="ad-card pt-card stack" data-testid={`plan-slot-${s.id}`} data-published={s.published ? 'yes' : 'no'}>
            <div className="row"><b>{d(s.starts_at)}, {hours(s.starts_at)} to {hours(s.ends_at)}</b>
              <Badge s={s.published ? 'published' : 'draft'}>{s.published ? 'Published' : 'Not published'}</Badge>
              <span className="small muted">{s.people.length} of {s.capacity} people, {s.jobs} job{s.jobs === 1 ? '' : 's'}</span></div>
            {s.note && <p className="small muted">{s.note}</p>}
            <ul className="row" aria-label="People on this shift">{s.people.map((x) => (
              <li key={x.staff_id} data-testid={`plan-person-${s.id}-${x.staff_id}`}>{x.name}{x.draft ? ' (not published)' : ''}{' '}
                <Act action="shift_plan_unassign" payload={{ slot_id: s.id, staff_id: x.staff_id }} label="Take off" variant="quiet" refresh={refresh} done="Taken off."
                  confirm={x.draft ? undefined : `${x.name} has seen this shift. Take them off it?`} testId={`plan-unassign-${s.id}-${x.staff_id}`} /></li>))}</ul>
            {s.people.length < s.capacity && <Act action="shift_plan_assign" payload={{ slot_id: s.id }} label="Put someone on it" title="Put someone on this shift" submitLabel="Add" refresh={refresh} done="Added (not published yet)." testId={`plan-assign-${s.id}`}
              fields={[{ name: 'staff_id', label: 'Who', type: 'select', required: true, options: pickable(p.staff, s).map((x) => [x.id, x.name] as [string, string]) }]} />}
          </li>))}</ul>)}
    </Card>

    <Card title="Publish" testId="plan-publish" tone={p.state.published ? undefined : 'next'}>
      <p className="small">{p.state.published ? 'Everything planned for this week is published.' : 'Publishing shows the shifts to staff and sends each person one notice listing their shifts. People who already know their shifts are not told again.'}</p>
      <Act action="shift_plan_publish" payload={{ week_start: p.week_start }} label="Publish the week" variant="primary" refresh={refresh} done="Published: staff are told." testId="plan-publish-btn"
        disabled={p.state.published || p.state.slots === 0} disabledWhy={p.state.slots === 0 ? 'Add a shift first.' : 'Nothing is waiting to be published.'}
        confirm={`Publish the shifts of ${weekWords(p.week_start)}? Staff will see them and each person on a shift gets one notice.`} />
    </Card>
  </>);
}
