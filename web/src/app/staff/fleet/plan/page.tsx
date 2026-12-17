import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { PlanWeek } from '@/features/shift-plan/PlanWeek';
import type { Plan } from '@/features/shift-plan/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: "Plan next week's shifts", path: '/staff/fleet/plan', noindex: true, description: "Plan next week's field shifts by hand: add the shifts, put people on them, then publish." });

// REQ-483 (5852): the same planner as the Admin's, for Fleet (the staff function with the schedule rights). An Admin opening
// it is sent to the Admin's page by the Fleet board; the database checks the person again on every read and action.
const WEEK = /^\d{4}-\d{2}-\d{2}$/;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, aal }, sp] = await Promise.all([vaPage('/staff/fleet/plan', ['fleet']), searchParams]);
  const week = sp.week && WEEK.test(sp.week) ? sp.week : null;
  const p = await door<Plan>(user.id, 'ops_read', 'shift_plan', week ? { week_start: week } : {}, aal);
  return <PlanWeek p={p} base="/staff" />;
}
