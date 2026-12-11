import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runOwnerDebits } from '@/server/owner-debit-run';

// REQ-792 (6260): the owner debit job, from the five-minute tick when the database says one is due (public.server_jobs_due,
// "owner_debit"): the due debits sent through Airwallex, the ones still clearing followed to paid or failed. The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runOwnerDebits());
}
