import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { PlanWeek } from '@/features/shift-plan/PlanWeek';
import type { Plan } from '@/features/shift-plan/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: "Plan next week's shifts", path: '/admin/field-jobs/plan', noindex: true, description: "Plan next week's field shifts by hand: add the shifts, put people on them, then publish." });

// REQ-483 (5852): the Admin's planner, reached from the Sunday Admin call deck ("Plan next week's shifts") and Field jobs.
const WEEK = /^\d{4}-\d{2}-\d{2}$/;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([page('/admin/field-jobs/plan'), searchParams]);
  const week = sp.week && WEEK.test(sp.week) ? sp.week : null;
  const p = await door<Plan>(user.id, 'admin_read', 'shift_plan', week ? { week_start: week } : {});
  return <PlanWeek p={p} base="/admin" />;
}
