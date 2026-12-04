import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runWalletJob } from '@/server/wallet';

// REQ-351 (5845): the wallet job, from the cron tick when public.server_jobs_due says wallet (a booking with a pass
// changed): Apple devices get a push and fetch the pass again; the Google object is updated.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runWalletJob(50));
}
