import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { recordedMoneyAuto } from '@/server/money-auto';

// REQ-1446: the money checklist job, from the five-minute tick when the database says it is due (public.server_jobs_due,
// "money": every 15 minutes while the switch is not off). The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await recordedMoneyAuto());
}
