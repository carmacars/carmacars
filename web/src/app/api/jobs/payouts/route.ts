import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runPayouts } from '@/server/airwallex-payouts';

// REQ-793 (6060): the payouts job, from the five-minute tick when the database says one is due (public.server_jobs_due,
// "payouts"): approved payouts sent through Airwallex, sent ones followed to paid or failed, partner emails queued. Sends
// only what an Admin approved in the Sunday Admin call. The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runPayouts());
}
