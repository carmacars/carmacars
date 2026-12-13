import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runStaffCards } from '@/server/staff-cards';

// REQ-1127 (6750): the field staff cards job, from the five-minute tick when the database says one is due (public.server_jobs_due,
// "staff_cards"): each card frozen or unfrozen at Airwallex as the database says, and its new purchases read. The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runStaffCards());
}
