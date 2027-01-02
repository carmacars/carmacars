import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import '@/styles/va.css';
import { page } from '@/server/admin/api';
import { door, rolesOf } from '@/server/door';
import { PhoneWork } from '@/features/phone/Work';
import { bookingPics } from '@/server/car-pics';
import { FieldJobsBoard, type Board } from '@/features/va/FieldJobs';
import type { CalVehicle } from '@/features/va/carboard';
import { requestNow } from '@/features/va/lanes';
import { carPhotos } from '@/server/car-photos';
import { PrepPanel, WorkListsPanel, type PrepList, type WorkLists } from '@/features/field-portal/FleetPanels';
import { MissingHandovers } from '@/features/handover/MissingHandovers';
import { ShiftFeedCard } from '@/features/shift-feed/ShiftFeedCard';
import { StaffCards, type StaffCardsView } from '@/features/field-cards/StaffCards';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Field jobs', path: '/admin/field-jobs', noindex: true, description: 'Field job scheduling, shifts and assignment.' });

// r35 (0880): an Admin opens the field jobs board directly, with every action Fleet has (the Admin is also assignable).
const ID = /^[0-9a-f-]{36}$/;
const one = (v: string | string[] | undefined) => (typeof v === 'string' && ID.test(v) ? v : null);
export default async function AdminFieldJobs({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ user, read }, sp] = await Promise.all([page('/admin/field-jobs'), searchParams]);
  const now = requestNow();
  const focus = { job: one(sp.job), slot: one(sp.slot) };
  const [b, cal] = await Promise.all([door<Board>(user.id, 'ops_read', 'field_board', focus),
    read<{ vehicles: CalVehicle[] }>('calendar', { from: new Date(now - 86_400_000).toISOString(), to: new Date(now + 2 * 86_400_000).toISOString() }).then((c) => c.vehicles).catch(() => [] as CalVehicle[])]);
  const [photos, bookPics, roles] = await Promise.all([carPhotos([...b.unscheduled, ...b.jobs, ...(b.one?.job ? [b.one.job] : [])]), bookingPics(b.no_shift_days.map((x) => x.booking_number)), rolesOf(user.id)]);
  if (focus.job || focus.slot) return <FieldJobsBoard b={b} cal={cal} now={now} photos={photos} base="/admin" focus={focus} />;
  // r35 part X (0930): each person's list of the day with its completion, and the onboarding prep
  const [wl, prep] = await Promise.all([door<WorkLists>(user.id, 'ops_read', 'field_work_lists', {}).catch(() => null), door<PrepList>(user.id, 'ops_read', 'field_prep', {}).catch(() => null)]);
  const cards = await door<StaffCardsView>(user.id, 'ops_read', 'staff_cards', {}).catch(() => null);
  return <><FieldJobsBoard b={b} cal={cal} now={now} photos={photos} base="/admin" fieldPortal={Boolean(roles.field)} bookPics={bookPics} top={<><PhoneWork rows={[]}><p className="row"><Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/field-jobs/plan" data-testid="plan-week-link">Plan next week&apos;s shifts</Link></p></PhoneWork>{wl && <WorkListsPanel w={wl} />}</>} />{prep && <PrepPanel p={prep} />}{cards && <StaffCards v={cards} />}<MissingHandovers userId={user.id} mode="admin" base="/admin" all={sp.missing === 'all'} sp={sp} /><ShiftFeedCard userId={user.id} call="admin_read" /></>;
}
