import Link from '@/components/Link';
import { MissingHandovers } from '@/features/handover/MissingHandovers';
import { ShiftFeedCard } from '@/features/shift-feed/ShiftFeedCard';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { redirect } from 'next/navigation';
import { Tabs } from '@/features/admin/ui';
import { door, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';
import { FieldJobsBoard, type Board } from '@/features/va/FieldJobs';
import { PhoneWork } from '@/features/phone/Work';
import { bookingPics } from '@/server/car-pics';
import type { CalVehicle } from '@/features/va/carboard';
import { requestNow } from '@/features/va/lanes';
import { carPhotos } from '@/server/car-photos';
import { FieldCallsCard, type FieldCall } from '@/features/field-portal/FieldCalls';
import { PrepPanel, WorkListsPanel, type PrepList, type WorkLists } from '@/features/field-portal/FleetPanels';
import { OnboardingApprovals } from '@/features/staff-onboarding/Approvals';
import { OnboardingPipeline } from '@/features/staff-onboarding/Pipeline';
import type { ApprovalRow, OnboardingRow } from '@/features/staff-onboarding/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Field jobs', path: '/staff/fleet', noindex: true, description: 'Field job scheduling and assignment.' });

// Fleet Operations (05-va.md section 3): every confirmed booking gets its handover and return jobs by itself, at the booking's
// times and place, given to the least busy field staff member who passed the academy and holds a shift that day (0880).
// The board is the one shared with the Admin's page (features/va/FieldJobs.tsx).
const ID = /^[0-9a-f-]{36}$/;
const one = (v: string | string[] | undefined) => (typeof v === 'string' && ID.test(v) ? v : null);
export default async function Fleet({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const focus = { job: one(sp.job), slot: one(sp.slot) };
  // an Admin account is only an Admin (0882): it opens the same board in the Admin portal, with every action (r48: and
  // the job or shift an alert named)
  const me = await currentUser();
  if (me && (await rolesOf(me.id)).admin) {
    const q = new URLSearchParams(Object.entries(focus).filter(([, v]) => v) as Array<[string, string]>).toString();
    if (one(sp.approve)) redirect(`/admin/settings/staff?approve=${encodeURIComponent(one(sp.approve) ?? '')}`);
    redirect(`/admin/field-jobs${q ? `?${q}` : ''}`);
  }
  const { user, aal, read } = await vaPage('/staff/fleet', ['fleet']);
  const now = requestNow();
  const tab = sp.tab === 'people' || sp.tab === 'feed' ? sp.tab : 'jobs';
  const approve = one(sp.approve);
  const whole = !focus.job && !focus.slot;
  // REQ-318: every read together, and only what the open tab shows (they were five round trips one after another)
  const ops = <T,>(on: boolean, name: string, none: T) => (on ? door<T>(user.id, 'ops_read', name, {}, aal).catch(() => none) : Promise.resolve(none));
  const people = whole && (tab === 'people' || !!approve);
  const [b, cal, past, wl, prep, calls, approvals, onboarding] = await Promise.all([door<Board>(user.id, 'ops_read', 'field_board', focus, aal),
    read<{ vehicles: CalVehicle[] }>('calendar', { from: new Date(now - 86_400_000).toISOString(), to: new Date(now + 2 * 86_400_000).toISOString() }).then((c) => c.vehicles).catch(() => [] as CalVehicle[]),
    // 0910: trips still open after their return time
    door<{ rows: unknown[] }>(user.id, 'ops_read', 'past_trips', {}, aal).then((x) => x.rows.length).catch(() => 0),
    // r35 part X (0930): each person's list of the day with its completion, and the onboarding prep
    ops<WorkLists | null>(whole && tab === 'jobs', 'field_work_lists', null), ops<PrepList | null>(people, 'field_prep', null),
    // 1068: the live calls of field applicants who passed the AI interview, in the hour before the townhall
    ops<FieldCall[]>(people, 'field_call_slots', []),
    // 1154: onboarding step 4, the staff waiting for an Admin or a Fleet team member to approve
    ops<ApprovalRow[]>(people, 'staff_onboarding_approvals', []),
    // r43: the same pipeline as the Admin's (staff stages only), when this role may read the list; else the approvals alone
    ops<OnboardingRow[]>(people, 'staff_onboarding_list', [])]);
  const [photos, bookPics] = await Promise.all([carPhotos([...b.unscheduled, ...b.jobs, ...(b.one?.job ? [b.one.job] : [])]), bookingPics(b.no_shift_days.map((x) => x.booking_number))]);
  if (!whole) return <FieldJobsBoard b={b} cal={cal} now={now} photos={photos} base="/staff" focus={focus} />;
  // REQ-1529: the one onboarding an alert opened
  if (approve) {
    const rows = approvals.filter((a) => a.user_id === approve);
    return (<>
      <h1 className="d3">Approve onboarding</h1>
      {rows.length ? <section className="pt-card stack" data-testid="staff-one-approval"><OnboardingApprovals rows={rows} refresh={['/staff/fleet']} /></section> : <p className="small" data-testid="staff-one-over">Nothing waits here any more: it was decided already.</p>}
      <p className="row"><Link prefetch={false} className="btn btn--ghost btn--sm" href="/staff/fleet?tab=people">Prep and onboarding</Link></p>
    </>);
  }
  return (
    <>
      {past > 0 && <PhoneWork grouped testId="past-trips-banner" rows={[{ id: 'past', icon: 'swap', urgent: true, title: 'Unfinished check-outs', sub: 'Still open after the return time', right: String(past), href: '/staff/past-trips' }]}><p className="alert alert--warn" role="status" data-testid="past-trips-banner"><span>{past} {past === 1 ? 'trip is' : 'trips are'} still open after the return time. <Link prefetch={false} className="link" href="/staff/past-trips">Unfinished check-outs</Link></span></p></PhoneWork>}
      {/* REQ-483 (5852): Fleet plans next week's shifts by hand, as an Admin does */}
      <PhoneWork rows={[]}><p className="row"><Link prefetch={false} className="btn btn--primary btn--sm" href="/staff/fleet/plan" data-testid="plan-week-link">Plan next week&apos;s shifts</Link></p></PhoneWork>
      <Tabs label="Fleet" current={`/staff/fleet?tab=${tab}`} items={[['/staff/fleet?tab=jobs', 'Jobs'], ['/staff/fleet?tab=people', 'Prep and onboarding'], ['/staff/fleet?tab=feed', 'Shift feed']]} />
      {tab === 'jobs' && <>
      {wl && <WorkListsPanel w={wl} />}
      <FieldJobsBoard b={b} cal={cal} now={now} photos={photos} base="/staff" bookPics={bookPics} />
      <MissingHandovers userId={user.id} aal={aal} mode="fleet" base="/staff" all={sp.missing === 'all'} sp={sp} />
      </>}
      {tab === 'people' && <>
      <h1 className="d3">Prep and onboarding</h1>
      {prep && <PrepPanel p={prep} />}
      {calls.length > 0 && <FieldCallsCard calls={calls} />}
      {approvals.length > 0 && onboarding.length > 0 && <section className="pt-card stack" aria-labelledby="onb-appr" data-testid="fleet-onboarding"><h2 className="d4" id="onb-appr">Onboarding</h2><OnboardingPipeline staff={onboarding} approvals={approvals} refresh={['/staff/fleet']} /></section>}
      {approvals.length > 0 && onboarding.length === 0 && <section className="pt-card stack" aria-labelledby="onb-appr"><h2 className="d4" id="onb-appr">Onboarding approvals</h2><OnboardingApprovals rows={approvals} refresh={['/staff/fleet']} /></section>}
      </>}
      {tab === 'feed' && <h1 className="d3">Shift feed</h1>}
      {tab === 'feed' && <ShiftFeedCard userId={user.id} call="ops_read" />}
    </>
  );
}
